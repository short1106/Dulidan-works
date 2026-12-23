/**
 * Everything the toolbar and the keyboard can do with the table. Each
 * action is one step for "Rückgängig".
 */
import { notify } from '@dulidan/design-system'
import { cellKey, colName, rectName, type CellPos, type Rect } from '../../../main/engine/address'
import { formatGeneral, formatValue } from '../../../main/engine/display'
import { isFormula, parseInput } from '../../../main/engine/input'
import { parseCsv } from '../../../main/csv'
import {
  colWidth,
  copyRect,
  fill,
  growSheet,
  insertDelete,
  pasteClip,
  setCells,
  setColWidth,
  sortRows,
  type Cell,
  type CellStyle,
  type CellUpdate,
  type Clip,
  type Sheet
} from '../../../main/workbook'
import { de as t } from '../i18n/de'
import { bookStore, calcOf, edit } from '../state/book'
import { select, selectedRect, selectionStore, setEditing } from '../state/selection'

export function currentSheet(): Sheet {
  const { workbook, sheetId } = bookStore.get()
  return workbook.sheets.find((s) => s.id === sheetId) ?? workbook.sheets[0]!
}

function cellsIn(rect: Rect, make: (col: number, row: number) => CellUpdate | null): CellUpdate[] {
  const out: CellUpdate[] = []
  for (let row = rect.top; row <= rect.bottom; row++) {
    for (let col = rect.left; col <= rect.right; col++) {
      const update = make(col, row)
      if (update) out.push(update)
    }
  }
  return out
}

/** The text shown when a cell is changed: dates and percent as people read them. */
export function editText(cell: Cell | undefined): string {
  if (!cell) return ''
  const { input, style } = cell
  if (isFormula(input) || !style?.format) return input
  const value = parseInput(input).value
  if (typeof value !== 'number') return input
  if (style.format === 'datum') return formatValue(value, { format: 'datum' })
  if (style.format === 'prozent') return `${formatGeneral(value * 100)} %`
  return input
}

/** Writes typed text into a cell. "12 €" also sets the euro format, and so on. */
export function commitInput(pos: CellPos, text: string): void {
  edit((workbook, sheetId) => {
    const sheet = workbook.sheets.find((s) => s.id === sheetId)!
    const old = sheet.cells[cellKey(pos.col, pos.row)]
    if ((old?.input ?? '') === text) return workbook
    let input = text
    let style: Partial<CellStyle> | undefined
    if (old?.style?.format === 'text' && input !== '' && !input.startsWith("'") && !isFormula(input)) input = `'${input}`
    else if (!isFormula(input)) {
      const suggested = parseInput(input).format
      if (suggested && (!old?.style?.format || old.style.format === 'standard')) style = { format: suggested }
    }
    return setCells(workbook, sheetId, [{ col: pos.col, row: pos.row, input, style }])
  })
}

/** Ends typing: saves the text and moves on (down for Enter, right for Tab). */
export function finishEditing(move: { dRow: number; dCol: number } | null): void {
  const { editing } = selectionStore.get()
  if (!editing) return
  commitInput(editing.cell, editing.text)
  setEditing(null)
  const target = move ? { col: Math.max(0, editing.cell.col + move.dCol), row: Math.max(0, editing.cell.row + move.dRow) } : editing.cell
  moveTo(target)
}

export function cancelEditing(): void {
  const { editing } = selectionStore.get()
  if (!editing) return
  setEditing(null)
  select(editing.cell)
}

/** Selects a cell; the sheet grows when going past its end. */
export function moveTo(pos: CellPos, extend = false): void {
  const sheet = currentSheet()
  const clamped = { col: Math.min(Math.max(0, pos.col), 701), row: Math.min(Math.max(0, pos.row), 99999) }
  if (clamped.row >= sheet.rows || clamped.col >= sheet.cols) growQuietly(clamped.row + 20, clamped.col + 1)
  select(clamped, extend)
}

/** More rows or columns. Not an undo step and not a change of the data. */
export function growQuietly(rows: number, cols: number): void {
  bookStore.set((state) => ({ ...state, workbook: growSheet(state.workbook, state.sheetId, rows, cols) }))
}

