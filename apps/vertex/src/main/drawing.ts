/**
 * Vertex's drawing: a page (artboard) with shapes, plus the file format
 * (.vertex, a JSON file with a version number). Plain data and pure
 * functions: a change returns a new drawing, which makes undo simple.
 * Units are pixels at 96 dpi (1 mm = 3.7795 px).
 */

export const FORMAT = 'dulidan-vertex'
export const FORMAT_VERSION = 1
export const PX_PER_MM = 96 / 25.4

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'polygon' | 'star' | 'text' | 'path' | 'image'
export type FontId = 'inter' | 'rajdhani' | 'serif' | 'mono'
export type TextAlign = 'left' | 'center' | 'right'

export interface Shape {
  id: string
  kind: ShapeKind
  /** Name in the layer list. */
  name: string
  /** Box: top left corner and size. A line goes from (x, y) to (x + w, y + h); w and h may be negative there. */
  x: number
  y: number
  w: number
  h: number
  /** Turn around the middle of the box, in degrees. */
  rotation: number
  /** Fill color "#rrggbb" or null for none. */
  fill: string | null
  stroke: string | null
  strokeWidth: number
  /** 0 to 1. */
  opacity: number
  hidden: boolean
  locked: boolean
  /** Rounded corners of rectangles. */
  radius?: number
  /** Corners of polygons and points of stars. */
  sides?: number
  /** Arrow head at the end of a line. */
  arrow?: boolean
  text?: string
  font?: FontId
  fontSize?: number
  bold?: boolean
  italic?: boolean
  align?: TextAlign
  /** Freehand path: points between 0 and 1 inside the box. */
  points?: Array<[number, number]>
  closed?: boolean
  /** Picture as data URL, so the file contains everything. */
  src?: string
}

export interface Drawing {
  width: number
  height: number
  /** Page color or null for transparent. */
  background: string | null
  /** From bottom to top. */
  shapes: Shape[]
}

export interface PageSize {
  id: string
  label: string
  width: number
  height: number
}

const mm = (value: number): number => Math.round(value * PX_PER_MM * 100) / 100

/** Ready-made page sizes. */
export const PAGE_SIZES: PageSize[] = [
  { id: 'a4', label: 'A4 hoch (Flyer, Aushang)', width: mm(210), height: mm(297) },
  { id: 'a4q', label: 'A4 quer', width: mm(297), height: mm(210) },
  { id: 'a5', label: 'A5 hoch (kleiner Flyer)', width: mm(148), height: mm(210) },
  { id: 'a3', label: 'A3 hoch (Plakat)', width: mm(297), height: mm(420) },
  { id: 'karte', label: 'Visitenkarte (85 × 55 mm)', width: mm(85), height: mm(55) },
  { id: 'quadrat', label: 'Quadrat 1080 px (soziale Medien)', width: 1080, height: 1080 },
  { id: 'logo', label: 'Logo 512 px', width: 512, height: 512 },
  { id: 'banner', label: 'Banner 1920 × 1080 px', width: 1920, height: 1080 }
]

export const FONTS: Record<FontId, string> = {
  inter: "Inter, 'Segoe UI', sans-serif",
  rajdhani: 'Rajdhani, Inter, sans-serif',
  serif: "Georgia, 'Times New Roman', serif",
  mono: "Consolas, 'Courier New', monospace"
}

/** Colors to choose from quickly. */
export const PALETTE = [
  '#000000', '#ffffff', '#8122b5', '#c020b8', '#f5b8f2', '#e53935', '#fb8c00', '#fdd835',
  '#43a047', '#00897b', '#1e88e5', '#3949ab', '#6d4c41', '#757575', '#bdbdbd', '#1a1222'
]

