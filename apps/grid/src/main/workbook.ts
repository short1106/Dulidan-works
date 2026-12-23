/**
 * Grid's workbook: sheets with cells, plus the file format (.grid, a JSON
 * file with a version number). Everything here is plain data and pure
 * functions: a change returns a new workbook, which makes undo simple.
 */
import { cellKey, parseCellKey, type Rect } from './engine/address'
import { Calculator, compare, type CellSource } from './engine/calc'
import { isFormula, type NumberFormat } from './engine/input'
import { adjustForInsertDelete, removeSheetInFormula, renameSheetInFormula, shiftFormula, type Axis } from './engine/rewrite'
import type { Value } from './engine/values'

export const FORMAT = 'dulidan-grid'
export const FORMAT_VERSION = 1

export type Align = 'left' | 'center' | 'right'

export interface CellStyle {
  bold?: boolean
  italic?: boolean
  align?: Align
  format?: NumberFormat
  decimals?: number
  /** Background color, e.g. "#fff3b0". */
  fill?: string
}

export interface Cell {
  /** What was typed: a number, text or a formula starting with "=". */
  input: string
  style?: CellStyle
}

export interface Sheet {
  id: string
  name: string
  /** Keyed by cell name, e.g. "B3". Empty cells are not stored. */
  cells: Record<string, Cell>
  /** Column widths in pixels by column number; missing means the default. */
  colWidths: Record<string, number>
  /** Number of rows and columns shown (grows when needed). */
  rows: number
  cols: number
}

export interface Workbook {
  sheets: Sheet[]
}

export const DEFAULT_ROWS = 100
export const DEFAULT_COLS = 26
export const DEFAULT_COL_WIDTH = 110

/** Background colors to choose from. All keep dark text readable (WCAG AA). */
export const FILL_COLORS = ['#fff3b0', '#d7f5d0', '#d4e8ff', '#ffd9d4', '#eadcff', '#e8e8e8']

let counter = 0
export function newId(): string {
  counter++
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function newSheet(name: string): Sheet {
  return { id: newId(), name, cells: {}, colWidths: {}, rows: DEFAULT_ROWS, cols: DEFAULT_COLS }
}

export function newWorkbook(): Workbook {
  return { sheets: [newSheet('Tabelle1')] }
}

// ---- Size and calculation ----

const usedCache = new WeakMap<Record<string, Cell>, { rows: number; cols: number }>()

/** Rows and columns that hold anything (1-based counts). */
export function usedSize(sheet: Sheet): { rows: number; cols: number } {
  let size = usedCache.get(sheet.cells)
  if (!size) {
    size = { rows: 0, cols: 0 }
    for (const key of Object.keys(sheet.cells)) {
      const pos = parseCellKey(key)
      if (!pos) continue
      if (pos.row + 1 > size.rows) size.rows = pos.row + 1
      if (pos.col + 1 > size.cols) size.cols = pos.col + 1
    }
    usedCache.set(sheet.cells, size)
  }
  return size
}

export function cellSource(workbook: Workbook): CellSource {
  const byId = new Map(workbook.sheets.map((sheet) => [sheet.id, sheet]))
  const byName = new Map(workbook.sheets.map((sheet) => [sheet.name.toLowerCase(), sheet.id]))
  return {
    sheetId: (name) => byName.get(name.toLowerCase()) ?? null,
    input: (sheetId, col, row) => byId.get(sheetId)?.cells[cellKey(col, row)]?.input,
    usedSize: (sheetId) => {
      const sheet = byId.get(sheetId)
      return sheet ? usedSize(sheet) : { rows: 0, cols: 0 }
    }
  }
}

/**
 * Calculates all cells once, top to bottom (so long running totals do not
 * go deep), and returns a lookup for the values.
 */
export function calculate(workbook: Workbook): Calculator {
  const calc = new Calculator(cellSource(workbook))
  for (const sheet of workbook.sheets) {
    const keys = Object.keys(sheet.cells)
      .map((key) => parseCellKey(key))
      .filter((pos): pos is NonNullable<typeof pos> => pos !== null)
      .sort((a, b) => a.row - b.row || a.col - b.col)
    for (const pos of keys) calc.value(sheet.id, pos.col, pos.row)
  }
  return calc
}

// ---- Changing cells ----

export interface CellUpdate {
  col: number
  row: number
  /** New input; undefined keeps the old one. */
  input?: string
  /** Style changes; a property set to undefined is removed. null removes all styles. */
  style?: Partial<CellStyle> | null
}

export function sheetIndex(workbook: Workbook, sheetId: string): number {
  const index = workbook.sheets.findIndex((sheet) => sheet.id === sheetId)
  if (index < 0) throw new Error('Blatt nicht gefunden')
  return index
}

function replaceSheet(workbook: Workbook, sheet: Sheet): Workbook {
  return { ...workbook, sheets: workbook.sheets.map((s) => (s.id === sheet.id ? sheet : s)) }
}

export function setCells(workbook: Workbook, sheetId: string, updates: CellUpdate[]): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  const cells = { ...sheet.cells }
  let rows = sheet.rows
  let cols = sheet.cols
  for (const update of updates) {
    const key = cellKey(update.col, update.row)
    const old = cells[key]
    const input = update.input ?? old?.input ?? ''
    let style: CellStyle | undefined = old?.style
    if (update.style === null) style = undefined
    else if (update.style) {
      style = { ...style, ...update.style }
      for (const name of Object.keys(style) as Array<keyof CellStyle>) if (style[name] === undefined) delete style[name]
      if (Object.keys(style).length === 0) style = undefined
    }
    if (input === '' && !style) delete cells[key]
    else cells[key] = style ? { input, style } : { input }
    rows = Math.max(rows, update.row + 1)
    cols = Math.max(cols, update.col + 1)
  }
  return replaceSheet(workbook, { ...sheet, cells, rows, cols })
}

