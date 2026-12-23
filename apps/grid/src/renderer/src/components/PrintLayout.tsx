import { cellKey } from '../../../main/engine/address'
import type { Calculator } from '../../../main/engine/calc'
import { defaultAlign, formatValue } from '../../../main/engine/display'
import { colWidth, usedSize, type Sheet } from '../../../main/workbook'

/** The used part of the sheet as a plain table. Visible only when printing to PDF. */
export function PrintLayout({ sheet, calc }: { sheet: Sheet; calc: Calculator }): React.JSX.Element {
  const used = usedSize(sheet)
  const rows: React.JSX.Element[] = []
  for (let row = 0; row < used.rows; row++) {
    const cells: React.JSX.Element[] = []
    for (let col = 0; col < used.cols; col++) {
      const cell = sheet.cells[cellKey(col, row)]
      const value = cell ? calc.value(sheet.id, col, row) : null
      cells.push(
        <td
          key={col}
          style={{
            textAlign: cell?.style?.align ?? defaultAlign(value),
            fontWeight: cell?.style?.bold ? 700 : undefined,
            fontStyle: cell?.style?.italic ? 'italic' : undefined,
            background: cell?.style?.fill
          }}
        >
          {cell ? formatValue(value, { format: cell.style?.format, decimals: cell.style?.decimals }) : ''}
        </td>
      )
    }
    rows.push(<tr key={row}>{cells}</tr>)
  }
  return (
    <div className="grid-print" aria-hidden="true">
      <h1>{sheet.name}</h1>
      <table>
        <colgroup>
          {Array.from({ length: used.cols }, (_, col) => (
            <col key={col} style={{ width: colWidth(sheet, col) }} />
          ))}
        </colgroup>
        <tbody>{rows}</tbody>
      </table>
    </div>
  )
}
