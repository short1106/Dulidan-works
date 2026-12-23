/**
 * CSV files (plain text tables). Written the way German spreadsheet programs
 * expect them: semicolons between cells, comma as decimal sign, UTF-8 with BOM.
 */
import { cellKey } from './engine/address'
import type { Calculator } from './engine/calc'
import { formatValue } from './engine/display'
import { isError } from './engine/values'
import { newSheet, usedSize, type Cell, type Sheet } from './workbook'

/** Guesses the separator from the first lines: ";" "," or tab. */
export function detectSeparator(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n')
  const count = (char: string): number => sample.split(char).length - 1
  const options = [';', '\t', ',']
  return options.reduce((best, char) => (count(char) > count(best) ? char : best), ';')
}

export function parseCsv(text: string, separator = detectSeparator(text)): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  for (; i < text.length; i++) {
    const char = text[i]!
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += char
      continue
    }
    if (char === '"' && field === '') quoted = true
    else if (char === separator) {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += char
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/** A sheet from CSV text. Cells are read like typed input (numbers, dates). Formulas stay text. */
export function sheetFromCsv(text: string, name: string): Sheet {
  const sheet = newSheet(name)
  const cells: Record<string, Cell> = {}
  const rows = parseCsv(text)
  rows.forEach((line, r) =>
    line.forEach((value, c) => {
      if (value === '') return
      // Never run formulas from foreign files: they stay plain text.
      cells[cellKey(c, r)] = { input: value.startsWith('=') ? `'${value}` : value }
    })
  )
  const width = rows.reduce((max, line) => Math.max(max, line.length), 0)
  return { ...sheet, cells, rows: Math.max(sheet.rows, rows.length), cols: Math.max(sheet.cols, width) }
}

function quote(field: string, separator: string): string {
  return /["\r\n]/.test(field) || field.includes(separator) ? `"${field.replace(/"/g, '""')}"` : field
}

/**
 * CSV text of a sheet with the calculated values. Text that starts with
 * = + - @ gets an apostrophe, so other programs do not run it as a formula.
 */
export function sheetToCsv(sheet: Sheet, calc: Calculator, separator = ';'): string {
  const used = usedSize(sheet)
  const lines: string[] = []
  for (let row = 0; row < used.rows; row++) {
    const fields: string[] = []
    for (let col = 0; col < used.cols; col++) {
      const cell = sheet.cells[cellKey(col, row)]
      const value = calc.value(sheet.id, col, row)
      let text: string
      if (typeof value === 'number') {
        const format = cell?.style?.format
        text = format === 'datum' || format === 'euro' || format === 'prozent' || format === 'zahl' ? formatValue(value, { format, decimals: cell?.style?.decimals }) : formatValue(value)
      } else if (isError(value)) text = value.error
      else text = formatValue(value)
      if (typeof value === 'string' && /^[=+\-@]/.test(text)) text = `'${text}`
      fields.push(quote(text, separator))
    }
    lines.push(fields.join(separator))
  }
  return `\ufeff${lines.join('\r\n')}\r\n`
}
