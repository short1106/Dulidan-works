/**
 * The functions that formulas can use. German names first, the English
 * names (as stored in .xlsx files) are aliases, see FUNCTION_NAMES.
 */
import type { Rect } from './address'
import { compare, isRange, toNumber, toText } from './coerce'
import type { Node } from './parser'
import { dateToSerial, err, isError, serialToDate, todaySerial, type ErrorValue, type Value } from './values'

export interface RangeRef {
  sheetId: string
  rect: Rect
}

export interface Ctx {
  eval(node: Node): Value | RangeRef
  scalar(node: Node): Value
  matrix(range: RangeRef): Value[][]
  cells(range: RangeRef): Value[]
}

type Fn = (args: Node[], ctx: Ctx) => Value

/** Numbers of all arguments. In ranges, text and empty cells are skipped (like SUMME does). */
function numbers(args: Node[], ctx: Ctx): number[] | ErrorValue {
  const out: number[] = []
  for (const arg of args) {
    const value = ctx.eval(arg)
    if (isRange(value)) {
      for (const cell of ctx.cells(value)) {
        if (isError(cell)) return cell
        if (typeof cell === 'number') out.push(cell)
      }
    } else {
      if (value === null) continue
      const n = toNumber(value)
      if (isError(n)) return n
      out.push(n)
    }
  }
  return out
}

function allValues(args: Node[], ctx: Ctx): Value[] {
  const out: Value[] = []
  for (const arg of args) {
    const value = ctx.eval(arg)
    if (isRange(value)) out.push(...ctx.cells(value))
    else out.push(value)
  }
  return out
}

function num(node: Node | undefined, ctx: Ctx, fallback?: number): number | ErrorValue {
  if (!node) return fallback === undefined ? err('#WERT!') : fallback
  return toNumber(ctx.scalar(node))
}

function text(node: Node | undefined, ctx: Ctx): string | ErrorValue {
  if (!node) return err('#WERT!')
  return toText(ctx.scalar(node))
}

function bool(value: Value): boolean | ErrorValue {
  if (isError(value)) return value
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value === null) return false
  const upper = value.toUpperCase()
  if (upper === 'WAHR' || upper === 'TRUE') return true
  if (upper === 'FALSCH' || upper === 'FALSE') return false
  return err('#WERT!')
}

function arity(min: number, max: number, fn: Fn): Fn {
  return (args, ctx) => (args.length < min || args.length > max ? err('#WERT!') : fn(args, ctx))
}

function math(fn: (x: number) => number): Fn {
  return arity(1, 1, (args, ctx) => {
    const x = num(args[0], ctx)
    if (isError(x)) return x
    const r = fn(x)
    return Number.isFinite(r) ? r : err('#ZAHL!')
  })
}

function roundTo(x: number, digits: number, mode: 'round' | 'down' | 'up'): number {
  const factor = Math.pow(10, Math.trunc(digits))
  const scaled = Number((Math.abs(x) * factor).toPrecision(15))
  const r = mode === 'round' ? Math.round(scaled) : mode === 'down' ? Math.floor(scaled) : Math.ceil(scaled)
  return (Math.sign(x) * r) / factor
}

function rounding(mode: 'round' | 'down' | 'up'): Fn {
  return arity(1, 2, (args, ctx) => {
    const x = num(args[0], ctx)
    if (isError(x)) return x
    const d = num(args[1], ctx, 0)
    if (isError(d)) return d
    return roundTo(x, d, mode)
  })
}

/** Criteria like ">5", "<>Meier", "Ma*" or a plain value, as in SUMMEWENN. */
export function matcher(criterion: Value): (value: Value) => boolean {
  if (typeof criterion === 'number' || typeof criterion === 'boolean') return (value) => value === criterion
  if (criterion === null || isError(criterion)) return (value) => value === criterion
  const match = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(criterion)!
  const op = match[1] ?? '='
  const raw = match[2]!
  const asNumber = toNumber(raw)
  const target: Value = raw === '' ? null : isError(asNumber) ? raw : asNumber
  if ((op === '=' || op === '<>') && typeof target === 'string' && /[*?]/.test(target)) {
    const escaped = target.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
    const pattern = new RegExp(`^${escaped}$`, 'i')
    return (value) => {
      const hit = typeof value === 'string' && pattern.test(value)
      return op === '=' ? hit : !hit
    }
  }
  return (value) => {
    if (target === null) return op === '<>' ? value !== null && value !== '' : value === null || value === ''
    if (value === null) return op === '<>'
    if (typeof target === 'number' && typeof value !== 'number') return op === '<>'
    if (typeof target === 'string' && typeof value !== 'string') return op === '<>'
    const c = compare(value, target)
    switch (op) {
      case '<':
        return c < 0
      case '>':
        return c > 0
      case '<=':
        return c <= 0
      case '>=':
        return c >= 0
      case '<>':
        return c !== 0
      default:
        return c === 0
    }
  }
}

