/**
 * Reading and writing .xlsx files (Office Open XML, the open standard
 * ECMA-376). Only what Grid itself knows is read: values, formulas,
 * bold/italic, alignment, number formats, background colors and column
 * widths. Charts, macros and the like are left out.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { cellKey, parseCellKey } from './engine/address'
import type { Calculator } from './engine/calc'
import { parseInput, type NumberFormat } from './engine/input'
import { shiftFormula, translateFormula } from './engine/rewrite'
import { isError, type Value } from './engine/values'
import { DEFAULT_COL_WIDTH, newSheet, usedSize, type Cell, type CellStyle, type Sheet, type Workbook } from './workbook'

/** Protection against "zip bombs": a normal table is far below this. */
const MAX_UNPACKED_BYTES = 300 * 1024 * 1024

// ---- XML helpers ----

function decode(text: string): string {
  return text
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (_, entity: string) => {
      switch (entity) {
        case 'lt':
          return '<'
        case 'gt':
          return '>'
        case 'quot':
          return '"'
        case 'apos':
          return "'"
        case 'amp':
          return '&'
        default:
          return String.fromCodePoint(entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10))
      }
    })
}

function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Control characters are not allowed in XML.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
}

function attributes(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const match of text.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) out[match[1]!] = decode(match[2]!)
  return out
}

/** Removes namespace prefixes from tag names (<x:c> -> <c>), some programs write them. */
function stripPrefixes(xml: string): string {
  return xml.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1')
}

function elements(xml: string, tag: string): Array<{ attrs: Record<string, string>; body: string }> {
  const out: Array<{ attrs: Record<string, string>; body: string }> = []
  const pattern = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g')
  for (const match of xml.matchAll(pattern)) out.push({ attrs: attributes(match[1] ?? ''), body: match[2] ?? '' })
  return out
}

function texts(xml: string): string {
  // Text of <t> elements, but not of phonetic hints (<rPh>).
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
  return elements(clean, 't')
    .map((t) => decode(t.body))
    .join('')
}

// ---- Reading ----

interface XfStyle {
  style: CellStyle
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57])

