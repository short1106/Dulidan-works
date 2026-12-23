import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseCsv, sheetFromCsv, sheetToCsv } from '../src/main/csv'
import { dateToSerial } from '../src/main/engine/values'
import {
  addSheet,
  calculate,
  checkSheetName,
  copyRect,
  fill,
  insertDelete,
  newWorkbook,
  parseFile,
  pasteClip,
  removeSheet,
  renameSheet,
  serializeFile,
  setCells,
  sortRows,
  type Workbook
} from '../src/main/workbook'
import { readXlsx, writeXlsx } from '../src/main/xlsx'

function sample(): Workbook {
  let wb = newWorkbook()
  const id = wb.sheets[0]!.id
  wb = setCells(wb, id, [
    { col: 0, row: 0, input: 'Artikel', style: { bold: true } },
    { col: 1, row: 0, input: 'Preis', style: { bold: true, align: 'right' } },
    { col: 0, row: 1, input: 'Schraube' },
    { col: 1, row: 1, input: '0,25', style: { format: 'euro' } },
    { col: 0, row: 2, input: 'Dübel; groß "XL"' },
    { col: 1, row: 2, input: '1,5', style: { format: 'euro', fill: '#fff3b0' } },
    { col: 0, row: 3, input: 'Summe' },
    { col: 1, row: 3, input: '=SUMME(B2:B3)', style: { format: 'euro', bold: true } },
    { col: 2, row: 1, input: '24.12.2026', style: { format: 'datum' } },
    { col: 2, row: 2, input: '0,19', style: { format: 'prozent' } },
    { col: 2, row: 3, input: '=WENN(B4>1;"teuer";"billig")' }
  ])
  return { ...wb, sheets: [{ ...wb.sheets[0]!, colWidths: { 0: 200 } }] }
}

describe('workbook', () => {
  it('saves and opens .grid files without losses', () => {
    const wb = sample()
    const back = parseFile(serializeFile(wb))
    expect(back.sheets[0]!.cells).toEqual(wb.sheets[0]!.cells)
    expect(back.sheets[0]!.colWidths).toEqual({ 0: 200 })
    expect(() => parseFile('{"format":"etwas"}')).toThrow(/keine Grid-Tabelle/)
    expect(() => parseFile('{"format":"dulidan-grid","version":99}')).toThrow(/neueren/)
  })

  it('inserts and deletes rows with formulas following', () => {
    const wb = sample()
    const id = wb.sheets[0]!.id
    const inserted = insertDelete(wb, id, 'row', 2, 1)
    expect(inserted.sheets[0]!.cells['B5']!.input).toBe('=SUMME(B2:B4)')
    expect(inserted.sheets[0]!.cells['A4']!.input).toBe('Dübel; groß "XL"')
    expect(inserted.sheets[0]!.cells['A3']).toBeUndefined()
    const deleted = insertDelete(wb, id, 'row', 1, -1)
    expect(deleted.sheets[0]!.cells['B3']!.input).toBe('=SUMME(B2:B2)')
    expect(calculate(deleted).value(id, 1, 2)).toBe(1.5)
  })

  it('copies formulas relative and fills down', () => {
    let wb = newWorkbook()
    const id = wb.sheets[0]!.id
    wb = setCells(wb, id, [
      { col: 0, row: 0, input: '2' },
      { col: 0, row: 1, input: '3' },
      { col: 0, row: 2, input: '4' },
      { col: 1, row: 0, input: '=A1*10' }
    ])
    wb = fill(wb, id, { top: 0, bottom: 2, left: 1, right: 1 }, 'down')
    expect(wb.sheets[0]!.cells['B3']!.input).toBe('=A3*10')
    expect(calculate(wb).value(id, 1, 2)).toBe(40)
    const clip = copyRect(wb.sheets[0]!, { top: 0, bottom: 0, left: 1, right: 1 })
    wb = pasteClip(wb, id, clip, 3, 1)
    expect(wb.sheets[0]!.cells['D2']!.input).toBe('=C2*10')
  })

  it('sorts rows and keeps formulas pointing at their own row', () => {
    let wb = newWorkbook()
    const id = wb.sheets[0]!.id
    wb = setCells(wb, id, [
      { col: 0, row: 0, input: 'Meier' },
      { col: 1, row: 0, input: '3' },
      { col: 2, row: 0, input: '=B1*2' },
      { col: 0, row: 1, input: 'Albers' },
      { col: 1, row: 1, input: '5' },
      { col: 2, row: 1, input: '=B2*2' },
      { col: 0, row: 2, input: '' }
    ])
    wb = sortRows(wb, id, { top: 0, bottom: 1, left: 0, right: 2 }, 0, true)
    expect(wb.sheets[0]!.cells['A1']!.input).toBe('Albers')
    expect(wb.sheets[0]!.cells['C1']!.input).toBe('=B1*2')
    expect(calculate(wb).value(id, 2, 0)).toBe(10)
  })

  it('renames and removes sheets, fixing references', () => {
    let wb = sample()
    const added = addSheet(wb)
    wb = setCells(added.workbook, added.sheet.id, [{ col: 0, row: 0, input: '=Tabelle1!B4*2' }])
    expect(calculate(wb).value(added.sheet.id, 0, 0)).toBe(3.5)
    expect(checkSheetName(wb, added.sheet.id, 'tabelle1')).toMatch(/schon/)
    expect(checkSheetName(wb, added.sheet.id, 'a:b')).toMatch(/Zeichen/)
    wb = renameSheet(wb, wb.sheets[0]!.id, 'Preise 2026')
    expect(wb.sheets[1]!.cells['A1']!.input).toBe("='Preise 2026'!B4*2")
    expect(calculate(wb).value(added.sheet.id, 0, 0)).toBe(3.5)
    wb = removeSheet(wb, wb.sheets[0]!.id)
    expect(wb.sheets[0]!.cells['A1']!.input).toBe('=#BEZUG!*2')
  })
})

