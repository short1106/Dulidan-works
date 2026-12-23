import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cellKey, colName, type CellPos } from '../../../main/engine/address'
import type { Calculator } from '../../../main/engine/calc'
import { defaultAlign, formatValue } from '../../../main/engine/display'
import { isError } from '../../../main/engine/values'
import { colWidth, usedSize, type Sheet } from '../../../main/workbook'
import { de as t } from '../i18n/de'
import {
  cancelEditing,
  clearSelection,
  copySelection,
  cutSelection,
  editText,
  finishEditing,
  moveTo,
  pasteText,
  resizeColumn
} from '../lib/actions'
import { select, selectedRect, selectionStore, setEditing, useSelection, wantsReference, type Editing } from '../state/selection'

const ROW_HEADER_WIDTH = 56

interface Props {
  sheet: Sheet
  calc: Calculator
  rowHeight: number
  /** Called for shortcuts the page handles (Strg+Z, Strg+B ...). Returns true when handled. */
  onShortcut: (event: React.KeyboardEvent) => boolean
}

/**
 * The table itself. Only the rows on screen are drawn, so big tables stay fast.
 * Keyboard: arrows, Enter, Tab, F2, Delete; typing starts a new entry.
 */
export function GridView({ sheet, calc, rowHeight, onShortcut }: Props): React.JSX.Element {
  const { active, anchor, editing } = useSelection()
  const scrollRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewHeight, setViewHeight] = useState(600)
  const [liveWidth, setLiveWidth] = useState<{ col: number; width: number } | null>(null)
  const dragging = useRef(false)

  const widths = Array.from({ length: sheet.cols }, (_, col) => (liveWidth?.col === col ? liveWidth.width : colWidth(sheet, col)))
  const rect = selectedRect({ active, anchor, editing })

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setViewHeight(element.clientHeight))
    observer.observe(element)
    setViewHeight(element.clientHeight)
    return () => observer.disconnect()
  }, [])

  // Keep the active cell on screen.
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    // Rows start below the sticky header row; leave room for the scroll bar at the bottom.
    const top = (active.row + 1) * rowHeight
    const bottom = top + rowHeight
    if (top - rowHeight < element.scrollTop) element.scrollTop = top - rowHeight
    else if (bottom + 6 > element.scrollTop + element.clientHeight) element.scrollTop = bottom - element.clientHeight + 8
    let left = ROW_HEADER_WIDTH
    for (let col = 0; col < active.col; col++) left += widths[col]!
    const right = left + widths[active.col]!
    if (left - ROW_HEADER_WIDTH < element.scrollLeft) element.scrollLeft = left - ROW_HEADER_WIDTH
    else if (right > element.scrollLeft + element.clientWidth) element.scrollLeft = right - element.clientWidth + 4
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.col, active.row, rowHeight])

  // After typing, the keyboard goes back to the table.
  useEffect(() => {
    if (!editing) {
      const focused = document.activeElement
      if (!focused || focused === document.body || scrollRef.current?.contains(focused)) tableRef.current?.focus({ preventScroll: true })
    }
  }, [editing])

  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 5)
  const last = Math.min(sheet.rows - 1, first + Math.ceil(viewHeight / rowHeight) + 10)

  const startEditing = useCallback((text: string, pos: CellPos) => setEditing({ text, where: 'cell', cell: pos }), [])

  function onKeyDown(event: React.KeyboardEvent<HTMLTableElement>): void {
    if (event.target !== tableRef.current) return
    if (onShortcut(event)) {
      event.preventDefault()
      return
    }
    const ctrl = event.ctrlKey || event.metaKey
    const page = Math.max(1, Math.floor(viewHeight / rowHeight) - 2)
    const used = usedSize(sheet)
    const moves: Record<string, () => CellPos> = {
      ArrowUp: () => ({ col: active.col, row: ctrl ? 0 : active.row - 1 }),
      ArrowDown: () => ({ col: active.col, row: ctrl ? Math.max(0, used.rows - 1) : active.row + 1 }),
      ArrowLeft: () => ({ col: ctrl ? 0 : active.col - 1, row: active.row }),
      ArrowRight: () => ({ col: ctrl ? Math.max(0, used.cols - 1) : active.col + 1, row: active.row }),
      PageUp: () => ({ col: active.col, row: active.row - page }),
      PageDown: () => ({ col: active.col, row: active.row + page }),
      Home: () => ({ col: 0, row: ctrl ? 0 : active.row }),
      End: () => ({ col: Math.max(0, used.cols - 1), row: ctrl ? Math.max(0, used.rows - 1) : active.row })
    }
    const move = moves[event.key]
    if (move) {
      event.preventDefault()
      moveTo(move(), event.shiftKey)
      return
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      const down = event.key === 'Enter'
      const back = event.shiftKey
      moveTo(down ? { col: active.col, row: active.row + (back ? -1 : 1) } : { col: active.col + (back ? -1 : 1), row: active.row })
      return
    }
    if (event.key === 'F2') {
      event.preventDefault()
      startEditing(editText(sheet.cells[cellKey(active.col, active.row)]), active)
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      clearSelection()
      return
    }
    if (event.key.length === 1 && !ctrl && !event.altKey) {
      event.preventDefault()
      select(active)
      startEditing(event.key, active)
    }
  }

  function cellFromEvent(event: React.MouseEvent): CellPos | null {
    const cell = (event.target as HTMLElement).closest('td[data-col]') as HTMLElement | null
    if (!cell) return null
    return { col: Number(cell.dataset['col']), row: Number(cell.dataset['row']) }
  }

  function onMouseDown(event: React.MouseEvent): void {
    if (event.button !== 0) return
    const pos = cellFromEvent(event)
    if (!pos) return
    const current = selectionStore.get().editing
    if (current && wantsReference(current.text)) {
      // Point mode: a click puts the cell name into the formula.
      event.preventDefault()
      setEditing({ ...current, text: current.text + cellKey(pos.col, pos.row) })
      return
    }
    if (current) finishEditing(null)
    event.preventDefault()
    tableRef.current?.focus({ preventScroll: true })
    select(pos, event.shiftKey)
    dragging.current = true
    const stop = (): void => {
      dragging.current = false
      window.removeEventListener('mouseup', stop)
    }
    window.addEventListener('mouseup', stop)
  }

  function onMouseOver(event: React.MouseEvent): void {
    if (!dragging.current) return
    const pos = cellFromEvent(event)
    if (pos) select(pos, true)
  }

  function onDoubleClick(event: React.MouseEvent): void {
    const pos = cellFromEvent(event)
    if (!pos) return
    startEditing(editText(sheet.cells[cellKey(pos.col, pos.row)]), pos)
  }

  function selectColumn(col: number, extend: boolean): void {
    const state = selectionStore.get()
    const anchorCol = extend ? state.anchor.col : col
    selectionStore.set({ ...state, editing: null, active: { col, row: 0 }, anchor: { col: anchorCol, row: sheet.rows - 1 } })
    tableRef.current?.focus({ preventScroll: true })
  }

  function selectRow(row: number, extend: boolean): void {
    const state = selectionStore.get()
    const anchorRow = extend ? state.anchor.row : row
    selectionStore.set({ ...state, editing: null, active: { col: 0, row }, anchor: { col: sheet.cols - 1, row: anchorRow } })
    tableRef.current?.focus({ preventScroll: true })
  }

  function startResize(event: React.MouseEvent, col: number): void {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const startWidth = colWidth(sheet, col)
    let width = startWidth
    const onMove = (move: MouseEvent): void => {
      width = Math.min(600, Math.max(40, startWidth + move.clientX - startX))
      setLiveWidth({ col, width })
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      setLiveWidth(null)
      if (width !== startWidth) resizeColumn(col, width)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const totalWidth = ROW_HEADER_WIDTH + widths.reduce((a, b) => a + b, 0)
  const rows: React.JSX.Element[] = []
  for (let row = first; row <= last; row++) {
    const inRect = row >= rect.top && row <= rect.bottom
    rows.push(
      <GridRow
        key={row}
        row={row}
        sheet={sheet}
        calc={calc}
        cols={sheet.cols}
        selLeft={inRect ? rect.left : -1}
        selRight={inRect ? rect.right : -1}
        activeCol={active.row === row ? active.col : -1}
        editing={editing && editing.where === 'cell' && editing.cell.row === row ? editing : null}
        height={rowHeight}
        onRowHeader={selectRow}
      />
    )
  }

  return (
    <div className="grid-scroll" ref={scrollRef} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
      <table
        ref={tableRef}
        className="grid-table"
        role="grid"
        aria-label={t.grid.label}
        aria-rowcount={sheet.rows + 1}
        aria-colcount={sheet.cols + 1}
        aria-multiselectable="true"
        aria-activedescendant={`cell-${active.col}-${active.row}`}
        tabIndex={0}
        style={{ width: totalWidth }}
        onKeyDown={onKeyDown}
        onMouseDown={onMouseDown}
        onMouseOver={onMouseOver}
        onDoubleClick={onDoubleClick}
        onCopy={(event) => {
          if (editing) return
          event.preventDefault()
          copySelection(event.clipboardData)
        }}
        onCut={(event) => {
          if (editing) return
          event.preventDefault()
          cutSelection(event.clipboardData)
        }}
        onPaste={(event) => {
          if (editing) return
          event.preventDefault()
          pasteText(event.clipboardData.getData('text/plain'))
        }}
      >
        <colgroup>
          <col style={{ width: ROW_HEADER_WIDTH }} />
          {widths.map((width, col) => (
            <col key={col} style={{ width }} />
          ))}
        </colgroup>
        <thead>
          <tr role="row" aria-rowindex={1} style={{ height: rowHeight }}>
            <th className="grid-corner" role="columnheader" aria-colindex={1} onMouseDown={(event) => {
              event.preventDefault()
              selectionStore.set((state) => ({ ...state, editing: null, active: { col: 0, row: 0 }, anchor: { col: sheet.cols - 1, row: sheet.rows - 1 } }))
              tableRef.current?.focus({ preventScroll: true })
            }} />
            {widths.map((_, col) => (
              <th
                key={col}
                role="columnheader"
                aria-colindex={col + 2}
                aria-label={t.grid.column(colName(col))}
                className={col >= rect.left && col <= rect.right ? 'grid-col-head is-marked' : 'grid-col-head'}
                onMouseDown={(event) => {
                  event.preventDefault()
                  selectColumn(col, event.shiftKey)
                }}
              >
                {colName(col)}
                <span className="grid-resize" aria-hidden="true" title={t.grid.resize(colName(col))} onMouseDown={(event) => startResize(event, col)} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {first > 0 && <tr aria-hidden="true" style={{ height: first * rowHeight }} />}
          {rows}
          {last < sheet.rows - 1 && <tr aria-hidden="true" style={{ height: (sheet.rows - 1 - last) * rowHeight }} />}
        </tbody>
      </table>
    </div>
  )
}

interface RowProps {
  row: number
  sheet: Sheet
  calc: Calculator
  cols: number
  selLeft: number
  selRight: number
  activeCol: number
  editing: Editing | null
  height: number
  onRowHeader: (row: number, extend: boolean) => void
}

const GridRow = memo(function GridRow({ row, sheet, calc, cols, selLeft, selRight, activeCol, editing, height, onRowHeader }: RowProps): React.JSX.Element {
  const cells: React.JSX.Element[] = []
  for (let col = 0; col < cols; col++) {
    const cell = sheet.cells[cellKey(col, row)]
    const isActive = col === activeCol
    const isMarked = col >= selLeft && col <= selRight
    const isEditing = editing !== null && editing.cell.col === col
    const value = cell ? calc.value(sheet.id, col, row) : null
    const text = cell ? formatValue(value, { format: cell.style?.format, decimals: cell.style?.decimals }) : ''
    const align = cell?.style?.align ?? (cell?.style?.format === 'text' ? 'left' : defaultAlign(value))
    // Long text may run into the next cell when that one is empty.
    const spill = typeof value === 'string' && align === 'left' && text.length > 0 && !sheet.cells[cellKey(col + 1, row)]
    let className = 'grid-cell'
    if (isMarked) className += ' is-marked'
    if (isActive) className += ' is-active'
    if (spill) className += ' can-spill'
    if (isError(value)) className += ' is-error'
    cells.push(
      <td
        key={col}
        id={`cell-${col}-${row}`}
        role="gridcell"
        aria-colindex={col + 2}
        aria-selected={isMarked}
        data-col={col}
        data-row={row}
        className={className}
        title={isError(value) ? t.grid.error(value.error) : undefined}
        style={{
          textAlign: align,
          fontWeight: cell?.style?.bold ? 700 : undefined,
          fontStyle: cell?.style?.italic ? 'italic' : undefined,
          background: cell?.style?.fill
        }}
      >
        {isEditing ? <CellInput editing={editing} /> : spill ? <span className="grid-spill">{text}</span> : text}
      </td>
    )
  }
  return (
    <tr role="row" aria-rowindex={row + 2} style={{ height }}>
      <th
        role="rowheader"
        aria-colindex={1}
        className={selLeft >= 0 ? 'grid-row-head is-marked' : 'grid-row-head'}
        onMouseDown={(event) => {
          event.preventDefault()
          onRowHeader(row, event.shiftKey)
        }}
      >
        {row + 1}
      </th>
      {cells}
    </tr>
  )
})

function CellInput({ editing }: { editing: Editing }): React.JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = ref.current
    if (!input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])
  // Keep the cursor at the end when a cell name was clicked into the formula.
  useEffect(() => {
    const input = ref.current
    if (input && document.activeElement === input) input.setSelectionRange(input.value.length, input.value.length)
  }, [editing.text])
  return (
    <input
      ref={ref}
      className="grid-cell-input"
      aria-label={`${t.edit.cellName} ${cellKey(editing.cell.col, editing.cell.row)}`}
      value={editing.text}
      spellCheck={false}
      onChange={(event) => setEditing({ ...editing, text: event.target.value })}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') {
          event.preventDefault()
          finishEditing({ dRow: event.shiftKey ? -1 : 1, dCol: 0 })
        } else if (event.key === 'Tab') {
          event.preventDefault()
          finishEditing({ dRow: 0, dCol: event.shiftKey ? -1 : 1 })
        } else if (event.key === 'Escape') {
          event.preventDefault()
          cancelEditing()
        }
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as HTMLElement | null
        if (next?.classList.contains('grid-bar-input')) {
          setEditing({ ...editing, where: 'bar' })
          return
        }
        if (selectionStore.get().editing) finishEditing(null)
      }}
    />
  )
}