function rangeArg(node: Node | undefined, ctx: Ctx): RangeRef | ErrorValue {
  if (!node) return err('#WERT!')
  const value = ctx.eval(node)
  if (isRange(value)) return value
  if (node.k === 'ref') {
    // A single cell works as a 1x1 range.
    const ref = ctx.eval({ k: 'range', sheet: node.sheet, rect: { top: node.row, bottom: node.row, left: node.col, right: node.col } })
    if (isRange(ref)) return ref
  }
  return isError(value) ? value : err('#WERT!')
}

function conditional(kind: 'sum' | 'count' | 'average'): Fn {
  return (args, ctx) => {
    if (args.length < 2 || args.length > 3 || (kind === 'count' && args.length !== 2)) return err('#WERT!')
    const range = rangeArg(args[0], ctx)
    if (isError(range)) return range
    const test = matcher(ctx.scalar(args[1]!))
    const keys = ctx.matrix(range)
    let sums = keys
    if (args[2]) {
      const sumRange = rangeArg(args[2], ctx)
      if (isError(sumRange)) return sumRange
      // The sum range has the size of the first range, starting at its own corner.
      const height = range.rect.bottom - range.rect.top
      const width = range.rect.right - range.rect.left
      sums = ctx.matrix({ sheetId: sumRange.sheetId, rect: { top: sumRange.rect.top, left: sumRange.rect.left, bottom: sumRange.rect.top + height, right: sumRange.rect.left + width } })
    }
    let total = 0
    let count = 0
    for (let r = 0; r < keys.length; r++) {
      const line = keys[r]!
      for (let c = 0; c < line.length; c++) {
        if (!test(line[c]!)) continue
        count++
        const v = sums[r]?.[c] ?? null
        if (isError(v)) return v
        if (typeof v === 'number') total += v
      }
    }
    if (kind === 'count') return count
    if (kind === 'sum') return total
    return count === 0 ? err('#DIV/0!') : total / count
  }
}

function lookup(vertical: boolean): Fn {
  return arity(3, 4, (args, ctx) => {
    const needle = ctx.scalar(args[0]!)
    if (isError(needle)) return needle
    const table = rangeArg(args[1], ctx)
    if (isError(table)) return table
    const index = num(args[2], ctx)
    if (isError(index)) return index
    const approx = args[3] ? bool(ctx.scalar(args[3])) : true
    if (isError(approx)) return approx
    let grid = ctx.matrix(table)
    if (!vertical) grid = grid[0] ? grid[0].map((_, c) => grid.map((row) => row[c] ?? null)) : []
    const width = vertical ? table.rect.right - table.rect.left + 1 : table.rect.bottom - table.rect.top + 1
    if (index < 1 || index > width) return err('#BEZUG!')
    let found = -1
    for (let r = 0; r < grid.length; r++) {
      const key = grid[r]![0] ?? null
      if (!approx) {
        if (key !== null && compare(key, needle) === 0) {
          found = r
          break
        }
      } else {
        if (key === null) continue
        if (compare(key, needle) <= 0) found = r
        else break
      }
    }
    if (found < 0) return err('#NV')
    return grid[found]![Math.trunc(index) - 1] ?? null
  })
}

function dateParts(part: 'year' | 'month' | 'day'): Fn {
  return arity(1, 1, (args, ctx) => {
    const n = num(args[0], ctx)
    if (isError(n)) return n
    return serialToDate(n)[part]
  })
}

