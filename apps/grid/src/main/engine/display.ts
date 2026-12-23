/**
 * Shows a calculated value the German way: "1.234,50 €", "12,5 %", "24.12.2026".
 */
import type { NumberFormat } from './input'
import { isError, serialToDate, type Value } from './values'

export interface DisplayOptions {
  format?: NumberFormat
  /** Decimal places for 'zahl', 'euro' and 'prozent'. */
  decimals?: number
}

const cache = new Map<string, Intl.NumberFormat>()

function numberFormat(min: number, max: number, grouping: boolean): Intl.NumberFormat {
  const key = `${min}/${max}/${grouping}`
  let format = cache.get(key)
  if (!format) {
    format = new Intl.NumberFormat('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: grouping })
    cache.set(key, format)
  }
  return format
}

export function formatDate(serial: number): string {
  const { year, month, day } = serialToDate(serial)
  return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${year}`
}

/** A plain number without a chosen format: up to 10 significant digits, no thousands dots. */
export function formatGeneral(n: number): string {
  if (!Number.isFinite(n)) return '#ZAHL!'
  if (n !== 0 && (Math.abs(n) >= 1e15 || Math.abs(n) < 1e-9)) return n.toExponential(5).replace('.', ',')
  const rounded = Number(n.toPrecision(12))
  return numberFormat(0, 10, false).format(rounded)
}

export function formatValue(value: Value, options: DisplayOptions = {}): string {
  if (value === null) return ''
  if (isError(value)) return value.error
  if (typeof value === 'boolean') return value ? 'WAHR' : 'FALSCH'
  if (typeof value === 'string') return value
  const decimals = options.decimals
  switch (options.format) {
    case 'zahl':
      return numberFormat(decimals ?? 2, decimals ?? 2, true).format(value)
    case 'euro':
      return `${numberFormat(decimals ?? 2, decimals ?? 2, true).format(value)} €`
    case 'prozent':
      return `${numberFormat(decimals ?? 0, decimals ?? 0, true).format(value * 100)} %`
    case 'datum':
      return value >= 1 && value < 2958466 ? formatDate(value) : formatGeneral(value)
    default:
      return decimals !== undefined ? numberFormat(decimals, decimals, false).format(value) : formatGeneral(value)
  }
}

/** Numbers are right-aligned, text left, like in every spreadsheet. */
export function defaultAlign(value: Value): 'left' | 'right' | 'center' {
  if (typeof value === 'number') return 'right'
  if (typeof value === 'boolean' || isError(value)) return 'center'
  return 'left'
}
