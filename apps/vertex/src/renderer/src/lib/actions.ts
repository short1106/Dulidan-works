/**
 * What the toolbar, the keyboard and the panels can do with the drawing.
 */
import { notify } from '@dulidan/design-system'
import interNormal from '@dulidan/design-system/fonts/inter-latin-wght-normal.woff2?inline'
import interItalic from '@dulidan/design-system/fonts/inter-latin-wght-italic.woff2?inline'
import rajdhani from '@dulidan/design-system/fonts/rajdhani-latin-700-normal.woff2?inline'
import {
  addShape,
  createShape,
  duplicateShapes,
  FONTS,
  newId,
  removeShapes,
  updateShapes,
  type Drawing,
  type Shape
} from '../../../main/drawing'
import { drawingToSvg, LINE_HEIGHT } from '../../../main/svg'
import { de as t } from '../i18n/de'
import { baseName, docStore, edit } from '../state/doc'
import { setSelected, setTool, uiStore } from '../state/ui'

export function selectedShapes(): Shape[] {
  const ids = new Set(uiStore.get().selected)
  return docStore.get().drawing.shapes.filter((s) => ids.has(s.id))
}

export function deleteSelected(): void {
  const ids = uiStore.get().selected
  if (!ids.length) return
  edit((d) => removeShapes(d, ids))
  setSelected([])
}

export function duplicateSelected(): void {
  const ids = uiStore.get().selected
  if (!ids.length) return
  let newIds: string[] = []
  edit((d) => {
    const result = duplicateShapes(d, ids)
    newIds = result.ids
    return result.drawing
  })
  setSelected(newIds)
}

export function nudge(dx: number, dy: number): void {
  const ids = selectedShapes()
    .filter((s) => !s.locked)
    .map((s) => s.id)
  if (!ids.length) return
  edit((d) => updateShapes(d, ids, (s) => ({ x: s.x + dx, y: s.y + dy })))
}

export function selectAll(): void {
  setTool('select')
  setSelected(docStore.get().drawing.shapes.filter((s) => !s.hidden && !s.locked).map((s) => s.id))
}

/** Tab key: the next (or previous) visible shape, so everything works without a mouse. */
export function cycleSelection(backwards: boolean): void {
  const shapes = docStore.get().drawing.shapes.filter((s) => !s.hidden)
  if (!shapes.length) return
  const current = uiStore.get().selected[0]
  const index = shapes.findIndex((s) => s.id === current)
  const next = index < 0 ? (backwards ? shapes.length - 1 : 0) : (index + (backwards ? -1 : 1) + shapes.length) % shapes.length
  setSelected([shapes[next]!.id])
}

// ---- Copy and paste (inside Vertex) ----

let clipboard: Shape[] = []

export function copySelected(): void {
  clipboard = selectedShapes().map((s) => ({ ...s }))
}

export function cutSelected(): void {
  copySelected()
  deleteSelected()
}

export function paste(): void {
  if (!clipboard.length) return
  const copies = clipboard.map((s) => ({ ...s, id: newId(), x: s.x + 20, y: s.y + 20, locked: false }))
  clipboard = copies.map((s) => ({ ...s }))
  edit((d) => ({ ...d, shapes: [...d.shapes, ...copies] }))
  setSelected(copies.map((s) => s.id))
}

// ---- Text ----

let measureCanvas: HTMLCanvasElement | null = null

/** Box size that fits the text (all lines, in its font). */
export function textBox(shape: Pick<Shape, 'text' | 'font' | 'fontSize' | 'bold' | 'italic'>): { w: number; h: number } {
  const size = shape.fontSize ?? 48
  const lines = (shape.text ?? '').split('\n')
  measureCanvas ??= document.createElement('canvas')
  const context = measureCanvas.getContext('2d')
  let width = 0
  if (context) {
    context.font = `${shape.italic ? 'italic ' : ''}${shape.bold ? 700 : 400} ${size}px ${FONTS[shape.font ?? 'inter']}`
    for (const line of lines) width = Math.max(width, context.measureText(line || ' ').width)
  } else width = Math.max(...lines.map((l) => l.length)) * size * 0.55
  return { w: Math.ceil(width + 4), h: Math.ceil(lines.length * size * LINE_HEIGHT) }
}