export function setColWidth(workbook: Workbook, sheetId: string, col: number, width: number): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  const clamped = Math.round(Math.min(600, Math.max(40, width)))
  return replaceSheet(workbook, { ...sheet, colWidths: { ...sheet.colWidths, [col]: clamped } })
}

export function colWidth(sheet: Sheet, col: number): number {
  return sheet.colWidths[col] ?? DEFAULT_COL_WIDTH
}

export function growSheet(workbook: Workbook, sheetId: string, rows: number, cols: number): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  if (rows <= sheet.rows && cols <= sheet.cols) return workbook
  return replaceSheet(workbook, { ...sheet, rows: Math.max(rows, sheet.rows), cols: Math.max(cols, sheet.cols) })
}

/** Applies `change` to every formula in the workbook. `change` gets the formula and the name of its sheet. */
function mapFormulas(workbook: Workbook, change: (formula: string, sheetName: string) => string): Workbook {
  return {
    ...workbook,
    sheets: workbook.sheets.map((sheet) => {
      let cells: Record<string, Cell> | null = null
      for (const [key, cell] of Object.entries(sheet.cells)) {
        if (!isFormula(cell.input)) continue
        const next = change(cell.input, sheet.name)
        if (next !== cell.input) {
          cells ??= { ...sheet.cells }
          cells[key] = { ...cell, input: next }
        }
      }
      return cells ? { ...sheet, cells } : sheet
    })
  }
}