function formatFromCode(code: string): { format?: NumberFormat; decimals?: number } {
  const cleaned = code.replace(/"[^"]*"/g, (q) => (q.includes('€') ? '€' : '')).replace(/\\./g, '')
  const decimals = (/0\.(0+)/.exec(cleaned)?.[1] ?? '').length
  if (/€|\[\$€|EUR/.test(code)) return { format: 'euro', decimals }
  if (cleaned.includes('%')) return { format: 'prozent', decimals }
  const plain = cleaned.replace(/\[[^\]]*\]/g, '')
  if (/[dyj]/i.test(plain) || (/m/i.test(plain) && !/[hs]/i.test(plain))) return { format: 'datum' }
  if (/#,##0|0\.0/.test(cleaned)) return { format: 'zahl', decimals }
  if (cleaned === '@') return { format: 'text' }
  return {}
}

function readStyles(xml: string | undefined): XfStyle[] {
  if (!xml) return []
  xml = stripPrefixes(xml)
  const numFmts = new Map<number, string>()
  for (const fmt of elements(xml, 'numFmt')) numFmts.set(Number(fmt.attrs['numFmtId']), fmt.attrs['formatCode'] ?? '')
  const fontsXml = /<fonts\b[\s\S]*?<\/fonts>/.exec(xml)?.[0] ?? ''
  const fonts = elements(fontsXml, 'font').map((font) => ({
    bold: /<b\b(?![^>]*val="(0|false)")/.test(font.body),
    italic: /<i\b(?![^>]*val="(0|false)")/.test(font.body)
  }))
  const fillsXml = /<fills\b[\s\S]*?<\/fills>/.exec(xml)?.[0] ?? ''
  const fills = elements(fillsXml, 'fill').map((fill) => {
    const pattern = elements(fill.body, 'patternFill')[0]
    if (!pattern || pattern.attrs['patternType'] !== 'solid') return undefined
    const rgb = elements(pattern.body, 'fgColor')[0]?.attrs['rgb']
    return rgb && /^[0-9A-Fa-f]{8}$/.test(rgb) ? `#${rgb.slice(2).toLowerCase()}` : undefined
  })
  const xfsXml = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(xml)?.[0] ?? ''
  return elements(xfsXml, 'xf').map((xf) => {
    const style: CellStyle = {}
    const font = fonts[Number(xf.attrs['fontId'] ?? 0)]
    if (font?.bold) style.bold = true
    if (font?.italic) style.italic = true
    const fill = fills[Number(xf.attrs['fillId'] ?? 0)]
    if (fill && fill !== '#ffffff') style.fill = fill
    const id = Number(xf.attrs['numFmtId'] ?? 0)
    if (BUILTIN_DATE_FORMATS.has(id)) style.format = 'datum'
    else if (id === 9 || id === 10) Object.assign(style, { format: 'prozent', decimals: id === 10 ? 2 : 0 })
    else if (id === 2 || id === 4) Object.assign(style, { format: 'zahl', decimals: 2 })
    else if (id === 3) Object.assign(style, { format: 'zahl', decimals: 0 })
    else if (id >= 5 && id <= 8) Object.assign(style, { format: 'euro', decimals: 2 })
    else if (id === 49) style.format = 'text'
    else if (numFmts.has(id)) {
      const found = formatFromCode(numFmts.get(id)!)
      if (found.format) style.format = found.format
      if (found.decimals !== undefined && found.format && found.format !== 'datum' && found.format !== 'text') style.decimals = found.decimals
    }
    const align = elements(xf.body, 'alignment')[0]?.attrs['horizontal']
    if (align === 'left' || align === 'center' || align === 'right') style.align = align
    return { style }
  })
}

function germanNumber(n: number): string {
  return String(n).replace('.', ',')
}

/** A text from a file must stay text, even if it looks like a number or formula. */
function textInput(text: string): string {
  if (text === '') return ''
  const parsed = parseInput(text)
  return parsed.value === text && !text.startsWith("'") ? text : `'${text}`
}

const ERROR_TO_DE: Record<string, string> = { '#VALUE!': '#WERT!', '#REF!': '#BEZUG!', '#N/A': '#NV', '#NUM!': '#ZAHL!', '#NULL!': '#WERT!', '#DIV/0!': '#DIV/0!', '#NAME?': '#NAME?' }

function readSheet(xml: string, name: string, shared: string[], styles: XfStyle[]): Sheet {
  xml = stripPrefixes(xml)
  const sheet = newSheet(name)
  const cells: Record<string, Cell> = {}
  const masters = new Map<string, { formula: string; col: number; row: number }>()
  let rows = 0
  let cols = 0
  const data = /<sheetData\b[\s\S]*?<\/sheetData>/.exec(xml)?.[0] ?? ''
  let fallbackRow = 0
  for (const rowEl of elements(data, 'row')) {
    const rowNumber = rowEl.attrs['r'] ? Number(rowEl.attrs['r']) - 1 : fallbackRow
    fallbackRow = rowNumber + 1
    let fallbackCol = 0
    for (const c of elements(rowEl.body, 'c')) {
      const pos = c.attrs['r'] ? parseCellKey(c.attrs['r']) : { col: fallbackCol, row: rowNumber }
      if (!pos) continue
      fallbackCol = pos.col + 1
      const style = styles[Number(c.attrs['s'] ?? 0)]?.style
      const type = c.attrs['t'] ?? 'n'
      const f = elements(c.body, 'f')[0]
      const v = /<v>([\s\S]*?)<\/v>/.exec(c.body)?.[1]
      let input = ''
      if (f) {
        let formula = decode(f.body).trim()
        const si = f.attrs['si']
        if (f.attrs['t'] === 'shared' && si !== undefined) {
          if (formula) masters.set(si, { formula, col: pos.col, row: pos.row })
          else {
            const master = masters.get(si)
            if (master) {
              const german = translateFormula(`=${master.formula}`, 'en', 'de')
              input = shiftFormula(german, pos.row - master.row, pos.col - master.col)
            }
          }
        }
        if (!input && formula) input = translateFormula(`=${formula}`, 'en', 'de')
      }
      if (!input) {
        if (type === 's') input = textInput(shared[Number(v)] ?? '')
        else if (type === 'inlineStr') input = textInput(texts(elements(c.body, 'is')[0]?.body ?? ''))
        else if (type === 'str') input = textInput(decode(v ?? ''))
        else if (type === 'b') input = v === '1' ? 'WAHR' : v === undefined ? '' : 'FALSCH'
        else if (type === 'e') input = v ? `=${ERROR_TO_DE[decode(v)] ?? '#WERT!'}` : ''
        else if (v !== undefined && v !== '') {
          const n = Number(v)
          input = Number.isFinite(n) ? germanNumber(n) : textInput(decode(v))
        }
      }
      if (input === '' && !style) continue
      const keep = style && Object.keys(style).length ? { ...style } : undefined
      if (input === '' && !keep) continue
      cells[cellKey(pos.col, pos.row)] = keep ? { input, style: keep } : { input }
      rows = Math.max(rows, pos.row + 1)
      cols = Math.max(cols, pos.col + 1)
    }
  }
  const colWidths: Record<string, number> = {}
  const colsXml = /<cols\b[\s\S]*?<\/cols>/.exec(xml)?.[0] ?? ''
  for (const col of elements(colsXml, 'col')) {
    const min = Number(col.attrs['min'])
    const max = Math.min(Number(col.attrs['max']), Math.max(cols, 26))
    const width = Number(col.attrs['width'])
    if (!Number.isFinite(min) || !Number.isFinite(width) || col.attrs['customWidth'] === '0') continue
    const px = Math.round(Math.min(600, Math.max(40, width * 7 + 5)))
    for (let i = min - 1; i < max; i++) if (px !== DEFAULT_COL_WIDTH) colWidths[i] = px
  }
  return { ...sheet, cells, colWidths, rows: Math.max(sheet.rows, rows + 20), cols: Math.max(sheet.cols, cols) }
}

function resolveTarget(target: string): string {
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function readXlsx(bytes: Uint8Array): Workbook {
  let files: Record<string, Uint8Array>
  let total = 0
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        total += file.originalSize
        if (total > MAX_UNPACKED_BYTES) throw new Error('too big')
        return file.name.endsWith('.xml') || file.name.endsWith('.rels')
      }
    })
  } catch {
    throw new Error('Diese Datei ist keine Excel-Tabelle (.xlsx) oder sie ist beschädigt.')
  }
  const text = (name: string): string | undefined => (files[name] ? strFromU8(files[name]!) : undefined)
  const workbookXml = text('xl/workbook.xml')
  if (!workbookXml) throw new Error('Diese Datei ist keine Excel-Tabelle (.xlsx).')
  const rels = new Map<string, string>()
  for (const rel of elements(stripPrefixes(text('xl/_rels/workbook.xml.rels') ?? ''), 'Relationship')) {
    if (rel.attrs['Id'] && rel.attrs['Target']) rels.set(rel.attrs['Id'], resolveTarget(rel.attrs['Target']))
  }
  const sharedXml = stripPrefixes(text('xl/sharedStrings.xml') ?? '')
  const shared = elements(sharedXml, 'si').map((si) => texts(si.body))
  const styles = readStyles(text('xl/styles.xml'))
  const sheets: Sheet[] = []
  for (const entry of elements(stripPrefixes(workbookXml), 'sheet')) {
    const relId = entry.attrs['r:id'] ?? Object.entries(entry.attrs).find(([key]) => key.endsWith(':id'))?.[1]
    const path = relId ? rels.get(relId) : undefined
    const xml = path ? text(path) : undefined
    if (!xml) continue // chart sheets and the like
    const name = (entry.attrs['name'] ?? `Tabelle${sheets.length + 1}`).slice(0, 31)
    sheets.push(readSheet(xml, name, shared, styles))
  }
  if (!sheets.length) throw new Error('In dieser Excel-Datei wurde keine Tabelle gefunden.')
  return { sheets }
}