export const FUNCTIONS: Record<string, Fn> = {
  SUMME: (args, ctx) => {
    const list = numbers(args, ctx)
    return isError(list) ? list : list.reduce((a, b) => a + b, 0)
  },
  MITTELWERT: (args, ctx) => {
    const list = numbers(args, ctx)
    if (isError(list)) return list
    return list.length === 0 ? err('#DIV/0!') : list.reduce((a, b) => a + b, 0) / list.length
  },
  MIN: (args, ctx) => {
    const list = numbers(args, ctx)
    return isError(list) ? list : list.length ? Math.min(...list) : 0
  },
  MAX: (args, ctx) => {
    const list = numbers(args, ctx)
    return isError(list) ? list : list.length ? Math.max(...list) : 0
  },
  PRODUKT: (args, ctx) => {
    const list = numbers(args, ctx)
    return isError(list) ? list : list.length ? list.reduce((a, b) => a * b, 1) : 0
  },
  ANZAHL: (args, ctx) => {
    let count = 0
    for (const arg of args) {
      const value = ctx.eval(arg)
      if (isRange(value)) count += ctx.cells(value).filter((v) => typeof v === 'number').length
      else if (typeof value === 'number' || (typeof value === 'string' && !isError(toNumber(value)) && value !== '')) count++
    }
    return count
  },
  ANZAHL2: (args, ctx) => allValues(args, ctx).filter((v) => v !== null && v !== '').length,
  ANZAHLLEEREZELLEN: arity(1, 1, (args, ctx) => {
    const range = rangeArg(args[0], ctx)
    if (isError(range)) return range
    const size = (range.rect.bottom - range.rect.top + 1) * (range.rect.right - range.rect.left + 1)
    return size - ctx.cells(range).filter((v) => v !== '').length
  }),
  SUMMEWENN: conditional('sum'),
  ZÄHLENWENN: conditional('count'),
  MITTELWERTWENN: conditional('average'),
  WENN: arity(1, 3, (args, ctx) => {
    const test = bool(ctx.scalar(args[0]!))
    if (isError(test)) return test
    const branch = test ? args[1] : args[2]
    if (!branch) return test ? true : false
    return ctx.scalar(branch)
  }),
  WENNFEHLER: arity(2, 2, (args, ctx) => {
    const value = ctx.scalar(args[0]!)
    return isError(value) ? ctx.scalar(args[1]!) : value
  }),
  UND: (args, ctx) => {
    if (!args.length) return err('#WERT!')
    let result = true
    for (const value of allValues(args, ctx)) {
      if (value === null) continue
      const b = bool(value)
      if (isError(b)) return b
      result &&= b
    }
    return result
  },
  ODER: (args, ctx) => {
    if (!args.length) return err('#WERT!')
    let result = false
    for (const value of allValues(args, ctx)) {
      if (value === null) continue
      const b = bool(value)
      if (isError(b)) return b
      result ||= b
    }
    return result
  },
  NICHT: arity(1, 1, (args, ctx) => {
    const b = bool(ctx.scalar(args[0]!))
    return isError(b) ? b : !b
  }),
  ISTLEER: arity(1, 1, (args, ctx) => ctx.scalar(args[0]!) === null),
  ISTZAHL: arity(1, 1, (args, ctx) => typeof ctx.scalar(args[0]!) === 'number'),
  ISTFEHLER: arity(1, 1, (args, ctx) => isError(ctx.scalar(args[0]!))),
  RUNDEN: rounding('round'),
  ABRUNDEN: rounding('down'),
  AUFRUNDEN: rounding('up'),
  GANZZAHL: math(Math.floor),
  ABS: math(Math.abs),
  WURZEL: math((x) => (x < 0 ? NaN : Math.sqrt(x))),
  POTENZ: arity(2, 2, (args, ctx) => {
    const x = num(args[0], ctx)
    if (isError(x)) return x
    const y = num(args[1], ctx)
    if (isError(y)) return y
    const r = Math.pow(x, y)
    return Number.isFinite(r) ? r : err('#ZAHL!')
  }),
  REST: arity(2, 2, (args, ctx) => {
    const x = num(args[0], ctx)
    if (isError(x)) return x
    const y = num(args[1], ctx)
    if (isError(y)) return y
    if (y === 0) return err('#DIV/0!')
    return x - y * Math.floor(x / y)
  }),
  PI: arity(0, 0, () => Math.PI),
  HEUTE: arity(0, 0, () => todaySerial()),
  DATUM: arity(3, 3, (args, ctx) => {
    const y = num(args[0], ctx)
    if (isError(y)) return y
    const m = num(args[1], ctx)
    if (isError(m)) return m
    const d = num(args[2], ctx)
    if (isError(d)) return d
    // Month 13 is January of the next year, day 0 the last day of the month before.
    return dateToSerial(Math.trunc(y), 1, 1) + (Date.UTC(Math.trunc(y), Math.trunc(m) - 1, Math.trunc(d)) - Date.UTC(Math.trunc(y), 0, 1)) / 86400000
  }),
  JAHR: dateParts('year'),
  MONAT: dateParts('month'),
  TAG: dateParts('day'),
  VERKETTEN: (args, ctx) => {
    let out = ''
    for (const value of allValues(args, ctx)) {
      const t = toText(value)
      if (isError(t)) return t
      out += t
    }
    return out
  },
  LÄNGE: arity(1, 1, (args, ctx) => {
    const t = text(args[0], ctx)
    return isError(t) ? t : t.length
  }),
  GROSS: arity(1, 1, (args, ctx) => {
    const t = text(args[0], ctx)
    return isError(t) ? t : t.toLocaleUpperCase('de')
  }),
  KLEIN: arity(1, 1, (args, ctx) => {
    const t = text(args[0], ctx)
    return isError(t) ? t : t.toLocaleLowerCase('de')
  }),
  GLÄTTEN: arity(1, 1, (args, ctx) => {
    const t = text(args[0], ctx)
    return isError(t) ? t : t.trim().replace(/ +/g, ' ')
  }),
  LINKS: arity(1, 2, (args, ctx) => {
    const t = text(args[0], ctx)
    if (isError(t)) return t
    const n = num(args[1], ctx, 1)
    return isError(n) ? n : n < 0 ? err('#WERT!') : t.slice(0, n)
  }),
  RECHTS: arity(1, 2, (args, ctx) => {
    const t = text(args[0], ctx)
    if (isError(t)) return t
    const n = num(args[1], ctx, 1)
    return isError(n) ? n : n < 0 ? err('#WERT!') : n === 0 ? '' : t.slice(-n)
  }),
  TEIL: arity(3, 3, (args, ctx) => {
    const t = text(args[0], ctx)
    if (isError(t)) return t
    const start = num(args[1], ctx)
    if (isError(start)) return start
    const n = num(args[2], ctx)
    if (isError(n)) return n
    if (start < 1 || n < 0) return err('#WERT!')
    return t.slice(start - 1, start - 1 + n)
  }),
  SVERWEIS: lookup(true),
  WVERWEIS: lookup(false)
}

