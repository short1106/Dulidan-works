/**
 * Calculates the cells of a workbook. Each cell is calculated once and
 * remembered; a cell that (directly or indirectly) uses itself gets #ZIRKEL!.
 */
import type { Rect } from './address'
import { FUNCTIONS, type Ctx, type RangeRef } from './functions'
import { isFormula, parseInput } from './input'
import { FormulaError } from './lexer'
import { parseFormula, type Node } from './parser'
import { compare, isRange, toNumber, toText } from './coerce'
import { err, isError, type ErrorValue, type Value } from './values'

export { compare, isRange, toNumber, toText }

/** What the calculator needs to know about the workbook. */
export interface CellSource {
  /** Sheet id for a sheet name (case-insensitive), or null if there is none. */
  sheetId(name: string): string | null
  input(sheetId: string, col: number, row: number): string | undefined
  /** Number of used rows and columns, to keep big ranges like A1:A100000 fast. */
  usedSize(sheetId: string): { rows: number; cols: number }
}

export type Result = Value | RangeRef

const parseCache = new Map<string, Node | ErrorValue>()

export function parseCached(input: string): Node | ErrorValue {
  let node = parseCache.get(input)
  if (!node) {
    try {
      node = parseFormula(input.slice(1))
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error
      node = err('#NAME?')
    }
    if (parseCache.size > 20000) parseCache.clear()
    parseCache.set(input, node)
  }
  return node
}

export class Calculator {
  private readonly values = new Map<string, Value>()
  private readonly busy = new Set<string>()

  constructor(private readonly source: CellSource) {}

  value(sheetId: string, col: number, row: number): Value {
    const key = `${sheetId}!${col},${row}`
    const known = this.values.get(key)
    if (known !== undefined) return known
    const input = this.source.input(sheetId, col, row)
    let result: Value
    if (input === undefined || input === '') result = null
    else if (!isFormula(input)) result = parseInput(input).value
    else {
      if (this.busy.has(key)) return err('#ZIRKEL!')
      this.busy.add(key)
      try {
        const node = parseCached(input)
        result = isError(node) ? node : this.scalar(this.evaluate(node, sheetId))
      } catch (error) {
        // Very long chains of formulas can exceed the call stack.
        if (error instanceof RangeError) result = err('#ZIRKEL!')
        else throw error
      } finally {
        this.busy.delete(key)
      }
      if (typeof result === 'number' && !Number.isFinite(result)) result = err('#ZAHL!')
    }
    this.values.set(key, result)
    return result
  }

  /** A range used where one value is expected: only a single cell is fine. */
  private scalar(result: Result): Value {
    if (!isRange(result)) return result
    const { rect } = result
    if (rect.top === rect.bottom && rect.left === rect.right) return this.value(result.sheetId, rect.left, rect.top)
    return err('#WERT!')
  }

  evaluate(node: Node, sheetId: string): Result {
    const ctx: Ctx = {
      eval: (n) => this.evaluate(n, sheetId),
      scalar: (n) => this.scalar(this.evaluate(n, sheetId)),
      matrix: (range) => this.matrix(range),
      cells: (range) => this.cells(range)
    }
    switch (node.k) {
      case 'num':
        return node.v
      case 'str':
        return node.v
      case 'bool':
        return node.v
      case 'err':
        return { error: normalizeError(node.v) }
      case 'name':
        return err('#NAME?')
      case 'ref': {
        const target = node.sheet === null ? sheetId : this.source.sheetId(node.sheet)
        if (target === null) return err('#BEZUG!')
        return this.value(target, node.col, node.row)
      }
      case 'range': {
        const target = node.sheet === null ? sheetId : this.source.sheetId(node.sheet)
        if (target === null) return err('#BEZUG!')
        return { sheetId: target, rect: node.rect }
      }
      case 'neg': {
        const a = toNumber(ctx.scalar(node.a))
        return isError(a) ? a : -a
      }
      case 'pct': {
        const a = toNumber(ctx.scalar(node.a))
        return isError(a) ? a : a / 100
      }
      case 'bin':
        return binary(node.op, ctx.scalar(node.a), ctx.scalar(node.b))
      case 'call': {
        const fn = FUNCTIONS[node.name]
        if (!fn) return err('#NAME?')
        return fn(node.args, ctx)
      }
    }
  }

  /** All values of a range, row by row. Cells outside the used area are empty. */
  private matrix(range: RangeRef): Value[][] {
    const used = this.source.usedSize(range.sheetId)
    const bottom = Math.min(range.rect.bottom, used.rows - 1)
    const right = Math.min(range.rect.right, used.cols - 1)
    const rows: Value[][] = []
    for (let row = range.rect.top; row <= range.rect.bottom; row++) {
      const line: Value[] = []
      for (let col = range.rect.left; col <= range.rect.right; col++) {
        line.push(row <= bottom && col <= right ? this.value(range.sheetId, col, row) : null)
      }
      rows.push(line)
      // Beyond the used area every row is empty; stop early for huge ranges.
      if (row > bottom && rows.length > 0 && range.rect.bottom - range.rect.top > 5000) break
    }
    return rows
  }

  /** The non-empty values of a range (for SUMME, ANZAHL ...). */
  private cells(range: RangeRef): Value[] {
    const used = this.source.usedSize(range.sheetId)
    const bottom = Math.min(range.rect.bottom, used.rows - 1)
    const right = Math.min(range.rect.right, used.cols - 1)
    const out: Value[] = []
    for (let row = range.rect.top; row <= bottom; row++) {
      for (let col = range.rect.left; col <= right; col++) {
        const value = this.value(range.sheetId, col, row)
        if (value !== null) out.push(value)
      }
    }
    return out
  }
}

const ENGLISH_ERRORS: Record<string, ErrorValue['error']> = {
  '#VALUE!': '#WERT!',
  '#REF!': '#BEZUG!',
  '#N/A': '#NV',
  '#NUM!': '#ZAHL!',
  '#NULL!': '#WERT!'
}

function normalizeError(code: string): ErrorValue['error'] {
  return ENGLISH_ERRORS[code] ?? (code as ErrorValue['error'])
}

function binary(op: string, a: Value, b: Value): Value {
  if (isError(a)) return a
  if (isError(b)) return b
  if (op === '&') {
    return `${toText(a) as string}${toText(b) as string}`
  }
  if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
    const c = compare(a, b)
    switch (op) {
      case '=':
        return c === 0
      case '<>':
        return c !== 0
      case '<':
        return c < 0
      case '>':
        return c > 0
      case '<=':
        return c <= 0
      default:
        return c >= 0
    }
  }
  const x = toNumber(a)
  if (isError(x)) return x
  const y = toNumber(b)
  if (isError(y)) return y
  switch (op) {
    case '+':
      return x + y
    case '-':
      return x - y
    case '*':
      return x * y
    case '/':
      return y === 0 ? err('#DIV/0!') : x / y
    case '^': {
      const r = Math.pow(x, y)
      return Number.isFinite(r) ? r : err('#ZAHL!')
    }
  }
  return err('#WERT!')
}

export type { Rect }
