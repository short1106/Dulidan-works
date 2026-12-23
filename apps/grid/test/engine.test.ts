import { describe, expect, it } from 'vitest'
import { formatValue } from '../src/main/engine/display'
import { parseInput } from '../src/main/engine/input'
import { adjustForInsertDelete, renameSheetInFormula, shiftFormula, translateFormula } from '../src/main/engine/rewrite'
import { dateToSerial, isError } from '../src/main/engine/values'
import { calculate, newWorkbook, setCells, type Workbook } from '../src/main/workbook'

function book(cells: Record<string, string>, extra?: Record<string, Record<string, string>>): Workbook {
  const wb = newWorkbook()
  wb.sheets[0]!.cells = Object.fromEntries(Object.entries(cells).map(([k, input]) => [k, { input }]))
  for (const [name, more] of Object.entries(extra ?? {})) {
    wb.sheets.push({ ...wb.sheets[0]!, id: name, name, cells: Object.fromEntries(Object.entries(more).map(([k, input]) => [k, { input }])) })
  }
  return wb
}

function value(wb: Workbook, key: string): unknown {
  const calc = calculate(wb)
  const match = /^([A-Z]+)(\d+)$/.exec(key)!
  const col = match[1]!.charCodeAt(0) - 65
  const v = calc.value(wb.sheets[0]!.id, col, Number(match[2]) - 1)
  return isError(v) ? v.error : v
}

describe('input', () => {
  it('reads German numbers, euro, percent and dates', () => {
    expect(parseInput('1.234,5').value).toBe(1234.5)
    expect(parseInput('-3,25').value).toBe(-3.25)
    expect(parseInput('12,50 €')).toEqual({ value: 12.5, format: 'euro' })
    expect(parseInput('5 %')).toEqual({ value: 0.05, format: 'prozent' })
    expect(parseInput('24.12.2026')).toEqual({ value: dateToSerial(2026, 12, 24), format: 'datum' })
    expect(parseInput('31.02.2026').value).toBe('31.02.2026')
    expect(parseInput("'0049").value).toBe('0049')
    expect(parseInput('WAHR').value).toBe(true)
    expect(parseInput('Meier').value).toBe('Meier')
  })

  it('shows values the German way', () => {
    expect(formatValue(1234.5, { format: 'euro' })).toBe('1.234,50 €')
    expect(formatValue(0.125, { format: 'prozent', decimals: 1 })).toBe('12,5 %')
    expect(formatValue(dateToSerial(2026, 1, 5), { format: 'datum' })).toBe('05.01.2026')
    expect(formatValue(0.1 + 0.2)).toBe('0,3')
    expect(formatValue(true)).toBe('WAHR')
  })
})

