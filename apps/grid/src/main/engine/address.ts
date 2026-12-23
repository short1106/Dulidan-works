/**
 * Cell addresses: "A1" style names <-> zero-based column and row numbers.
 * Column 0 is "A", column 26 is "AA". Row 0 is "1".
 */

export interface CellPos {
  col: number
  row: number
}

export const MAX_COLS = 702 // A .. ZZ
export const MAX_ROWS = 100000

export function colName(col: number): string {
  let name = ''
  let n = col + 1
  while (n > 0) {
    const rest = (n - 1) % 26
    name = String.fromCharCode(65 + rest) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

/** "AB" -> 27. Returns -1 for anything that is not a column name. */
export function colIndex(name: string): number {
  if (!/^[A-Za-z]{1,3}$/.test(name)) return -1
  let n = 0
  for (const char of name.toUpperCase()) n = n * 26 + (char.charCodeAt(0) - 64)
  return n - 1
}

export function cellKey(col: number, row: number): string {
  return `${colName(col)}${row + 1}`
}

/** "B3" -> {col 1, row 2}, or null. Dollar signs are allowed and ignored. */
export function parseCellKey(key: string): CellPos | null {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d{1,6})$/.exec(key)
  if (!match) return null
  const col = colIndex(match[1]!)
  const row = Number(match[2]) - 1
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null
  return { col, row }
}

export interface Rect {
  top: number
  left: number
  bottom: number
  right: number
}

export function rectOf(a: CellPos, b: CellPos): Rect {
  return {
    top: Math.min(a.row, b.row),
    bottom: Math.max(a.row, b.row),
    left: Math.min(a.col, b.col),
    right: Math.max(a.col, b.col)
  }
}

export function rectName(rect: Rect): string {
  const start = cellKey(rect.left, rect.top)
  const end = cellKey(rect.right, rect.bottom)
  return start === end ? start : `${start}:${end}`
}