// ---- Writing ----

const ERROR_TO_EN: Record<string, string> = { '#WERT!': '#VALUE!', '#BEZUG!': '#REF!', '#NV': '#N/A', '#ZAHL!': '#NUM!', '#ZIRKEL!': '#REF!', '#DIV/0!': '#DIV/0!', '#NAME?': '#NAME?' }

function numFmtCode(format: NumberFormat | undefined, decimals: number | undefined): string | null {
  const zeros = (d: number): string => (d > 0 ? `.${'0'.repeat(d)}` : '')
  switch (format) {
    case 'zahl':
      return `#,##0${zeros(decimals ?? 2)}`
    case 'euro':
      return `#,##0${zeros(decimals ?? 2)} "€"`
    case 'prozent':
      return `0${zeros(decimals ?? 0)}%`
    case 'datum':
      return 'DD.MM.YYYY'
    case 'text':
      return '@'
    default:
      return decimals !== undefined ? `0${zeros(decimals)}` : null
  }
}

class StyleTable {
  private readonly keys = new Map<string, number>()
  private readonly xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  private readonly numFmts = new Map<string, number>()
  private readonly fills = new Map<string, number>()

  id(style: CellStyle | undefined): number {
    if (!style) return 0
    const key = JSON.stringify([style.bold, style.italic, style.align, style.format, style.decimals, style.fill])
    const known = this.keys.get(key)
    if (known !== undefined) return known
    const code = numFmtCode(style.format, style.decimals)
    let numFmtId = 0
    if (code === '@') numFmtId = 49
    else if (code) {
      numFmtId = this.numFmts.get(code) ?? 164 + this.numFmts.size
      this.numFmts.set(code, numFmtId)
    }
    const fontId = (style.bold ? 1 : 0) + (style.italic ? 2 : 0)
    let fillId = 0
    if (style.fill) {
      fillId = this.fills.get(style.fill) ?? 2 + this.fills.size
      this.fills.set(style.fill, fillId)
    }
    const align = style.align ? `<alignment horizontal="${style.align}"/>` : ''
    const applied = `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${align ? ' applyAlignment="1"' : ''}`
    const head = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0"${applied}`
    this.xfs.push(align ? `${head}>${align}</xf>` : `${head}/>`)
    const id = this.xfs.length - 1
    this.keys.set(key, id)
    return id
  }

