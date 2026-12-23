/**
 * Draws shapes as SVG (the open standard for vector graphics, W3C).
 * One description is used for the screen and for the exported .svg file,
 * so both always look the same.
 */
import { FONTS, normalBox, safeImageSrc, type Drawing, type Shape } from './drawing'

export interface VNode {
  tag: string
  attrs: Record<string, string | number>
  children?: Array<VNode | string>
}

const r2 = (n: number): number => Math.round(n * 100) / 100

/** Corner points of a regular polygon or star inside the box. */
export function polygonPoints(shape: Shape): Array<[number, number]> {
  const box = normalBox(shape)
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const sides = Math.max(3, shape.sides ?? 6)
  const star = shape.kind === 'star'
  const count = star ? sides * 2 : sides
  const points: Array<[number, number]> = []
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count
    const factor = star && i % 2 === 1 ? 0.45 : 1
    points.push([r2(cx + (Math.cos(angle) * box.w * factor) / 2), r2(cy + (Math.sin(angle) * box.h * factor) / 2)])
  }
  return points
}

/** A smooth line through the freehand points (curves between the middles of the segments). */
export function pathData(shape: Shape): string {
  const points = (shape.points ?? []).map(([px, py]) => [r2(shape.x + px * shape.w), r2(shape.y + py * shape.h)] as const)
  if (points.length < 2) return ''
  let d = `M${points[0]![0]} ${points[0]![1]}`
  if (points.length === 2) return `${d} L${points[1]![0]} ${points[1]![1]}`
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]!
    const [nx, ny] = points[i + 1]!
    d += ` Q${x} ${y} ${r2((x + nx) / 2)} ${r2((y + ny) / 2)}`
  }
  const last = points[points.length - 1]!
  d += ` L${last[0]} ${last[1]}`
  return shape.closed ? `${d} Z` : d
}

export const LINE_HEIGHT = 1.2

function textNode(shape: Shape, common: Record<string, string | number>): VNode {
  const size = shape.fontSize ?? 48
  const lines = (shape.text ?? '').split('\n')
  const box = normalBox(shape)
  const align = shape.align ?? 'left'
  const x = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w : box.x
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
  return {
    tag: 'text',
    attrs: {
      ...common,
      x: r2(x),
      y: r2(box.y + size * 0.9),
      'font-family': FONTS[shape.font ?? 'inter'],
      'font-size': size,
      'font-weight': shape.bold ? 700 : 400,
      'font-style': shape.italic ? 'italic' : 'normal',
      'text-anchor': anchor,
      'xml:space': 'preserve'
    },
    children: lines.map((line, i) => ({ tag: 'tspan', attrs: { x: r2(x), dy: i === 0 ? 0 : `${LINE_HEIGHT}em` }, children: [line || ' '] }))
  }
}

/** Arrow head at the end of a line, as a small filled triangle. */
function arrowHead(shape: Shape): VNode {
  const ex = shape.x + shape.w
  const ey = shape.y + shape.h
  const angle = Math.atan2(shape.h, shape.w)
  const size = Math.max(10, shape.strokeWidth * 4)
  const left: [number, number] = [ex - size * Math.cos(angle - 0.45), ey - size * Math.sin(angle - 0.45)]
  const right: [number, number] = [ex - size * Math.cos(angle + 0.45), ey - size * Math.sin(angle + 0.45)]
  return { tag: 'polygon', attrs: { points: `${r2(ex)},${r2(ey)} ${r2(left[0])},${r2(left[1])} ${r2(right[0])},${r2(right[1])}`, fill: shape.stroke ?? '#000000', stroke: 'none' } }
}

export function shapeNode(shape: Shape): VNode | null {
  if (shape.hidden) return null
  const box = normalBox(shape)
  const common: Record<string, string | number> = {
    fill: shape.fill ?? 'none',
    stroke: shape.stroke ?? 'none',
    'stroke-width': shape.stroke ? shape.strokeWidth : 0,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round'
  }
  if (shape.kind === 'text') {
    common['stroke'] = shape.stroke ?? 'none'
    common['paint-order'] = 'stroke'
  }
  let node: VNode
  switch (shape.kind) {
    case 'rect':
      node = { tag: 'rect', attrs: { ...common, x: r2(box.x), y: r2(box.y), width: r2(box.w), height: r2(box.h), rx: r2(Math.min(shape.radius ?? 0, box.w / 2, box.h / 2)) } }
      break
    case 'ellipse':
      node = { tag: 'ellipse', attrs: { ...common, cx: r2(box.x + box.w / 2), cy: r2(box.y + box.h / 2), rx: r2(box.w / 2), ry: r2(box.h / 2) } }
      break
    case 'polygon':
    case 'star':
      node = { tag: 'polygon', attrs: { ...common, points: polygonPoints(shape).map((p) => p.join(',')).join(' ') } }
      break
    case 'line': {
      // With an arrow head the line stops inside the head, so its round end does not stick out.
      const length = Math.hypot(shape.w, shape.h) || 1
      const cut = shape.arrow ? Math.min(length, Math.max(10, shape.strokeWidth * 4) * 0.7) / length : 0
      const line: VNode = { tag: 'line', attrs: { ...common, fill: 'none', x1: r2(shape.x), y1: r2(shape.y), x2: r2(shape.x + shape.w * (1 - cut)), y2: r2(shape.y + shape.h * (1 - cut)) } }
      node = shape.arrow ? { tag: 'g', attrs: {}, children: [line, arrowHead(shape)] } : line
      break
    }
    case 'path':
      node = { tag: 'path', attrs: { ...common, d: pathData(shape) } }
      break
    case 'text':
      node = textNode(shape, common)
      break
    case 'image': {
      const src = safeImageSrc(shape.src)
      if (!src) return null
      node = { tag: 'image', attrs: { href: src, x: r2(box.x), y: r2(box.y), width: r2(box.w), height: r2(box.h), preserveAspectRatio: 'none' } }
      break
    }
  }
  const outer: Record<string, string | number> = {}
  if (shape.opacity < 1) outer['opacity'] = r2(shape.opacity)
  if (shape.rotation) outer['transform'] = `rotate(${r2(shape.rotation)} ${r2(box.x + box.w / 2)} ${r2(box.y + box.h / 2)})`
  if (Object.keys(outer).length) {
    if (node.tag === 'g') node.attrs = { ...node.attrs, ...outer }
    else node = { tag: 'g', attrs: outer, children: [node] }
  }
  return node
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function nodeToString(node: VNode | string): string {
  if (typeof node === 'string') return escape(node)
  const attrs = Object.entries(node.attrs)
    .map(([key, value]) => ` ${key}="${escape(String(value))}"`)
    .join('')
  if (!node.children?.length) return `<${node.tag}${attrs}/>`
  return `<${node.tag}${attrs}>${node.children.map(nodeToString).join('')}</${node.tag}>`
}

/** A complete .svg file of the page. `defs` can carry extra content, e.g. embedded fonts. */
export function drawingToSvg(drawing: Drawing, defs = ''): string {
  const body = drawing.shapes
    .map(shapeNode)
    .filter((n): n is VNode => n !== null)
    .map(nodeToString)
    .join('\n  ')
  const background = drawing.background ? `\n  <rect x="0" y="0" width="${drawing.width}" height="${drawing.height}" fill="${drawing.background}"/>` : ''
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${drawing.width}" height="${drawing.height}" viewBox="0 0 ${drawing.width} ${drawing.height}">` +
    `${defs ? `\n  <defs>${defs}</defs>` : ''}${background}\n  ${body}\n</svg>\n`
  )
}