/** German name -> English name (as in .xlsx files). */
export const FUNCTION_NAMES: Record<string, string> = {
  SUMME: 'SUM',
  MITTELWERT: 'AVERAGE',
  MIN: 'MIN',
  MAX: 'MAX',
  PRODUKT: 'PRODUCT',
  ANZAHL: 'COUNT',
  ANZAHL2: 'COUNTA',
  ANZAHLLEEREZELLEN: 'COUNTBLANK',
  SUMMEWENN: 'SUMIF',
  ZÄHLENWENN: 'COUNTIF',
  MITTELWERTWENN: 'AVERAGEIF',
  WENN: 'IF',
  WENNFEHLER: 'IFERROR',
  UND: 'AND',
  ODER: 'OR',
  NICHT: 'NOT',
  ISTLEER: 'ISBLANK',
  ISTZAHL: 'ISNUMBER',
  ISTFEHLER: 'ISERROR',
  RUNDEN: 'ROUND',
  ABRUNDEN: 'ROUNDDOWN',
  AUFRUNDEN: 'ROUNDUP',
  GANZZAHL: 'INT',
  ABS: 'ABS',
  WURZEL: 'SQRT',
  POTENZ: 'POWER',
  REST: 'MOD',
  PI: 'PI',
  HEUTE: 'TODAY',
  DATUM: 'DATE',
  JAHR: 'YEAR',
  MONAT: 'MONTH',
  TAG: 'DAY',
  VERKETTEN: 'CONCATENATE',
  LÄNGE: 'LEN',
  GROSS: 'UPPER',
  KLEIN: 'LOWER',
  GLÄTTEN: 'TRIM',
  LINKS: 'LEFT',
  RECHTS: 'RIGHT',
  TEIL: 'MID',
  SVERWEIS: 'VLOOKUP',
  WVERWEIS: 'HLOOKUP'
}

export const ENGLISH_TO_GERMAN: Record<string, string> = Object.fromEntries(Object.entries(FUNCTION_NAMES).map(([de, en]) => [en, de]))

// English names work in formulas too, for people who know them.
for (const [en, de] of Object.entries(ENGLISH_TO_GERMAN)) {
  if (!FUNCTIONS[en]) FUNCTIONS[en] = FUNCTIONS[de]!
}
FUNCTIONS['CONCAT'] = FUNCTIONS['VERKETTEN']!
FUNCTIONS['_XLFN.CONCAT'] = FUNCTIONS['VERKETTEN']!