  xml(): string {
    const numFmts = [...this.numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escape(code)}"/>`)
    const font = (b: boolean, i: boolean): string => `<font>${b ? '<b/>' : ''}${i ? '<i/>' : ''}<sz val="11"/><name val="Calibri"/><family val="2"/></font>`
    const fills = [...this.fills].map(([color]) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color.slice(1).toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`)
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.join('')}</numFmts>` : '') +
      `<fonts count="4">${font(false, false)}${font(true, false)}${font(false, true)}${font(true, true)}</fonts>` +
      `<fills count="${2 + fills.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.join('')}</fills>` +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    )
  }
}

function cachedValue(value: Value): { type: string; v: string } {
  if (value === null) return { type: '', v: '' }
  if (isError(value)) return { type: ' t="e"', v: ERROR_TO_EN[value.error] ?? '#VALUE!' }
  if (typeof value === 'boolean') return { type: ' t="b"', v: value ? '1' : '0' }
  if (typeof value === 'number') return { type: '', v: String(value) }
  return { type: ' t="str"', v: value }
}

function writeSheet(sheet: Sheet, calc: Calculator, styles: StyleTable): string {
  const used = usedSize(sheet)
  const rowsXml: string[] = []
  for (let row = 0; row < used.rows; row++) {
    const cellsXml: string[] = []
    for (let col = 0; col < used.cols; col++) {
      const ref = cellKey(col, row)
      const cell = sheet.cells[ref]
      if (!cell) continue
      const s = styles.id(cell.style)
      const sAttr = s ? ` s="${s}"` : ''
      const value = calc.value(sheet.id, col, row)
      if (cell.input.startsWith('=') && cell.input.length > 1) {
        const formula = translateFormula(cell.input, 'de', 'en').slice(1)
        const cached = cachedValue(value)
        cellsXml.push(`<c r="${ref}"${sAttr}${cached.type}><f>${escape(formula)}</f>${cached.v !== '' ? `<v>${escape(cached.v)}</v>` : ''}</c>`)
      } else if (value === null) {
        cellsXml.push(`<c r="${ref}"${sAttr}/>`)
      } else if (typeof value === 'number') {
        cellsXml.push(`<c r="${ref}"${sAttr}><v>${value}</v></c>`)
      } else if (typeof value === 'boolean') {
        cellsXml.push(`<c r="${ref}"${sAttr} t="b"><v>${value ? 1 : 0}</v></c>`)
      } else if (isError(value)) {
        cellsXml.push(`<c r="${ref}"${sAttr} t="e"><v>${ERROR_TO_EN[value.error] ?? '#VALUE!'}</v></c>`)
      } else {
        cellsXml.push(`<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`)
      }
    }
    if (cellsXml.length) rowsXml.push(`<row r="${row + 1}">${cellsXml.join('')}</row>`)
  }
  const widths = Object.entries(sheet.colWidths)
    .map(([col, px]) => [Number(col), px] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([col, px]) => `<col min="${col + 1}" max="${col + 1}" width="${Math.max(1, (px - 5) / 7).toFixed(2)}" customWidth="1"/>`)
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheetFormatPr defaultRowHeight="15" defaultColWidth="${((DEFAULT_COL_WIDTH - 5) / 7).toFixed(2)}"/>` +
    (widths.length ? `<cols>${widths.join('')}</cols>` : '') +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    '</worksheet>'
  )
}

export function writeXlsx(workbook: Workbook, calc: Calculator): Uint8Array {
  const styles = new StyleTable()
  const files: Record<string, Uint8Array> = {}
  workbook.sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(writeSheet(sheet, calc, styles))
  })
  const sheetsXml = workbook.sheets.map((sheet, i) => `<sheet name="${escape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
  files['xl/workbook.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets>${sheetsXml}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`
  )
  const sheetRels = workbook.sheets
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join('')
  const stylesId = workbook.sheets.length + 1
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `${sheetRels}<Relationship Id="rId${stylesId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>'
  )
  files['xl/styles.xml'] = strToU8(styles.xml())
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'
  )
  const overrides = workbook.sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('')
  files['[Content_Types].xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      `${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      '</Types>'
  )
  // The content types file comes first in the archive.
  const ordered: Record<string, Uint8Array> = { '[Content_Types].xml': files['[Content_Types].xml']! }
  for (const [name, data] of Object.entries(files)) if (name !== '[Content_Types].xml') ordered[name] = data
  return zipSync(ordered, { level: 6 })
}