/** Inserts (count > 0) or deletes (count < 0) rows or columns at `index`. */
export function insertDelete(workbook: Workbook, sheetId: string, axis: Axis, index: number, count: number): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  // First fix the formulas everywhere, then move the cells of this sheet.
  const adjusted = mapFormulas(workbook, (formula, sheetName) => adjustForInsertDelete(formula, sheetName, sheet.name, axis, index, count))
  const current = adjusted.sheets[sheetIndex(adjusted, sheetId)]!
  const cells: Record<string, Cell> = {}
  for (const [key, cell] of Object.entries(current.cells)) {
    const pos = parseCellKey(key)
    if (!pos) continue
    const v = axis === 'row' ? pos.row : pos.col
    let moved = v
    if (count > 0 && v >= index) moved = v + count
    if (count < 0) {
      if (v >= index && v < index - count) continue
      if (v >= index - count) moved = v + count
    }
    const target = axis === 'row' ? cellKey(pos.col, moved) : cellKey(moved, pos.row)
    cells[target] = cell
  }
  let colWidths = current.colWidths
  if (axis === 'col') {
    colWidths = {}
    for (const [key, width] of Object.entries(current.colWidths)) {
      const v = Number(key)
      if (count < 0 && v >= index && v < index - count) continue
      const moved = count > 0 ? (v >= index ? v + count : v) : v >= index - count ? v + count : v
      colWidths[moved] = width
    }
  }
  const rows = axis === 'row' ? Math.max(1, current.rows + count) : current.rows
  const cols = axis === 'col' ? Math.max(1, current.cols + count) : current.cols
  return replaceSheet(adjusted, { ...current, cells, colWidths, rows, cols })
}

// ---- Copy and paste ----

export interface Clip {
  /** Inputs and styles, row by row; null for an empty cell. */
  cells: Array<Array<Cell | null>>
  /** Where the copied block started, to move formulas on paste. */
  origin: { col: number; row: number }
}

export function copyRect(sheet: Sheet, rect: Rect): Clip {
  const cells: Array<Array<Cell | null>> = []
  for (let row = rect.top; row <= rect.bottom; row++) {
    const line: Array<Cell | null> = []
    for (let col = rect.left; col <= rect.right; col++) line.push(sheet.cells[cellKey(col, row)] ?? null)
    cells.push(line)
  }
  return { cells, origin: { col: rect.left, row: rect.top } }
}

/** Pastes at (col, row). Formulas move with the cells, like in other spreadsheets. */
export function pasteClip(workbook: Workbook, sheetId: string, clip: Clip, col: number, row: number): Workbook {
  const updates: CellUpdate[] = []
  clip.cells.forEach((line, r) =>
    line.forEach((cell, c) => {
      const input = cell ? (isFormula(cell.input) ? shiftFormula(cell.input, row - clip.origin.row, col - clip.origin.col) : cell.input) : ''
      updates.push({ col: col + c, row: row + r, input, style: cell?.style ? { ...cell.style } : null })
    })
  )
  return setCells(workbook, sheetId, updates)
}

/** Fills the rest of `rect` from its first row (down) or first column (right). */
export function fill(workbook: Workbook, sheetId: string, rect: Rect, direction: 'down' | 'right'): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  const updates: CellUpdate[] = []
  if (direction === 'down') {
    for (let col = rect.left; col <= rect.right; col++) {
      const source = sheet.cells[cellKey(col, rect.top)]
      for (let row = rect.top + 1; row <= rect.bottom; row++) {
        const input = source ? (isFormula(source.input) ? shiftFormula(source.input, row - rect.top, 0) : source.input) : ''
        updates.push({ col, row, input, style: source?.style ? { ...source.style } : null })
      }
    }
  } else {
    for (let row = rect.top; row <= rect.bottom; row++) {
      const source = sheet.cells[cellKey(rect.left, row)]
      for (let col = rect.left + 1; col <= rect.right; col++) {
        const input = source ? (isFormula(source.input) ? shiftFormula(source.input, 0, col - rect.left) : source.input) : ''
        updates.push({ col, row, input, style: source?.style ? { ...source.style } : null })
      }
    }
  }
  return setCells(workbook, sheetId, updates)
}

// ---- Sorting ----