let counter = 0
export function newId(): string {
  counter++
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function newDrawing(size: PageSize = PAGE_SIZES[0]!): Drawing {
  return { width: size.width, height: size.height, background: '#ffffff', shapes: [] }
}

const NAMES: Record<ShapeKind, string> = {
  rect: 'Rechteck',
  ellipse: 'Kreis',
  line: 'Linie',
  polygon: 'Vieleck',
  star: 'Stern',
  text: 'Text',
  path: 'Zeichnung',
  image: 'Bild'
}

/** A new shape with sensible defaults, numbered in its name ("Rechteck 2"). */
export function createShape(drawing: Drawing, kind: ShapeKind, box: { x: number; y: number; w: number; h: number }, extra: Partial<Shape> = {}): Shape {
  const count = drawing.shapes.filter((s) => s.kind === kind).length + 1
  const base: Shape = {
    id: newId(),
    kind,
    name: `${NAMES[kind]} ${count}`,
    ...box,
    rotation: 0,
    fill: '#8122b5',
    stroke: null,
    strokeWidth: 2,
    opacity: 1,
    hidden: false,
    locked: false
  }
  switch (kind) {
    case 'rect':
      base.radius = 0
      break
    case 'polygon':
      base.sides = 6
      break
    case 'star':
      base.sides = 5
      base.fill = '#fdd835'
      break
    case 'line':
      base.fill = null
      base.stroke = '#1a1222'
      base.strokeWidth = 4
      base.arrow = false
      break
    case 'path':
      base.fill = null
      base.stroke = '#1a1222'
      base.strokeWidth = 4
      base.points = []
      base.closed = false
      break
    case 'text':
      base.fill = '#1a1222'
      base.text = 'Text'
      base.font = 'inter'
      base.fontSize = 48
      base.bold = false
      base.italic = false
      base.align = 'left'
      break
    case 'image':
      base.fill = null
      break
  }
  return { ...base, ...extra }
}

// ---- Changing the drawing ----

export function addShape(drawing: Drawing, shape: Shape): Drawing {
  return { ...drawing, shapes: [...drawing.shapes, shape] }
}

export function updateShapes(drawing: Drawing, ids: readonly string[], change: (shape: Shape) => Partial<Shape>): Drawing {
  const set = new Set(ids)
  return { ...drawing, shapes: drawing.shapes.map((shape) => (set.has(shape.id) ? { ...shape, ...change(shape) } : shape)) }
}

export function removeShapes(drawing: Drawing, ids: readonly string[]): Drawing {
  const set = new Set(ids)
  return { ...drawing, shapes: drawing.shapes.filter((shape) => !set.has(shape.id)) }
}

/** Copies shapes, a little to the right and down. Returns the new ids too. */
export function duplicateShapes(drawing: Drawing, ids: readonly string[], offset = 20): { drawing: Drawing; ids: string[] } {
  const set = new Set(ids)
  const copies = drawing.shapes
    .filter((shape) => set.has(shape.id))
    .map((shape) => ({ ...shape, id: newId(), name: `${shape.name} Kopie`, x: shape.x + offset, y: shape.y + offset, locked: false }))
  return { drawing: { ...drawing, shapes: [...drawing.shapes, ...copies] }, ids: copies.map((c) => c.id) }
}

/** Moves shapes in the stacking order: 'front', 'back', 'forward' (one up), 'backward'. */
export function arrange(drawing: Drawing, ids: readonly string[], where: 'front' | 'back' | 'forward' | 'backward'): Drawing {
  const set = new Set(ids)
  const chosen = drawing.shapes.filter((s) => set.has(s.id))
  const rest = drawing.shapes.filter((s) => !set.has(s.id))
  if (where === 'front') return { ...drawing, shapes: [...rest, ...chosen] }
  if (where === 'back') return { ...drawing, shapes: [...chosen, ...rest] }
  const shapes = [...drawing.shapes]
  const order = where === 'forward' ? [...shapes.keys()].reverse() : [...shapes.keys()]
  for (const i of order) {
    const j = where === 'forward' ? i + 1 : i - 1
    if (j < 0 || j >= shapes.length) continue
    if (set.has(shapes[i]!.id) && !set.has(shapes[j]!.id)) [shapes[i], shapes[j]] = [shapes[j]!, shapes[i]!]
  }
  return { ...drawing, shapes }
}

/** The box of a shape with positive width and height (lines may point left or up). */
export function normalBox(shape: Pick<Shape, 'x' | 'y' | 'w' | 'h'>): { x: number; y: number; w: number; h: number } {
  return {
    x: Math.min(shape.x, shape.x + shape.w),
    y: Math.min(shape.y, shape.y + shape.h),
    w: Math.abs(shape.w),
    h: Math.abs(shape.h)
  }
}

/** The box around several shapes (rotation is ignored). */
export function boundsOf(shapes: readonly Shape[]): { x: number; y: number; w: number; h: number } | null {
  if (!shapes.length) return null
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const shape of shapes) {
    const box = normalBox(shape)
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.w)
    bottom = Math.max(bottom, box.y + box.h)
  }
  return { x: left, y: top, w: right - left, h: bottom - top }
}

