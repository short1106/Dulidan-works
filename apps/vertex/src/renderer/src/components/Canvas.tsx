import { createElement, memo, useLayoutEffect, useRef, useState } from 'react'
import { addShape, createShape, normalBox, pathFromPoints, updateShapes, type Drawing, type Shape, type ShapeKind } from '../../../main/drawing'
import { pathData, shapeNode, type VNode } from '../../../main/svg'
import { de as t } from '../i18n/de'
import { textBox } from '../lib/actions'
import { beginGesture, docStore, edit, endGesture, live } from '../state/doc'
import { setSelected, setTool, uiStore, useUi, type Tool } from '../state/ui'

type Point = { x: number; y: number }
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

type Gesture =
  | { kind: 'move'; start: Point; origins: Map<string, Point>; moved: boolean }
  | { kind: 'resize'; handle: Handle; start: Point; shape: Shape; shift: boolean }
  | { kind: 'line-end'; end: 0 | 1; shape: Shape }
  | { kind: 'create'; tool: Tool; start: Point; current: Point; shift: boolean }
  | { kind: 'pen'; points: Array<[number, number]> }
  | { kind: 'marquee'; start: Point; current: Point }

/** React element from the shared SVG description (attribute names in React spelling). */
export function toReact(node: VNode | string, key?: number): React.ReactNode {
  if (typeof node === 'string') return node
  const props: Record<string, unknown> = { key }
  for (const [name, value] of Object.entries(node.attrs)) props[name.replace(/[-:]([a-z])/g, (_, c: string) => c.toUpperCase())] = value
  return createElement(node.tag, props, ...(node.children ?? []).map((child, i) => toReact(child, i)))
}

const ShapeView = memo(function ShapeView({ shape }: { shape: Shape }): React.JSX.Element | null {
  const node = shapeNode(shape)
  if (!node) return null
  return (
    <g data-id={shape.id} className={shape.locked ? 'vx-locked' : 'vx-shape'}>
      {toReact(node)}
      {/* Thin lines are hard to hit; a wide invisible line makes clicking easier. */}
      {(shape.kind === 'line' || shape.kind === 'path') && (
        <path
          d={shape.kind === 'line' ? `M${shape.x} ${shape.y} L${shape.x + shape.w} ${shape.y + shape.h}` : pathData(shape)}
          transform={shape.rotation ? `rotate(${shape.rotation} ${normalBox(shape).x + normalBox(shape).w / 2} ${normalBox(shape).y + normalBox(shape).h / 2})` : undefined}
          fill="none"
          stroke="transparent"
          strokeWidth={Math.max(16, shape.strokeWidth + 12)}
        />
      )}
    </g>
  )
})

function rotate(p: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }
}

/** New box for a resize handle drag, in the shape's own (rotated) direction. */
function resizedBox(shape: Shape, handle: Handle, delta: Point, keepRatio: boolean): { x: number; y: number; w: number; h: number } {
  const b = normalBox(shape)
  const d = rotate(delta, -shape.rotation)
  let left = b.x
  let right = b.x + b.w
  let top = b.y
  let bottom = b.y + b.h
  if (handle.includes('w')) left += d.x
  if (handle.includes('e')) right += d.x
  if (handle.includes('n')) top += d.y
  if (handle.includes('s')) bottom += d.y
  if (keepRatio && handle.length === 2 && b.w > 0 && b.h > 0) {
    const ratio = b.h / b.w
    const w = Math.abs(right - left)
    const h = w * ratio
    if (handle.includes('n')) top = bottom - h
    else bottom = top + h
  }
  const w = Math.max(1, Math.abs(right - left))
  const h = Math.max(1, Math.abs(bottom - top))
  const center0 = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const local = { x: (left + right) / 2 - center0.x, y: (top + bottom) / 2 - center0.y }
  const shift = rotate(local, shape.rotation)
  const cx = center0.x + shift.x
  const cy = center0.y + shift.y
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

function boxFromDrag(start: Point, current: Point, shift: boolean, tool: Tool): { x: number; y: number; w: number; h: number } {
  let w = current.x - start.x
  let h = current.y - start.y
  if (tool === 'line') {
    if (shift) {
      const angle = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4)
      const length = Math.hypot(w, h)
      w = Math.round(Math.cos(angle) * length)
      h = Math.round(Math.sin(angle) * length)
    }
    return { x: start.x, y: start.y, w, h }
  }
  if (shift) {
    const size = Math.max(Math.abs(w), Math.abs(h))
    w = Math.sign(w || 1) * size
    h = Math.sign(h || 1) * size
  }
  return normalBox({ x: start.x, y: start.y, w, h })
}