describe('CSV', () => {
  it('writes German CSV with quotes and protects against formulas', () => {
    const wb = sample()
    const id = wb.sheets[0]!.id
    const withDanger = setCells(wb, id, [{ col: 3, row: 0, input: "'=HYPERLINK(1)" }])
    const csv = sheetToCsv(withDanger.sheets[0]!, calculate(withDanger))
    expect(csv.startsWith('\ufeff')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe("Artikel;Preis;;'=HYPERLINK(1)")
    expect(lines[2]).toBe('"Dübel; groß ""XL""";1,50 €;19 %;')
    expect(lines[3]).toBe('Summe;1,75 €;teuer;')
  })

  it('reads CSV with any separator', () => {
    expect(parseCsv('a,b\n"x, y",2\n')).toEqual([['a', 'b'], ['x, y', '2']])
    expect(parseCsv('a;b\r\n1;"zwei\nZeilen"')).toEqual([['a', 'b'], ['1', 'zwei\nZeilen']])
    const sheet = sheetFromCsv('Name;Betrag\nA;1.234,50\nB;=1+1\n', 'Import')
    expect(sheet.cells['B2']!.input).toBe('1.234,50')
    expect(sheet.cells['B3']!.input).toBe("'=1+1")
  })
})

describe('Excel files (.xlsx)', () => {
  it('writes a valid package and reads it back', () => {
    const wb = sample()
    const bytes = writeXlsx(wb, calculate(wb))
    const files = unzipSync(bytes)
    expect(Object.keys(files)[0]).toBe('[Content_Types].xml')
    const sheetXml = strFromU8(files['xl/worksheets/sheet1.xml']!)
    expect(sheetXml).toContain('<f>SUM(B2:B3)</f><v>1.75</v>')
    expect(sheetXml).toContain('<f>IF(B4&gt;1,&quot;teuer&quot;,&quot;billig&quot;)</f>')

    const back = readXlsx(bytes)
    const cells = back.sheets[0]!.cells
    expect(cells['A1']).toEqual({ input: 'Artikel', style: { bold: true } })
    expect(cells['B1']!.style).toEqual({ bold: true, align: 'right' })
    expect(cells['B2']).toEqual({ input: '0,25', style: { format: 'euro', decimals: 2 } })
    expect(cells['B3']!.style).toEqual({ format: 'euro', decimals: 2, fill: '#fff3b0' })
    expect(cells['B4']!.input).toBe('=SUMME(B2:B3)')
    expect(cells['C2']).toEqual({ input: String(dateToSerial(2026, 12, 24)), style: { format: 'datum' } })
    expect(cells['C3']!.style).toEqual({ format: 'prozent', decimals: 0 })
    expect(cells['C4']!.input).toBe('=WENN(B4>1;"teuer";"billig")')
    expect(back.sheets[0]!.colWidths[0]).toBe(200)
    expect(calculate(back).value(back.sheets[0]!.id, 2, 3)).toBe('teuer')
  })

  it('reads shared strings, shared formulas and prefixed tags', () => {
    const { zipSync, strToU8 } = require('fflate') as typeof import('fflate')
    const files = {
      '[Content_Types].xml': strToU8('<Types/>'),
      'xl/workbook.xml': strToU8('<x:workbook xmlns:x="m" xmlns:r="r"><x:sheets><x:sheet name="Daten &amp; Mehr" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="/xl/worksheets/s.xml"/></Relationships>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Hallo</t></si><si><r><t>Wel</t></r><r><t xml:space="preserve">t </t></r></si><si><t>123</t></si></sst>'),
      'xl/worksheets/s.xml': strToU8(
        '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c><x:c r="C1" t="s"><x:v>2</x:v></x:c></x:row>' +
          '<x:row r="2"><x:c r="A2"><x:v>1.5</x:v></x:c><x:c r="B2"><x:f t="shared" ref="B2:B3" si="0">A2*2</x:f><x:v>3</x:v></x:c></x:row>' +
          '<x:row r="3"><x:c r="A3"><x:v>4</x:v></x:c><x:c r="B3"><x:f t="shared" si="0"/><x:v>8</x:v></x:c><x:c r="C3" t="b"><x:v>1</x:v></x:c></x:row></x:sheetData></x:worksheet>'
      )
    }
    const wb = readXlsx(zipSync(files))
    const sheet = wb.sheets[0]!
    expect(sheet.name).toBe('Daten & Mehr')
    expect(sheet.cells['B1']!.input).toBe('Welt ')
    expect(sheet.cells['C1']!.input).toBe("'123")
    expect(sheet.cells['A2']!.input).toBe('1,5')
    expect(sheet.cells['B3']!.input).toBe('=A3*2')
    expect(sheet.cells['C3']!.input).toBe('WAHR')
    expect(calculate(wb).value(sheet.id, 1, 2)).toBe(8)
  })

  it('refuses files that are not xlsx', () => {
    expect(() => readXlsx(new Uint8Array([1, 2, 3]))).toThrow(/keine Excel/)
  })
})