export type AlignTo = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

/**
 * Lines up shapes. One shape is aligned on the page; several shapes
 * are aligned with each other.
 */
export function alignShapes(drawing: Drawing, ids: readonly string[], to: AlignTo): Drawing {
  const set = new Set(ids)
  const chosen = drawing.shapes.filter((s) => set.has(s.id) && !s.locked)
  if (!chosen.length) return drawing
  const area = chosen.length === 1 ? { x: 0, y: 0, w: drawing.width, h: drawing.height } : boundsOf(chosen)!
  return updateShapes(
    drawing,
    chosen.map((s) => s.id),
    (shape) => {
      const box = normalBox(shape)
      let dx = 0
      let dy = 0
      if (to === 'left') dx = area.x - box.x
      if (to === 'center') dx = area.x + area.w / 2 - (box.x + box.w / 2)
      if (to === 'right') dx = area.x + area.w - (box.x + box.w)
      if (to === 'top') dy = area.y - box.y
      if (to === 'middle') dy = area.y + area.h / 2 - (box.y + box.h / 2)
      if (to === 'bottom') dy = area.y + area.h - (box.y + box.h)
      return { x: shape.x + dx, y: shape.y + dy }
    }
  )
}

/** Turns freehand points (page coordinates) into a path shape with points inside its box. */
export function pathFromPoints(drawing: Drawing, points: Array<[number, number]>, style: Partial<Shape> = {}): Shape | null {
  const simplified = simplify(points, 1.5)
  if (simplified.length < 2) return null
  const xs = simplified.map((p) => p[0])
  const ys = simplified.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const w = Math.max(1, Math.max(...xs) - x)
  const h = Math.max(1, Math.max(...ys) - y)
  const relative = simplified.map(([px, py]) => [round((px - x) / w, 4), round((py - y) / h, 4)] as [number, number])
  return createShape(drawing, 'path', { x, y, w, h }, { ...style, points: relative })
}

function round(value: number, digits = 2): number {
  const f = Math.pow(10, digits)
  return Math.round(value * f) / f
}

/** Leaves out points that hardly change the line (Ramer-Douglas-Peucker). */
export function simplify(points: Array<[number, number]>, tolerance: number): Array<[number, number]> {
  if (points.length < 3) return points
  const distance = (p: [number, number], a: [number, number], b: [number, number]): number => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    if (length === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
    return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / length
  }
  const keep = new Array<boolean>(points.length).fill(false)
  keep[0] = true
  keep[points.length - 1] = true
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length) {
    const [start, end] = stack.pop()!
    let max = 0
    let index = -1
    for (let i = start + 1; i < end; i++) {
      const d = distance(points[i]!, points[start]!, points[end]!)
      if (d > max) {
        max = d
        index = i
      }
    }
    if (index >= 0 && max > tolerance) {
      keep[index] = true
      stack.push([start, index], [index, end])
    }
  }
  return points.filter((_, i) => keep[i])
}

// ---- File format ----

export function serializeFile(drawing: Drawing): string {
  return JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, ...drawing })
}

