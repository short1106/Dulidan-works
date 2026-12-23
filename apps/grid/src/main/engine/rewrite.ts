/**
 * Changes formulas without touching anything else in them:
 *  - moving a formula (copy, paste, fill) shifts relative references,
 *  - inserting or deleting rows and columns moves the references with them,
 *  - renaming a sheet renames it in references,
 *  - translating between the German spelling and the one inside .xlsx files.
 */
import { colName, MAX_COLS, MAX_ROWS } from './address'
import { ENGLISH_TO_GERMAN, FUNCTION_NAMES } from './functions'
import { FormulaError, tokenize, type Dialect, type RefPart, type Token } from './lexer'

type RefToken = Extract<Token, { t: 'ref' }>

/** A single reference or a range (two references joined by ":"). */
interface RefUnit {
  sheet: string | null
  start: RefPart
  end: RefPart | null
}

type UnitChange = (unit: RefUnit) => RefUnit | null

export function quoteSheet(name: string): string {
  return /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`
}

function refText(ref: RefPart): string {
  return `${ref.absCol ? '$' : ''}${colName(ref.col)}${ref.absRow ? '$' : ''}${ref.row + 1}`
}

function unitText(unit: RefUnit): string {
  const prefix = unit.sheet === null ? '' : `${quoteSheet(unit.sheet)}!`
  return prefix + refText(unit.start) + (unit.end ? `:${refText(unit.end)}` : '')
}

/** Applies `change` to every reference of a formula ("=..."). Unparseable formulas stay as they are. */
function mapRefs(formula: string, change: UnitChange, dialect: Dialect = 'de'): string {
  let tokens: Token[]
  try {
    tokens = tokenize(formula.slice(1), dialect)
  } catch (error) {
    if (error instanceof FormulaError) return formula
    throw error
  }
  let out = '='
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.t !== 'ref') {
      out += token.text
      continue
    }
    let unit: RefUnit = { sheet: token.sheet, start: token.ref, end: null }
    let original = token.text
    const colon = tokens[i + 1]
    const second = tokens[i + 2]
    if (colon?.t === 'colon' && second?.t === 'ref') {
      unit = { ...unit, end: second.ref }
      original += colon.text + second.text
      i += 2
    }
    const changed = change(unit)
    if (!changed) out += '#BEZUG!'
    else if (sameUnit(changed, unit)) out += original
    else out += unitText(changed)
  }
  return out
}

function sameUnit(a: RefUnit, b: RefUnit): boolean {
  const same = (x: RefPart | null, y: RefPart | null): boolean =>
    x === y || (!!x && !!y && x.col === y.col && x.row === y.row && x.absCol === y.absCol && x.absRow === y.absRow)
  return a.sheet === b.sheet && same(a.start, b.start) && same(a.end, b.end)
}

/** Moves a formula by rows and columns, as when copying it to another cell. */
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  if (dRow === 0 && dCol === 0) return formula
  const move = (ref: RefPart): RefPart | null => {
    const col = ref.absCol ? ref.col : ref.col + dCol
    const row = ref.absRow ? ref.row : ref.row + dRow
    if (col < 0 || row < 0 || col >= MAX_COLS || row >= MAX_ROWS) return null
    return { ...ref, col, row }
  }
  return mapRefs(formula, (unit) => {
    const start = move(unit.start)
    const end = unit.end ? move(unit.end) : null
    if (!start || (unit.end && !end)) return null
    return { ...unit, start, end }
  })
}

export type Axis = 'row' | 'col'

/**
 * Rows or columns were inserted (count > 0) or deleted (count < 0) at `index`
 * in sheet `changedSheet`. `formulaSheet` is the sheet that holds the formula.
 */
export function adjustForInsertDelete(formula: string, formulaSheet: string, changedSheet: string, axis: Axis, index: number, count: number): string {
  const key = axis === 'row' ? 'row' : 'col'
  const affects = (unit: RefUnit): boolean => (unit.sheet ?? formulaSheet).toLowerCase() === changedSheet.toLowerCase()
  return mapRefs(formula, (unit) => {
    if (!affects(unit)) return unit
    if (count > 0) {
      const move = (ref: RefPart): RefPart => (ref[key] >= index ? { ...ref, [key]: ref[key] + count } : ref)
      return { ...unit, start: move(unit.start), end: unit.end ? move(unit.end) : null }
    }
    const removed = -count
    const last = index + removed - 1
    if (!unit.end) {
      const v = unit.start[key]
      if (v >= index && v <= last) return null
      return v > last ? { ...unit, start: { ...unit.start, [key]: v - removed } } : unit
    }
    let lo = Math.min(unit.start[key], unit.end[key])
    let hi = Math.max(unit.start[key], unit.end[key])
    if (lo >= index && hi <= last) return null
    // Shrink the range by the deleted part inside it, and move what comes after.
    const inside = Math.max(0, Math.min(hi, last) - Math.max(lo, index) + 1)
    if (lo > last) lo -= removed
    else if (lo >= index) lo = index
    hi = hi > last ? hi - removed : hi - inside
    const startIsLo = unit.start[key] <= unit.end[key]
    return {
      ...unit,
      start: { ...unit.start, [key]: startIsLo ? lo : hi },
      end: { ...unit.end, [key]: startIsLo ? hi : lo }
    }
  })
}

export function renameSheetInFormula(formula: string, oldName: string, newName: string): string {
  return mapRefs(formula, (unit) => (unit.sheet !== null && unit.sheet.toLowerCase() === oldName.toLowerCase() ? { ...unit, sheet: newName } : unit))
}

/** References to a deleted sheet become #BEZUG!. */
export function removeSheetInFormula(formula: string, name: string): string {
  return mapRefs(formula, (unit) => (unit.sheet !== null && unit.sheet.toLowerCase() === name.toLowerCase() ? null : unit))
}

/**
 * Translates a formula between the German spelling (=SUMME(A1;2,5)) and
 * the spelling inside .xlsx files (=SUM(A1,2.5)). Starts with "=".
 */
export function translateFormula(formula: string, from: Dialect, to: Dialect): string {
  if (from === to) return formula
  let tokens: Token[]
  try {
    tokens = tokenize(formula.slice(1), from)
  } catch (error) {
    if (error instanceof FormulaError) return formula
    throw error
  }
  const names = to === 'en' ? FUNCTION_NAMES : ENGLISH_TO_GERMAN
  const errorsToEn: Record<string, string> = { '#WERT!': '#VALUE!', '#BEZUG!': '#REF!', '#NV': '#N/A', '#ZAHL!': '#NUM!', '#NAME?': '#NAME?', '#DIV/0!': '#DIV/0!', '#ZIRKEL!': '#REF!' }
  const errorsToDe = Object.fromEntries(Object.entries(errorsToEn).map(([de, en]) => [en, de]))
  let out = '='
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    switch (token.t) {
      case 'num':
        out += to === 'en' ? token.text.replace(',', '.') : token.text.replace('.', ',')
        break
      case 'sep':
        out += to === 'en' ? ',' : ';'
        break
      case 'name': {
        const isCall = tokens.slice(i + 1).find((t) => t.t !== 'ws')?.t === 'open'
        let name = token.value
        if (to === 'de') name = name.replace(/^_XLFN\./, '')
        if (isCall) out += names[name] ?? name
        else if (to === 'en' && (name === 'WAHR' || name === 'FALSCH')) out += name === 'WAHR' ? 'TRUE' : 'FALSE'
        else if (to === 'de' && (name === 'TRUE' || name === 'FALSE')) out += name === 'TRUE' ? 'WAHR' : 'FALSCH'
        else out += token.text
        break
      }
      case 'err':
        out += (to === 'en' ? errorsToEn : errorsToDe)[token.value] ?? token.text
        break
      default:
        out += token.text
    }
  }
  return out
}

export type { RefToken }
