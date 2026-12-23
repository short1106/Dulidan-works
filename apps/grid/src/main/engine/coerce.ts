/** Turning values into numbers or text, and comparing them. */
import type { RangeRef } from './functions'
import { parseInput } from './input'
import { err, isError, parseGermanNumber, type ErrorValue, type Value } from './values'

export function isRange(value: unknown): value is RangeRef {
  return typeof value === 'object' && value !== null && 'rect' in value
}

export function toNumber(value: Value): number | ErrorValue {
  if (isError(value)) return value
  if (value === null) return 0
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value.trim() === '') return 0
  const parsed = parseInput(value)
  if (typeof parsed.value === 'number') return parsed.value
  const n = parseGermanNumber(value)
  return n === null ? err('#WERT!') : n
}

export function toText(value: Value): string | ErrorValue {
  if (isError(value)) return value
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'WAHR' : 'FALSCH'
  if (typeof value === 'number') return String(Number(value.toPrecision(15))).replace('.', ',')
  return value
}

/** Compares like spreadsheets do: numbers < text < WAHR/FALSCH; text ignores case. */
export function compare(a: Value, b: Value): number {
  const rank = (v: Value): number => (typeof v === 'number' || v === null ? 0 : typeof v === 'string' ? 1 : 2)
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0
  const ra = rank(a)
  const rb = rank(b)
  if (ra !== rb) return ra - rb
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'de', { sensitivity: 'base' })
  return Number(a) - Number(b)
}

