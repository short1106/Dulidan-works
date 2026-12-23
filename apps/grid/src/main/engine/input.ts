/**
 * Turns what the user typed into a cell into a value, and suggests a
 * display format: "12,50 €" is a number with euro format, "5 %" is 0.05,
 * "24.12.2026" is a date.
 */
import { dateToSerial, parseGermanNumber, type Value } from './values'

export type NumberFormat = 'standard' | 'zahl' | 'euro' | 'prozent' | 'datum' | 'text'

export interface ParsedInput {
  value: Value
  /** A format the input suggests, e.g. 'euro' for "12 €". */
  format?: NumberFormat
}

export function isFormula(input: string): boolean {
  return input.startsWith('=') && input.length > 1
}

export function parseInput(input: string): ParsedInput {
  if (input === '') return { value: null }
  // A leading apostrophe keeps the text as it is ("'0049" stays text).
  if (input.startsWith("'")) return { value: input.slice(1) }
  const text = input.trim()
  const upper = text.toUpperCase()
  if (upper === 'WAHR') return { value: true }
  if (upper === 'FALSCH') return { value: false }

  const plain = parseGermanNumber(text)
  if (plain !== null) return { value: plain }

  const euro = /^(-?)\s*€?\s*([-+]?[\d.,]+)\s*(€|EUR)?$/i.exec(text)
  if (euro && (text.includes('€') || /EUR$/i.test(text))) {
    const n = parseGermanNumber(euro[2]!)
    if (n !== null) return { value: euro[1] ? -n : n, format: 'euro' }
  }

  const percent = /^([-+]?[\d.,]+)\s*%$/.exec(text)
  if (percent) {
    const n = parseGermanNumber(percent[1]!)
    if (n !== null) return { value: n / 100, format: 'prozent' }
  }

  const date = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(text)
  if (date) {
    const day = Number(date[1])
    const month = Number(date[2])
    let year = date[3] ? Number(date[3]) : new Date().getFullYear()
    if (date[3] && date[3].length === 2) year += year < 50 ? 2000 : 1900
    if (validDate(year, month, day)) return { value: dateToSerial(year, month, day), format: 'datum' }
  }

  return { value: input }
}

function validDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return day <= days
}