/** Sorts the rows of `rect` by the values in column `keyCol`. Empty cells go last. */
export function sortRows(workbook: Workbook, sheetId: string, rect: Rect, keyCol: number, ascending: boolean): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  const calc = calculate(workbook)
  const rows: Array<{ row: number; key: Value }> = []
  for (let row = rect.top; row <= rect.bottom; row++) rows.push({ row, key: calc.value(sheetId, keyCol, row) })
  const sorted = [...rows].sort((a, b) => {
    if (a.key === null || a.key === '') return b.key === null || b.key === '' ? a.row - b.row : 1
    if (b.key === null || b.key === '') return -1
    const c = compare(a.key, b.key)
    return (ascending ? c : -c) || a.row - b.row
  })
  const updates: CellUpdate[] = []
  sorted.forEach((entry, i) => {
    const targetRow = rect.top + i
    for (let col = rect.left; col <= rect.right; col++) {
      const cell = sheet.cells[cellKey(col, entry.row)]
      const input = cell ? (isFormula(cell.input) ? shiftFormula(cell.input, targetRow - entry.row, 0) : cell.input) : ''
      updates.push({ col, row: targetRow, input, style: cell?.style ? { ...cell.style } : null })
    }
  })
  return setCells(workbook, sheetId, updates)
}

// ---- Sheets ----

export function uniqueSheetName(workbook: Workbook, base = 'Tabelle'): string {
  const names = new Set(workbook.sheets.map((sheet) => sheet.name.toLowerCase()))
  for (let n = workbook.sheets.length + 1; ; n++) {
    const name = `${base}${n}`
    if (!names.has(name.toLowerCase())) return name
  }
}

export function addSheet(workbook: Workbook): { workbook: Workbook; sheet: Sheet } {
  const sheet = newSheet(uniqueSheetName(workbook))
  return { workbook: { ...workbook, sheets: [...workbook.sheets, sheet] }, sheet }
}

/** Checks a new sheet name. Returns a German message or null when it is fine. */
export function checkSheetName(workbook: Workbook, sheetId: string, name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Der Name darf nicht leer sein.'
  if (trimmed.length > 31) return 'Der Name darf höchstens 31 Zeichen haben.'
  if (/[\\/?*[\]:!']/.test(trimmed)) return 'Diese Zeichen gehen nicht im Namen: \\ / ? * [ ] : ! \''
  if (workbook.sheets.some((sheet) => sheet.id !== sheetId && sheet.name.toLowerCase() === trimmed.toLowerCase())) return 'Ein Blatt mit diesem Namen gibt es schon.'
  return null
}

export function renameSheet(workbook: Workbook, sheetId: string, name: string): Workbook {
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  const trimmed = name.trim()
  const renamed = mapFormulas(workbook, (formula) => renameSheetInFormula(formula, sheet.name, trimmed))
  return replaceSheet(renamed, { ...renamed.sheets[sheetIndex(renamed, sheetId)]!, name: trimmed })
}

export function removeSheet(workbook: Workbook, sheetId: string): Workbook {
  if (workbook.sheets.length <= 1) return workbook
  const sheet = workbook.sheets[sheetIndex(workbook, sheetId)]!
  const rest = { ...workbook, sheets: workbook.sheets.filter((s) => s.id !== sheetId) }
  return mapFormulas(rest, (formula) => removeSheetInFormula(formula, sheet.name))
}

export function moveSheet(workbook: Workbook, sheetId: string, delta: number): Workbook {
  const index = sheetIndex(workbook, sheetId)
  const target = index + delta
  if (target < 0 || target >= workbook.sheets.length) return workbook
  const sheets = [...workbook.sheets]
  const [sheet] = sheets.splice(index, 1)
  sheets.splice(target, 0, sheet!)
  return { ...workbook, sheets }
}

// ---- File format ----

export function serializeFile(workbook: Workbook): string {
  return JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, sheets: workbook.sheets }, null, 1)
}

const FORMATS: NumberFormat[] = ['standard', 'zahl', 'euro', 'prozent', 'datum', 'text']