const DEFAULT_SIZE: Partial<Record<ShapeKind, { w: number; h: number }>> = {
  rect: { w: 200, h: 130 },
  ellipse: { w: 160, h: 160 },
  polygon: { w: 160, h: 160 },
  star: { w: 160, h: 160 },
  line: { w: 220, h: 0 }
}

export function Canvas({ drawing, onKey, basic }: { drawing: Drawing; onKey: (event: React.KeyboardEvent) => void; basic: boolean }): React.JSX.Element {
  const { tool, selected, zoom } = useUi()
  const stageRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [, redraw] = useState(0)
  const [fit, setFit] = useState(1)
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })

  // "Ganze Seite": the page fits into the window.
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const update = (): void => setFit(Math.max(0.05, Math.min((stage.clientWidth - 48) / drawing.width, (stage.clientHeight - 48) / drawing.height)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [drawing.width, drawing.height])

  const scale = zoom ?? fit
  const handleSize = (basic ? 14 : 9) / scale

  function toPage(event: React.PointerEvent | PointerEvent): Point {
    const svg = svgRef.current!
    const matrix = svg.getScreenCTM()!.inverse()
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
    return { x: point.x, y: point.y }
  }

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>): void {
    if (event.button !== 0) return
    stageRef.current?.focus({ preventScroll: true })
    const point = toPage(event)
    const target = event.target as Element
    svgRef.current?.setPointerCapture(event.pointerId)

    if (tool === 'pen') {
      gesture.current = { kind: 'pen', points: [[point.x, point.y]] }
      return
    }
    if (tool === 'text') {
      const shape = createShape(drawing, 'text', { x: point.x, y: point.y, w: 10, h: 10 })
      const box = textBox(shape)
      const placed = { ...shape, ...box, y: point.y - box.h / 2 }
      edit((d) => addShape(d, placed))
      setTool('select')
      setSelected([placed.id])
      window.dispatchEvent(new Event('vertex:focus-text'))
      return
    }
    if (tool !== 'select') {
      gesture.current = { kind: 'create', tool, start: point, current: point, shift: event.shiftKey }
      redraw((n) => n + 1)
      return
    }

    const handle = target.closest('[data-handle]')?.getAttribute('data-handle')
    if (handle) {
      const shape = docStore.get().drawing.shapes.find((s) => s.id === selected[0])
      if (!shape) return
      beginGesture()
      if (handle === 'p0' || handle === 'p1') gesture.current = { kind: 'line-end', end: handle === 'p0' ? 0 : 1, shape }
      else gesture.current = { kind: 'resize', handle: handle as Handle, start: point, shape, shift: event.shiftKey }
      return
    }

    const id = target.closest('[data-id]')?.getAttribute('data-id')
    const shape = id ? drawing.shapes.find((s) => s.id === id) : undefined
    if (shape && !shape.locked) {
      let ids = selected
      if (event.shiftKey) {
        ids = selected.includes(shape.id) ? selected.filter((s) => s !== shape.id) : [...selected, shape.id]
        setSelected(ids)
        return
      }
      if (!selected.includes(shape.id)) {
        ids = [shape.id]
        setSelected(ids)
      }
      const origins = new Map<string, Point>()
      for (const s of drawing.shapes) if (ids.includes(s.id) && !s.locked) origins.set(s.id, { x: s.x, y: s.y })
      beginGesture()
      gesture.current = { kind: 'move', start: point, origins, moved: false }
      return
    }
    gesture.current = { kind: 'marquee', start: point, current: point }
    if (!event.shiftKey) setSelected([])
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>): void {
    const g = gesture.current
    if (!g) return
    const point = toPage(event)
    switch (g.kind) {
      case 'move': {
        let dx = point.x - g.start.x
        let dy = point.y - g.start.y
        if (event.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        // Snap to the middle and the edges of the page when close.
        let guideX: number | null = null
        let guideY: number | null = null
        if (g.origins.size === 1) {
          const [id, origin] = [...g.origins][0]!
          const shape = docStore.get().drawing.shapes.find((s) => s.id === id)
          if (shape) {
            const box = normalBox({ ...shape, x: origin.x + dx, y: origin.y + dy })
            const tolerance = 6 / scale
            const xs = [[box.x + box.w / 2, drawing.width / 2], [box.x, 0], [box.x + box.w, drawing.width]]
            const ys = [[box.y + box.h / 2, drawing.height / 2], [box.y, 0], [box.y + box.h, drawing.height]]
            for (const [value, line] of xs) if (guideX === null && Math.abs(value! - line!) < tolerance) { dx += line! - value!; guideX = line! }
            for (const [value, line] of ys) if (guideY === null && Math.abs(value! - line!) < tolerance) { dy += line! - value!; guideY = line! }
          }
        }
        setGuides({ x: guideX, y: guideY })
        g.moved = g.moved || Math.abs(dx) + Math.abs(dy) > 0
        live((d) => updateShapes(d, [...g.origins.keys()], (s) => ({ x: g.origins.get(s.id)!.x + dx, y: g.origins.get(s.id)!.y + dy })))
        break
      }
      case 'resize': {
        const shape = g.shape
        const keep = event.shiftKey || shape.kind === 'image' || shape.kind === 'text'
        const box = resizedBox(shape, g.handle, { x: point.x - g.start.x, y: point.y - g.start.y }, keep)
        if (shape.kind === 'text') {
          const fontSize = Math.max(4, Math.round((shape.fontSize ?? 48) * (box.h / Math.max(1, Math.abs(shape.h)))))
          const size = textBox({ ...shape, fontSize })
          live((d) => updateShapes(d, [shape.id], () => ({ fontSize, ...size, x: box.x, y: box.y })))
        } else live((d) => updateShapes(d, [shape.id], () => box))
        break
      }
      case 'line-end': {
        const s = g.shape
        if (g.end === 0) live((d) => updateShapes(d, [s.id], () => ({ x: point.x, y: point.y, w: s.x + s.w - point.x, h: s.y + s.h - point.y })))
        else live((d) => updateShapes(d, [s.id], () => ({ w: point.x - s.x, h: point.y - s.y })))
        break
      }
      case 'create':
        g.current = point
        g.shift = event.shiftKey
        redraw((n) => n + 1)
        break
      case 'pen':
        g.points.push([point.x, point.y])
        redraw((n) => n + 1)
        break
      case 'marquee':
        g.current = point
        redraw((n) => n + 1)
        break
    }
  }

  function onPointerUp(): void {
    const g = gesture.current
    gesture.current = null
    setGuides({ x: null, y: null })
    if (!g) return
    if (g.kind === 'move' || g.kind === 'resize' || g.kind === 'line-end') {
      endGesture()
      return
    }
    if (g.kind === 'pen') {
      const shape = pathFromPoints(drawing, g.points)
      if (shape) {
        edit((d) => addShape(d, shape))
        setSelected([shape.id])
      }
      redraw((n) => n + 1)
      return
    }
    if (g.kind === 'marquee') {
      const box = normalBox({ x: g.start.x, y: g.start.y, w: g.current.x - g.start.x, h: g.current.y - g.start.y })
      if (box.w > 3 / scale || box.h > 3 / scale) {
        const hits = drawing.shapes
          .filter((s) => !s.hidden && !s.locked)
          .filter((s) => {
            const b = normalBox(s)
            return b.x < box.x + box.w && b.x + b.w > box.x && b.y < box.y + box.h && b.y + b.h > box.y
          })
          .map((s) => s.id)
        setSelected([...new Set([...uiStore.get().selected, ...hits])])
      }
      redraw((n) => n + 1)
      return
    }
    // A new shape. A click without dragging makes one in a standard size.
    const kind = g.tool as ShapeKind
    let box = boxFromDrag(g.start, g.current, g.shift, g.tool)
    if (Math.abs(box.w) < 4 / scale && Math.abs(box.h) < 4 / scale) {
      const size = DEFAULT_SIZE[kind] ?? { w: 160, h: 120 }
      box = kind === 'line' ? { x: g.start.x, y: g.start.y, ...size } : { x: g.start.x - size.w / 2, y: g.start.y - size.h / 2, ...size }
    }
    const shape = createShape(drawing, kind, box)
    edit((d) => addShape(d, shape))
    setTool('select')
    setSelected([shape.id])
  }

  const g = gesture.current
  let preview: React.ReactNode = null
  if (g?.kind === 'create') {
    const node = shapeNode(createShape(drawing, g.tool as ShapeKind, boxFromDrag(g.start, g.current, g.shift, g.tool)))
    preview = node && <g opacity={0.7}>{toReact(node)}</g>
  } else if (g?.kind === 'pen' && g.points.length > 1) {
    preview = <polyline points={g.points.map((p) => p.join(',')).join(' ')} fill="none" stroke="#1a1222" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
  } else if (g?.kind === 'marquee') {
    const box = normalBox({ x: g.start.x, y: g.start.y, w: g.current.x - g.start.x, h: g.current.y - g.start.y })
    preview = <rect className="vx-marquee" x={box.x} y={box.y} width={box.w} height={box.h} strokeWidth={1 / scale} />
  }

  const chosen = drawing.shapes.filter((s) => selected.includes(s.id) && !s.hidden)
  const single = chosen.length === 1 && !chosen[0]!.locked ? chosen[0]! : null

  return (
    <div
      ref={stageRef}
      className={`vx-stage vx-tool-${tool}`}
      tabIndex={0}
      role="application"
      aria-roledescription={t.edit.canvas}
      aria-label={t.edit.canvas}
      aria-describedby="vx-canvas-help"
      onKeyDown={onKey}
      onWheel={(event) => {
        if (!event.ctrlKey) return
        const next = scale * (event.deltaY < 0 ? 1.1 : 1 / 1.1)
        uiStore.set((state) => ({ ...state, zoom: Math.min(8, Math.max(0.05, next)) }))
      }}
    >
      <span id="vx-canvas-help" className="vx-sr">
        {t.edit.canvasHelp}
      </span>
      <svg
        ref={svgRef}
        className="vx-svg"
        width={drawing.width * scale}
        height={drawing.height * scale}
        viewBox={`0 0 ${drawing.width} ${drawing.height}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(event) => {
          const id = (event.target as Element).closest('[data-id]')?.getAttribute('data-id')
          if (drawing.shapes.find((s) => s.id === id)?.kind === 'text') window.dispatchEvent(new Event('vertex:focus-text'))
        }}
      >
        <defs>
          <pattern id="vx-checker" width="16" height="16" patternUnits="userSpaceOnUse">
            <rect width="16" height="16" fill="#ffffff" />
            <rect width="8" height="8" fill="#e4e0ea" />
            <rect x="8" y="8" width="8" height="8" fill="#e4e0ea" />
          </pattern>
          <clipPath id="vx-page">
            <rect width={drawing.width} height={drawing.height} />
          </clipPath>
        </defs>
        <rect className="vx-page" width={drawing.width} height={drawing.height} fill={drawing.background ?? 'url(#vx-checker)'} />
        <g clipPath="url(#vx-page)">
          {drawing.shapes.map((shape) => (
            <ShapeView key={shape.id} shape={shape} />
          ))}
        </g>
        {preview}
        {guides.x !== null && <line className="vx-guide" x1={guides.x} y1={0} x2={guides.x} y2={drawing.height} strokeWidth={1 / scale} />}
        {guides.y !== null && <line className="vx-guide" x1={0} y1={guides.y} x2={drawing.width} y2={guides.y} strokeWidth={1 / scale} />}
        {chosen.map((shape) => {
          const b = normalBox(shape)
          const pad = 4 / scale
          return (
            <rect
              key={shape.id}
              className="vx-outline"
              x={b.x - pad}
              y={b.y - pad}
              width={b.w + pad * 2}
              height={b.h + pad * 2}
              strokeWidth={1.5 / scale}
              strokeDasharray={`${5 / scale} ${3 / scale}`}
              transform={shape.rotation ? `rotate(${shape.rotation} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined}
            />
          )
        })}
        {single && single.kind === 'line' && (
          <g>
            {[
              ['p0', single.x, single.y],
              ['p1', single.x + single.w, single.y + single.h]
            ].map(([name, x, y]) => (
              <circle key={name as string} data-handle={name} className="vx-handle" cx={x as number} cy={y as number} r={handleSize / 1.4} strokeWidth={1.5 / scale} />
            ))}
          </g>
        )}
        {single && single.kind !== 'line' && (
          <g transform={single.rotation ? `rotate(${single.rotation} ${normalBox(single).x + normalBox(single).w / 2} ${normalBox(single).y + normalBox(single).h / 2})` : undefined}>
            {HANDLES.map((handle) => {
              const b = normalBox(single)
              const x = handle.includes('w') ? b.x : handle.includes('e') ? b.x + b.w : b.x + b.w / 2
              const y = handle.includes('n') ? b.y : handle.includes('s') ? b.y + b.h : b.y + b.h / 2
              return (
                <rect
                  key={handle}
                  data-handle={handle}
                  className={`vx-handle vx-handle-${handle}`}
                  x={x - handleSize / 2}
                  y={y - handleSize / 2}
                  width={handleSize}
                  height={handleSize}
                  strokeWidth={1.5 / scale}
                />
              )
            })}
          </g>
        )}
      </svg>
    </div>
  )
}