export function clearSelection(): void {
  const rect = selectedRect()
  edit((workbook, sheetId) => {
    const sheet = workbook.sheets.find((s) => s.id === sheetId)!
    const updates = cellsIn(rect, (col, row) => (sheet.cells[cellKey(col, row)] ? { col, row, input: '' } : null))
    return updates.length ? setCells(workbook, sheetId, updates) : workbook
  })
}

export function setStyle(style: Partial<CellStyle> | null): void {
  const rect = selectedRect()
  edit((workbook, sheetId) => setCells(workbook, sheetId, cellsIn(rect, (col, row) => ({ col, row, style }))))
}

/** Toggles bold or italic: on for all if the active cell does not have it yet. */
export function toggleStyle(name: 'bold' | 'italic'): void {
  const { active } = selectionStore.get()
  const on = !currentSheet().cells[cellKey(active.col, active.row)]?.style?.[name]
  setStyle({ [name]: on ? true : undefined })
}

export function changeDecimals(delta: number): void {
  const { active } = selectionStore.get()
  const sheet = currentSheet()
  const cell = sheet.cells[cellKey(active.col, active.row)]
  const format = cell?.style?.format
  const base = cell?.style?.decimals ?? (format === 'prozent' ? 0 : format === 'euro' || format === 'zahl' ? 2 : guessDecimals(active))
  setStyle({ decimals: Math.min(10, Math.max(0, base + delta)) })
}

function guessDecimals(pos: CellPos): number {
  const { workbook, sheetId } = bookStore.get()
  const value = calcOf(workbook).value(sheetId, pos.col, pos.row)
  if (typeof value !== 'number') return 0
  const text = formatGeneral(value)
  return text.includes(',') ? text.split(',')[1]!.length : 0
}

// ---- Rows and columns ----

export function insertRows(): void {
  const rect = selectedRect()
  edit((workbook, sheetId) => insertDelete(workbook, sheetId, 'row', rect.top, rect.bottom - rect.top + 1))
}

export function deleteRows(): void {
  const rect = selectedRect()
  edit((workbook, sheetId) => insertDelete(workbook, sheetId, 'row', rect.top, -(rect.bottom - rect.top + 1)))
  select({ col: rect.left, row: rect.top })
}

export function insertCols(): void {
  const rect = selectedRect()
  edit((workbook, sheetId) => insertDelete(workbook, sheetId, 'col', rect.left, rect.right - rect.left + 1))
}

export function deleteCols(): void {
  const rect = selectedRect()
  edit((workbook, sheetId) => insertDelete(workbook, sheetId, 'col', rect.left, -(rect.right - rect.left + 1)))
  select({ col: rect.left, row: rect.top })
}

export function resizeColumn(col: number, width: number): void {
  edit((workbook, sheetId) => setColWidth(workbook, sheetId, col, width))
}

export function changeWidth(delta: number): void {
  const rect = selectedRect()
  const sheet = currentSheet()
  edit((workbook, sheetId) => {
    let next = workbook
    for (let col = rect.left; col <= rect.right; col++) next = setColWidth(next, sheetId, col, colWidth(sheet, col) + delta)
    return next
  })
}

export function sort(ascending: boolean): void {
  const rect = selectedRect()
  if (rect.top === rect.bottom) {
    notify(t.edit.sortNeedsRange, 'info')
    return
  }
  edit((workbook, sheetId) => sortRows(workbook, sheetId, rect, rect.left, ascending))
}

export function fillDown(): void {
  const rect = selectedRect()
  if (rect.top === rect.bottom) {
    // One cell: take the cell above, like other spreadsheets do.
    if (rect.top === 0) return
    edit((workbook, sheetId) => fill(workbook, sheetId, { ...rect, top: rect.top - 1 }, 'down'))
    return
  }
  edit((workbook, sheetId) => fill(workbook, sheetId, rect, 'down'))
}

// ---- Summe ----

function isNumberAt(col: number, row: number): boolean {
  const { workbook, sheetId } = bookStore.get()
  return typeof calcOf(workbook).value(sheetId, col, row) === 'number'
}

/**
 * The "Summe" button. With a marked block of numbers, the sum goes below it.
 * With one cell, the numbers directly above (or to the left) are added up.
 */
