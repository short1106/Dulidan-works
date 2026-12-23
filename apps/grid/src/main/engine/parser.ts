/**
 * Builds a tree from the tokens. Order of operations like in other
 * spreadsheets: ranges (A1:B2), minus sign, %, ^, * and /, + and -, &,
 * then comparisons (= <> < > <= >=).
 */
import type { Rect } from './address'
import { FormulaError, tokenize, type Dialect, type Token } from './lexer'

export type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'err'; v: string }
  | { k: 'name'; v: string }
  | { k: 'ref'; sheet: string | null; col: number; row: number }
  | { k: 'range'; sheet: string | null; rect: Rect }
  | { k: 'neg'; a: Node }
  | { k: 'pct'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; name: string; args: Node[] }

const COMPARE = ['=', '<>', '<', '>', '<=', '>=']

export function parseFormula(source: string, dialect: Dialect = 'de'): Node {
  const tokens = tokenize(source, dialect).filter((token) => token.t !== 'ws')
  let pos = 0
  const peek = (): Token | undefined => tokens[pos]
  const next = (): Token => {
    const token = tokens[pos++]
    if (!token) throw new FormulaError('Formel ist unvollständig')
    return token
  }
  const isOp = (values: string[]): boolean => {
    const token = peek()
    return token?.t === 'op' && values.includes(token.value)
  }

  function comparison(): Node {
    let left = concat()
    while (isOp(COMPARE)) {
      const op = (next() as { value: string }).value
      left = { k: 'bin', op, a: left, b: concat() }
    }
    return left
  }
  function concat(): Node {
    let left = additive()
    while (isOp(['&'])) {
      next()
      left = { k: 'bin', op: '&', a: left, b: additive() }
    }
    return left
  }
  function additive(): Node {
    let left = multiplicative()
    while (isOp(['+', '-'])) {
      const op = (next() as { value: string }).value
      left = { k: 'bin', op, a: left, b: multiplicative() }
    }
    return left
  }
  function multiplicative(): Node {
    let left = power()
    while (isOp(['*', '/'])) {
      const op = (next() as { value: string }).value
      left = { k: 'bin', op, a: left, b: power() }
    }
    return left
  }
  function power(): Node {
    let left = percent()
    while (isOp(['^'])) {
      next()
      left = { k: 'bin', op: '^', a: left, b: percent() }
    }
    return left
  }
  function percent(): Node {
    let node = unary()
    while (isOp(['%'])) {
      next()
      node = { k: 'pct', a: node }
    }
    return node
  }
  function unary(): Node {
    if (isOp(['-'])) {
      next()
      return { k: 'neg', a: unary() }
    }
    if (isOp(['+'])) {
      next()
      return unary()
    }
    return primary()
  }
  function primary(): Node {
    const token = next()
    switch (token.t) {
      case 'num':
        return { k: 'num', v: token.value }
      case 'str':
        return { k: 'str', v: token.value }
      case 'err':
        return { k: 'err', v: token.value }
      case 'ref': {
        if (peek()?.t === 'colon') {
          next()
          const end = next()
          if (end.t !== 'ref') throw new FormulaError('Bereich ist unvollständig')
          const a = token.ref
          const b = end.ref
          return {
            k: 'range',
            sheet: token.sheet,
            rect: { top: Math.min(a.row, b.row), bottom: Math.max(a.row, b.row), left: Math.min(a.col, b.col), right: Math.max(a.col, b.col) }
          }
        }
        return { k: 'ref', sheet: token.sheet, col: token.ref.col, row: token.ref.row }
      }
      case 'name': {
        if (peek()?.t === 'open') {
          next()
          const args: Node[] = []
          if (peek()?.t !== 'close') {
            for (;;) {
              // An empty argument, as in WENN(A1;;1), counts as empty.
              if (peek()?.t === 'sep' || peek()?.t === 'close') args.push({ k: 'str', v: '' })
              else args.push(comparison())
              if (peek()?.t === 'sep') {
                next()
                continue
              }
              break
            }
          }
          if (next().t !== 'close') throw new FormulaError('Klammer fehlt')
          return { k: 'call', name: token.value, args }
        }
        if (token.value === 'WAHR' || token.value === 'TRUE') return { k: 'bool', v: true }
        if (token.value === 'FALSCH' || token.value === 'FALSE') return { k: 'bool', v: false }
        return { k: 'name', v: token.value }
      }
      case 'open': {
        const inner = comparison()
        if (next().t !== 'close') throw new FormulaError('Klammer fehlt')
        return inner
      }
      default:
        throw new FormulaError(`Unerwartet: ${token.text}`)
    }
  }

  const tree = comparison()
  if (pos < tokens.length) throw new FormulaError(`Unerwartet: ${tokens[pos]!.text}`)
  return tree
}