const KINDS: ShapeKind[] = ['rect', 'ellipse', 'line', 'polygon', 'star', 'text', 'path', 'image']
const COLOR = /^#[0-9a-f]{6}$/i

function num(value: unknown, fallback: number, min = -1e6, max = 1e6): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function color(value: unknown, fallback: string | null): string | null {
  if (value === null) return null
  return typeof value === 'string' && COLOR.test(value) ? value.toLowerCase() : fallback
}

/** Only allows pictures as embedded PNG, JPEG, GIF or WebP data, nothing from the internet. */
export function safeImageSrc(value: unknown): string | null {
  return typeof value === 'string' && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null
}

export function normalizeShape(raw: unknown): Shape | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  const kind = s['kind'] as ShapeKind
  if (!KINDS.includes(kind)) return null
  const shape: Shape = {
    id: typeof s['id'] === 'string' && s['id'] ? s['id'] : newId(),
    kind,
    name: typeof s['name'] === 'string' ? s['name'].slice(0, 80) : NAMES[kind],
    x: num(s['x'], 0),
    y: num(s['y'], 0),
    w: num(s['w'], 100),
    h: num(s['h'], 100),
    rotation: num(s['rotation'], 0, -360, 360),
    fill: color(s['fill'], null),
    stroke: color(s['stroke'], null),
    strokeWidth: num(s['strokeWidth'], 2, 0, 500),
    opacity: num(s['opacity'], 1, 0, 1),
    hidden: s['hidden'] === true,
    locked: s['locked'] === true
  }
  if (kind === 'rect') shape.radius = num(s['radius'], 0, 0, 10000)
  if (kind === 'polygon' || kind === 'star') shape.sides = Math.round(num(s['sides'], kind === 'star' ? 5 : 6, 3, 40))
  if (kind === 'line') shape.arrow = s['arrow'] === true
  if (kind === 'text') {
    shape.text = typeof s['text'] === 'string' ? s['text'].slice(0, 10000) : ''
    shape.font = (['inter', 'rajdhani', 'serif', 'mono'] as FontId[]).includes(s['font'] as FontId) ? (s['font'] as FontId) : 'inter'
    shape.fontSize = num(s['fontSize'], 48, 4, 1000)
    shape.bold = s['bold'] === true
    shape.italic = s['italic'] === true
    shape.align = s['align'] === 'center' || s['align'] === 'right' ? s['align'] : 'left'
  }
  if (kind === 'path') {
    const points = Array.isArray(s['points']) ? s['points'] : []
    shape.points = points
      .filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v)))
      .slice(0, 20000)
    shape.closed = s['closed'] === true
    if (shape.points.length < 2) return null
  }
  if (kind === 'image') {
    const src = safeImageSrc(s['src'])
    if (!src) return null
    shape.src = src
  }
  return shape
}

export function normalizeDrawing(raw: unknown): Drawing {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const shapes = (Array.isArray(d['shapes']) ? d['shapes'] : []).map(normalizeShape).filter((s): s is Shape => s !== null)
  const ids = new Set<string>()
  for (const shape of shapes) {
    if (ids.has(shape.id)) shape.id = newId()
    ids.add(shape.id)
  }
  return {
    width: num(d['width'], PAGE_SIZES[0]!.width, 16, 20000),
    height: num(d['height'], PAGE_SIZES[0]!.height, 16, 20000),
    background: color(d['background'], '#ffffff'),
    shapes
  }
}

export function parseFile(text: string): Drawing {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Diese Datei ist keine Vertex-Grafik oder sie ist beschädigt.')
  }
  const meta = data as { format?: unknown; version?: unknown }
  if (!data || typeof data !== 'object' || meta.format !== FORMAT) throw new Error('Diese Datei ist keine Vertex-Grafik.')
  if (typeof meta.version === 'number' && meta.version > FORMAT_VERSION) {
    throw new Error('Diese Grafik wurde mit einer neueren Vertex-Version gespeichert. Bitte Vertex aktualisieren.')
  }
  return normalizeDrawing(data)
}
