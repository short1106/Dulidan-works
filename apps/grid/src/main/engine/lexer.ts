/**
 * Splits a formula into pieces (tokens). Two spellings are understood:
 *  - 'de': as people type in German spreadsheets: =RUNDEN(1,5; 0)
 *  - 'en': as formulas are stored inside .xlsx files: =ROUND(1.5,0)
 * Every token keeps its original text, so a formula can be rewritten
 * (moved, translated) without changing anything else in it.
 */
import { colIndex, MAX_COLS, MAX_ROWS } from './address'

export type Dialect = 'de' | 'en'

export interface RefPart {
  col: number
  row: number
  absCol: boolean
  absRow: boolean
}

export type Token =
  | { t: 'num'; text: string; value: number }
  | { t: 'str'; text: string; value: string }
  | { t: 'ref'; text: string; sheet: string | null; ref: RefPart }
  | { t: 'name'; text: string; value: string }
  | { t: 'err'; text: string; value: string }
  | { t: 'op'; text: string; value: string }
  | { t: 'open'; text: string }
  | { t: 'close'; text: string }
  | { t: 'sep'; text: string }
  | { t: 'colon'; text: string }
  | { t: 'ws'; text: string }

export class FormulaError extends Error {}

const ERRORS = ['#DIV/0!', '#WERT!', '#BEZUG!', '#NAME?', '#NV', '#ZAHL!', '#ZIRKEL!', '#VALUE!', '#REF!', '#N/A', '#NUM!', '#NULL!']
const IDENT = /^[\p{L}_$][\p{L}\p{N}_.$]*/u
const REF = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,6})$/

export function parseRefText(text: string): RefPart | null {
  const match = REF.exec(text)
  if (!match) return null
  const col = colIndex(match[2]!)
  const row = Number(match[4]) - 1
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null
  return { col, row, absCol: match[1] === '$', absRow: match[3] === '$' }
}

/** `source` is the formula without the leading "=". */
export function tokenize(source: string, dialect: Dialect = 'de'): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const rest = source.slice(i)
    const char = source[i]!

    const space = /^\s+/.exec(rest)
    if (space) {
      tokens.push({ t: 'ws', text: space[0] })
      i += space[0].length
      continue
    }

    if (/[0-9]/.test(char) || ((char === '.' || (char === ',' && dialect === 'de')) && /[0-9]/.test(source[i + 1] ?? ''))) {
      const pattern = dialect === 'de' ? /^(\d*)([.,]\d+)?([eE][+-]?\d+)?/ : /^(\d*)(\.\d+)?([eE][+-]?\d+)?/
      const match = pattern.exec(rest)!
      // "A1" style cell names never start with a digit, so a number is a number.
      const text = match[0]
      tokens.push({ t: 'num', text, value: Number(text.replace(',', '.')) })
      i += text.length
      continue
    }

    if (char === '"') {
      let j = i + 1
      let value = ''
      for (;;) {
        if (j >= source.length) throw new FormulaError('Anführungszeichen fehlt')
        if (source[j] === '"') {
          if (source[j + 1] === '"') {
            value += '"'
            j += 2
            continue
          }
          break
        }
        value += source[j]
        j++
      }
      tokens.push({ t: 'str', text: source.slice(i, j + 1), value })
      i = j + 1
      continue
    }

    if (char === "'") {
      // 'Sheet name'!A1
      let j = i + 1
      let name = ''
      for (;;) {
        if (j >= source.length) throw new FormulaError('Anführungszeichen fehlt')
        if (source[j] === "'") {
          if (source[j + 1] === "'") {
            name += "'"
            j += 2
            continue
          }
          break
        }
        name += source[j]
        j++
      }
      if (source[j + 1] !== '!') throw new FormulaError('Blattname ohne !')
      const refMatch = /^[$A-Za-z0-9]+/.exec(source.slice(j + 2))
      const ref = refMatch ? parseRefText(refMatch[0]) : null
      if (!ref || !refMatch) throw new FormulaError('Zellbezug fehlt')
      tokens.push({ t: 'ref', text: source.slice(i, j + 2 + refMatch[0].length), sheet: name, ref })
      i = j + 2 + refMatch[0].length
      continue
    }

    if (char === '#') {
      const found = ERRORS.find((code) => rest.toUpperCase().startsWith(code))
      if (!found) throw new FormulaError('Unbekannter Fehlerwert')
      tokens.push({ t: 'err', text: rest.slice(0, found.length), value: found })
      i += found.length
      continue
    }

    const ident = IDENT.exec(rest)
    if (ident) {
      let text = ident[0]
      // Sheet1!A1
      if (source[i + text.length] === '!') {
        const refMatch = /^[$A-Za-z0-9]+/.exec(source.slice(i + text.length + 1))
        const ref = refMatch ? parseRefText(refMatch[0]) : null
        if (!ref || !refMatch) throw new FormulaError('Zellbezug fehlt')
        const full = source.slice(i, i + text.length + 1 + refMatch[0].length)
        tokens.push({ t: 'ref', text: full, sheet: text, ref })
        i += full.length
        continue
      }
      // A trailing dot is not part of a name.
      text = text.replace(/\.+$/, '')
      const ref = parseRefText(text)
      const next = source.slice(i + text.length).trimStart()[0]
      if (ref && next !== '(') tokens.push({ t: 'ref', text, sheet: null, ref })
      else tokens.push({ t: 'name', text, value: text.toUpperCase() })
      i += text.length
      continue
    }

    const two = rest.slice(0, 2)
    if (two === '<>' || two === '<=' || two === '>=') {
      tokens.push({ t: 'op', text: two, value: two })
      i += 2
      continue
    }
    if ('+-*/^&=<>%'.includes(char)) {
      tokens.push({ t: 'op', text: char, value: char })
      i++
      continue
    }
    if (char === '(') tokens.push({ t: 'open', text: char })
    else if (char === ')') tokens.push({ t: 'close', text: char })
    else if (char === ':') tokens.push({ t: 'colon', text: char })
    else if (char === ';' || char === ',') {
      if (dialect === 'en' && char === ';') throw new FormulaError('Unerwartetes ;')
      tokens.push({ t: 'sep', text: char })
    } else throw new FormulaError(`Unerwartetes Zeichen: ${char}`)
    i++
  }
  return tokens
}
