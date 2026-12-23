/**
 * What a cell can hold after calculation, and the German error names.
 */

export type ErrorCode = '#DIV/0!' | '#WERT!' | '#BEZUG!' | '#NAME?' | '#NV' | '#ZAHL!' | '#ZIRKEL!'

export interface ErrorValue {
  error: ErrorCode
}

/** null means "empty cell". */
export type Value = number | string | boolean | null | ErrorValue

export function err(code: ErrorCode): ErrorValue {
  return { error: code }
}

export function isError(value: unknown): value is ErrorValue {
  return typeof value === 'object' && value !== null && 'error' in value
}

/** Days between 30.12.1899 and 1.1.1970: the same day count as other spreadsheet programs. */
const EPOCH_OFFSET = 25569
const DAY_MS = 86400000

export function dateToSerial(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) / DAY_MS + EPOCH_OFFSET
}

export function serialToDate(serial: number): { year: number; month: number; day: number } {
  const date = new Date(Math.round((Math.floor(serial) - EPOCH_OFFSET) * DAY_MS))
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

export function todaySerial(now = new Date()): number {
  return dateToSerial(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/**
 * Reads a German number as people type it: "1.234,56", "1234,5", "-3", "2e3".
 * A dot followed by exactly three digits is a thousands separator.
 * Returns null when the text is not a plain number.
 */
export function parseGermanNumber(text: string): number | null {
  const s = text.trim().replace(/\s/g, '')
  if (!s) return null
  if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'))
  if (/^[+-]?(\d+(,\d*)?|,\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s.replace(',', '.'))
  // A dot as decimal sign is accepted too ("2.5"), but not "2.500" (that is 2500, see above).
  if (/^[+-]?\d*\.\d+([eE][+-]?\d+)?$/.test(s)) return Number(s)
  return null
}