export function autoSum(): void {
  const rect = selectedRect()
  if (rect.top !== rect.bottom || rect.left !== rect.right) {
    const target = { col: rect.left, row: rect.bottom + 1 }
    const sheet = currentSheet()
    const updates: CellUpdate[] = []
    for (let col = rect.left; col <= rect.right; col++) {
      const above = sheet.cells[cellKey(col, rect.bottom)]?.style
      const style = above?.format ? { format: above.format, decimals: above.decimals } : undefined
      updates.push({ col, row: rect.bottom + 1, input: `=SUMME(${rectName({ top: rect.top, bottom: rect.bottom, left: col, right: col })})`, style })
    }
    edit((workbook, sheetId) => setCells(workbook, sheetId, updates))
    moveTo(target)
    return
  }
  const col = rect.left
  const row = rect.top
  let top = row
  while (top > 0 && isNumberAt(col, top - 1)) top--
  let input: string | null = null
  if (top < row) input = `=SUMME(${colName(col)}${top + 1}:${colName(col)}${row})`
  else {
    let left = col
    while (left > 0 && isNumberAt(left - 1, row)) left--
    if (left < col) input = `=SUMME(${colName(left)}${row + 1}:${colName(col - 1)}${row + 1})`
  }
  if (input) {
    // The sum gets the number format of the cell above (or left), e.g. euro.
    const sheet = currentSheet()
    const source = sheet.cells[cellKey(col, Math.max(0, row - 1))]?.style ?? sheet.cells[cellKey(Math.max(0, col - 1), row)]?.style
    const style = source?.format ? { format: source.format, decimals: source.decimals } : undefined
    edit((workbook, sheetId) => setCells(workbook, sheetId, [{ col, row, input: input!, style }]))
    return
  }
  // Nothing to add up yet: start the formula and let the user pick the cells.
  setEditing({ text: '=SUMME(', where: 'cell', cell: { col, row } })
}

// ---- Copy and paste ----

let internal: { clip: Clip; text: string } | null = null

function rectText(sheet: Sheet, rect: Rect): string {
  const { workbook } = bookStore.get()
  const calc = calcOf(workbook)
  const lines: string[] = []
  for (let row = rect.top; row <= rect.bottom; row++) {
    const fields: string[] = []
    for (let col = rect.left; col <= rect.right; col++) {
      const cell = sheet.cells[cellKey(col, row)]
      const text = formatValue(calc.value(sheet.id, col, row), { format: cell?.style?.format, decimals: cell?.style?.decimals })
      fields.push(/[\t\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
    }
    lines.push(fields.join('\t'))
  }
  return lines.join('\r\n')
}

export function copySelection(data: DataTransfer): void {
  const sheet = currentSheet()
  const rect = selectedRect()
  const text = rectText(sheet, rect)
  internal = { clip: copyRect(sheet, rect), text }
  data.setData('text/plain', text)
}

export function cutSelection(data: DataTransfer): void {
  copySelection(data)
  clearSelection()
}

export function pasteText(text: string): void {
  const { active } = selectionStore.get()
  if (internal && normalize(internal.text) === normalize(text)) {
    const clip = internal.clip
    edit((workbook, sheetId) => pasteClip(workbook, sheetId, clip, active.col, active.row))
    selectPasted(active, clip.cells.length, clip.cells[0]?.length ?? 1)
    return
  }
  // Text from other programs: tab separated rows, read like typed input.
  const rows = parseCsv(text.replace(/\r?\n$/, ''), '\t')
  const updates: CellUpdate[] = []
  rows.forEach((line, r) =>
    line.forEach((value, c) => {
      const parsed = parseInput(value)
      updates.push({ col: active.col + c, row: active.row + r, input: value, style: parsed.format ? { format: parsed.format } : undefined })
    })
  )
  if (!updates.length) return
  edit((workbook, sheetId) => setCells(workbook, sheetId, updates))
  selectPasted(active, rows.length, Math.max(...rows.map((line) => line.length)))
}

function selectPasted(start: CellPos, rows: number, cols: number): void {
  selectionStore.set((state) => ({ ...state, active: start, anchor: { col: start.col + cols - 1, row: start.row + rows - 1 } }))
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '')
}