describe('formulas', () => {
  it('calculates with operators in the right order', () => {
    expect(value(book({ A1: '=1+2*3' }), 'A1')).toBe(7)
    expect(value(book({ A1: '=(1+2)*3' }), 'A1')).toBe(9)
    expect(value(book({ A1: '=-2^2' }), 'A1')).toBe(4)
    expect(value(book({ A1: '=2^3^2' }), 'A1')).toBe(64)
    expect(value(book({ A1: '=50%*10' }), 'A1')).toBe(5)
    expect(value(book({ A1: '=1,5+1' }), 'A1')).toBe(2.5)
    expect(value(book({ A1: '="a"&"b"&1' }), 'A1')).toBe('ab1')
    expect(value(book({ A1: '=3>2' }), 'A1')).toBe(true)
    expect(value(book({ A1: '=1/0' }), 'A1')).toBe('#DIV/0!')
    expect(value(book({ A1: '=1+"x"' }), 'A1')).toBe('#WERT!')
    expect(value(book({ A1: '=GIBTSNICHT(1)' }), 'A1')).toBe('#NAME?')
    expect(value(book({ A1: '=(1+2' }), 'A1')).toBe('#NAME?')
  })

  it('uses cells, ranges and other sheets', () => {
    const wb = book({ A1: '10', A2: '20', A3: 'Text', A4: '=SUMME(A1:A3)', B1: '=A1*2', C1: '=Blatt2!A1+1', C2: "='Mein Blatt'!B2" }, {
      Blatt2: { A1: '5' },
      'Mein Blatt': { B2: 'hallo' }
    })
    expect(value(wb, 'A4')).toBe(30)
    expect(value(wb, 'B1')).toBe(20)
    expect(value(wb, 'C1')).toBe(6)
    expect(value(wb, 'C2')).toBe('hallo')
    expect(value(book({ A1: '=Fehlt!A1' }), 'A1')).toBe('#BEZUG!')
  })

  it('finds circular references', () => {
    expect(value(book({ A1: '=B1', B1: '=A1+1' }), 'A1')).toBe('#ZIRKEL!')
    expect(value(book({ A1: '=SUMME(A1:A2)' }), 'A1')).toBe('#ZIRKEL!')
  })

  it('handles long running totals', () => {
    const cells: Record<string, string> = { A1: '1' }
    for (let i = 2; i <= 3000; i++) cells[`A${i}`] = `=A${i - 1}+1`
    expect(value(book(cells), 'A3000')).toBe(3000)
  })

  it('knows the common functions', () => {
    const data = { A1: '4', A2: '8', A3: '', A4: 'x', B1: 'Äpfel', B2: 'Birnen', B3: 'Äpfel', C1: '2', C2: '3', C3: '5' }
    const check = (formula: string): unknown => value(book({ ...data, Z1: formula }), 'Z1')
    expect(check('=MITTELWERT(A1:A4)')).toBe(6)
    expect(check('=MIN(A1:A2;1)')).toBe(1)
    expect(check('=MAX(A1:A4)')).toBe(8)
    expect(check('=ANZAHL(A1:A4)')).toBe(2)
    expect(check('=ANZAHL2(A1:A4)')).toBe(3)
    expect(check('=WENN(A1>5;"groß";"klein")')).toBe('klein')
    expect(check('=WENN(A2>5;1/0;"nie")')).toBe('#DIV/0!')
    expect(check('=WENN(A1>5;1/0;"klein")')).toBe('klein')
    expect(check('=WENNFEHLER(1/0;"geht nicht")')).toBe('geht nicht')
    expect(check('=RUNDEN(2,345;2)')).toBe(2.35)
    expect(check('=RUNDEN(-2,5;0)')).toBe(-3)
    expect(check('=ABRUNDEN(2,99;0)')).toBe(2)
    expect(check('=SUMMEWENN(B1:B3;"Äpfel";C1:C3)')).toBe(7)
    expect(check('=ZÄHLENWENN(C1:C3;">2")')).toBe(2)
    expect(check('=ZÄHLENWENN(B1:B3;"B*")')).toBe(1)
    expect(check('=SVERWEIS("Birnen";B1:C3;2;FALSCH)')).toBe(3)
    expect(check('=SVERWEIS("Kiwi";B1:C3;2;FALSCH)')).toBe('#NV')
    expect(check('=UND(WAHR;A1=4)')).toBe(true)
    expect(check('=ODER(FALSCH;A1=5)')).toBe(false)
    expect(check('=VERKETTEN(B2;" ";C2)')).toBe('Birnen 3')
    expect(check('=JAHR(DATUM(2026;13;1))')).toBe(2027)
    expect(check('=TAG(DATUM(2026;3;0))')).toBe(28)
    expect(check('=LINKS("Dulidan";3)')).toBe('Dul')
    expect(check('=REST(-7;3)')).toBe(2)
    expect(check('=SUM(A1:A2)')).toBe(12)
  })
})

describe('rewriting formulas', () => {
  it('moves relative references, keeps $ references', () => {
    expect(shiftFormula('=A1+$B$1+C$2+$D3', 2, 1)).toBe('=B3+$B$1+D$2+$D5')
    expect(shiftFormula('=SUMME(A1:A3)', 1, 0)).toBe('=SUMME(A2:A4)')
    expect(shiftFormula('=A1', -1, 0)).toBe('=#BEZUG!')
  })

  it('follows inserted and deleted rows', () => {
    expect(adjustForInsertDelete('=A1+A5', 'T', 'T', 'row', 2, 3)).toBe('=A1+A8')
    expect(adjustForInsertDelete('=SUMME(A2:A10)', 'T', 'T', 'row', 4, -2)).toBe('=SUMME(A2:A8)')
    expect(adjustForInsertDelete('=A5', 'T', 'T', 'row', 4, -1)).toBe('=#BEZUG!')
    expect(adjustForInsertDelete('=SUMME(A1:A10)', 'T', 'T', 'row', 0, -4)).toBe('=SUMME(A1:A6)')
    expect(adjustForInsertDelete('=B1', 'T', 'T', 'col', 0, 1)).toBe('=C1')
    expect(adjustForInsertDelete('=Andere!A5', 'T', 'T', 'row', 0, 1)).toBe('=Andere!A5')
    expect(adjustForInsertDelete('=T!A5', 'Andere', 'T', 'row', 0, 1)).toBe('=T!A6')
  })

  it('renames sheets and translates for Excel files', () => {
    expect(renameSheetInFormula('=Alt!A1+A1', 'Alt', 'Neues Blatt')).toBe("='Neues Blatt'!A1+A1")
    expect(translateFormula('=SUMME(A1:A3;2,5)', 'de', 'en')).toBe('=SUM(A1:A3,2.5)')
    expect(translateFormula('=IF(A1>1,ROUND(1.25,1),TRUE)', 'en', 'de')).toBe('=WENN(A1>1;RUNDEN(1,25;1);WAHR)')
  })
})

describe('workbook changes', () => {
  it('suggests formats from typed input', () => {
    let wb = newWorkbook()
    wb = setCells(wb, wb.sheets[0]!.id, [{ col: 0, row: 0, input: '7' }, { col: 0, row: 1, input: '=A1*2' }])
    expect(calculate(wb).value(wb.sheets[0]!.id, 0, 1)).toBe(14)
  })
})