/** Changes text properties and lets the box grow or shrink with the text. */
export function changeText(id: string, patch: Partial<Shape>): void {
  edit((d) =>
    updateShapes(d, [id], (shape) => {
      const next = { ...shape, ...patch }
      const box = textBox(next)
      // Keep the side the text is aligned to in place.
      const x = next.align === 'center' ? shape.x + (shape.w - box.w) / 2 : next.align === 'right' ? shape.x + shape.w - box.w : shape.x
      return { ...patch, ...box, x }
    })
  )
}

// ---- Pictures ----

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

export function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/jpeg,image/gif,image/webp'
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

/** Reads a picture; big photos are made smaller (longest side 2400 px). */
function loadImage(file: File): Promise<{ src: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight))
      const width = Math.max(1, Math.round(image.naturalWidth * scale))
      const height = Math.max(1, Math.round(image.naturalHeight * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) return reject(new Error('canvas'))
      context.drawImage(image, 0, 0, width, height)
      const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
      resolve({ src: canvas.toDataURL(type, 0.9), width, height })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image'))
    }
    image.src = url
  })
}

export async function addImage(): Promise<void> {
  const file = await pickImage()
  if (!file) return
  if (file.size > MAX_IMAGE_BYTES) return notify(t.tools.imageTooBig, 'error')
  try {
    const image = await loadImage(file)
    const { drawing } = docStore.get()
    // Fits into 60 % of the page, in the middle.
    const scale = Math.min(1, (drawing.width * 0.6) / image.width, (drawing.height * 0.6) / image.height)
    const w = image.width * scale
    const h = image.height * scale
    const shape = createShape(drawing, 'image', { x: (drawing.width - w) / 2, y: (drawing.height - h) / 2, w, h }, { src: image.src, name: file.name.slice(0, 60) })
    edit((d) => addShape(d, shape))
    setTool('select')
    setSelected([shape.id])
  } catch {
    notify(t.tools.imageError, 'error')
  }
}

// ---- Export ----

/** The fonts used in the drawing, embedded, so the file looks the same everywhere. */
function fontDefs(drawing: Drawing): string {
  const used = new Set(drawing.shapes.filter((s) => s.kind === 'text' && !s.hidden).map((s) => s.font ?? 'inter'))
  let css = ''
  if (used.has('inter')) {
    css += `@font-face{font-family:Inter;font-style:normal;font-weight:100 900;src:url(${interNormal}) format('woff2')}`
    css += `@font-face{font-family:Inter;font-style:italic;font-weight:100 900;src:url(${interItalic}) format('woff2')}`
  }
  if (used.has('rajdhani')) css += `@font-face{font-family:Rajdhani;font-weight:100 900;src:url(${rajdhani}) format('woff2')}`
  return css ? `<style>${css}</style>` : ''
}

export function svgText(drawing: Drawing): string {
  return drawingToSvg(drawing, fontDefs(drawing))
}

export async function exportSvg(): Promise<void> {
  const { drawing, name } = docStore.get()
  try {
    if (await window.vertex.file.exportSvg(svgText(drawing), baseName(name))) notify(t.file.exported, 'success')
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
  }
}

/** Draws the SVG into a picture. Small pages are drawn larger, so the PNG stays sharp. */
export async function renderPng(drawing: Drawing): Promise<Uint8Array> {
  const scale = Math.max(1, Math.min(4, 2000 / Math.max(drawing.width, drawing.height)))
  const blob = new Blob([svgText(drawing)], { type: 'image/svg+xml' })
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('svg'))
      image.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(drawing.width * scale)
    canvas.height = Math.round(drawing.height * scale)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'))
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function exportPng(): Promise<void> {
  const { drawing, name } = docStore.get()
  try {
    if (await window.vertex.file.exportPng(await renderPng(drawing), baseName(name))) notify(t.file.exported, 'success')
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
  }
}

export async function exportPdf(): Promise<void> {
  const { drawing, name } = docStore.get()
  try {
    if (await window.vertex.pdf.export(baseName(name), drawing.width, drawing.height)) notify(t.file.exported, 'success')
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
  }
}