function normalizeStyle(raw: unknown): CellStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const s = raw as Record<string, unknown>
  const style: CellStyle = {}
  if (s['bold'] === true) style.bold = true
  if (s['italic'] === true) style.italic = true
  if (s['align'] === 'left' || s['align'] === 'center' || s['align'] === 'right') style.align = s['align']
  if (typeof s['format'] === 'string' && FORMATS.includes(s['format'] as NumberFormat)) style.format = s['format'] as NumberFormat
  if (typeof s['decimals'] === 'number' && s['decimals'] >= 0 && s['decimals'] <= 10) style.decimals = Math.trunc(s['decimals'])
  if (typeof s['fill'] === 'string' && /^#[0-9a-f]{6}$/i.test(s['fill'])) style.fill = s['fill']
  return Object.keys(style).length ? style : undefined
}

export function normalizeSheet(raw: unknown, fallbackName: string): Sheet {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const cells: Record<string, Cell> = {}
  let rows = DEFAULT_ROWS
  let cols = DEFAULT_COLS
  if (s['cells'] && typeof s['cells'] === 'object') {
    for (const [key, value] of Object.entries(s['cells'] as Record<string, unknown>)) {
      const pos = parseCellKey(key)
      if (!pos || !value || typeof value !== 'object') continue
      const input = (value as { input?: unknown }).input
      const style = normalizeStyle((value as { style?: unknown }).style)
      if (typeof input !== 'string' || (input === '' && !style)) continue
      cells[cellKey(pos.col, pos.row)] = style ? { input, style } : { input }
      rows = Math.max(rows, pos.row + 1)
      cols = Math.max(cols, pos.col + 1)
    }
  }
  const colWidths: Record<string, number> = {}
  if (s['colWidths'] && typeof s['colWidths'] === 'object') {
    for (const [key, value] of Object.entries(s['colWidths'] as Record<string, unknown>)) {
      if (/^\d+$/.test(key) && typeof value === 'number' && value >= 20 && value <= 2000) colWidths[key] = Math.round(value)
    }
  }
  const name = typeof s['name'] === 'string' && s['name'].trim() ? s['name'].trim().slice(0, 31) : fallbackName
  const wantRows = typeof s['rows'] === 'number' ? Math.min(100000, Math.max(1, Math.trunc(s['rows']))) : DEFAULT_ROWS
  const wantCols = typeof s['cols'] === 'number' ? Math.min(702, Math.max(1, Math.trunc(s['cols']))) : DEFAULT_COLS
  return {
    id: typeof s['id'] === 'string' && s['id'] ? s['id'] : newId(),
    name,
    cells,
    colWidths,
    rows: Math.max(rows, wantRows),
    cols: Math.max(cols, wantCols)
  }
}

export function normalizeWorkbook(raw: unknown): Workbook {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { sheets?: unknown }).sheets) ? (raw as { sheets: unknown[] }).sheets : []
  const sheets: Sheet[] = []
  const names = new Set<string>()
  const ids = new Set<string>()
  list.forEach((entry, i) => {
    const sheet = normalizeSheet(entry, `Tabelle${i + 1}`)
    let name = sheet.name
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${sheet.name} (${n})`
    names.add(name.toLowerCase())
    const id = ids.has(sheet.id) ? newId() : sheet.id
    ids.add(id)
    sheets.push({ ...sheet, name, id })
  })
  return sheets.length ? { sheets } : newWorkbook()
}

export function parseFile(text: string): Workbook {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Diese Datei ist keine Grid-Tabelle oder sie ist beschädigt.')
  }
  const meta = data as { format?: unknown; version?: unknown }
  if (!data || typeof data !== 'object' || meta.format !== FORMAT) throw new Error('Diese Datei ist keine Grid-Tabelle.')
  if (typeof meta.version === 'number' && meta.version > FORMAT_VERSION) {
    throw new Error('Diese Tabelle wurde mit einer neueren Grid-Version gespeichert. Bitte Grid aktualisieren.')
  }
  return normalizeWorkbook(data)
}
