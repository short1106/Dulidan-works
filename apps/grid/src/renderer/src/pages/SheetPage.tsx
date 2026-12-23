import { useEffect, useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowDownZA,
  Bold,
  Euro,
  Italic,
  Redo2,
  Sigma,
  Undo2
} from 'lucide-react'
import { Button, notify } from '@dulidan/design-system'
import { cellKey, parseCellKey, rectName } from '../../../main/engine/address'
import { formatGeneral } from '../../../main/engine/display'
import type { NumberFormat } from '../../../main/engine/input'
import { FILL_COLORS } from '../../../main/workbook'
import { GridView } from '../components/GridView'
import { SheetTabs } from '../components/SheetTabs'
import { de as t } from '../i18n/de'
import {
  autoSum,
  cancelEditing,
  changeDecimals,
  changeWidth,
  deleteCols,
  deleteRows,
  editText,
  fillDown,
  finishEditing,
  growQuietly,
  insertCols,
  insertRows,
  moveTo,
  setStyle,
  sort,
  toggleStyle
} from '../lib/actions'
import { calcOf, redo, saveBook, undo, useBook, useHistory } from '../state/book'
import { selectionStore, setEditing, useSelection, selectedRect } from '../state/selection'
import { useSettings } from '../state/settings'

const FORMATS: NumberFormat[] = ['standard', 'zahl', 'euro', 'prozent', 'datum', 'text']

export function SheetPage(): React.JSX.Element {
  const settings = useSettings()
  const basic = settings.mode === 'basic'
  const { workbook, sheetId, name, dirty } = useBook()
  const history = useHistory()
  const selection = useSelection()
  const sheet = workbook.sheets.find((s) => s.id === sheetId) ?? workbook.sheets[0]!
  const calc = calcOf(workbook)
  const { active, editing } = selection
  const rect = selectedRect(selection)
  const activeCell = sheet.cells[cellKey(active.col, active.row)]
  const [nameBox, setNameBox] = useState<string | null>(null)

  // Strg+S works everywhere on this page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (selectionStore.get().editing) finishEditing(null)
        void saveBook(event.shiftKey)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function onShortcut(event: React.KeyboardEvent): boolean {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return false
    switch (event.key.toLowerCase()) {
      case 'z':
        if (event.shiftKey) redo()
        else undo()
        return true
      case 'y':
        redo()
        return true
      case 'b':
        toggleStyle('bold')
        return true
      case 'i':
        toggleStyle('italic')
        return true
      case 'd':
        fillDown()
        return true
      case 'a':
        selectionStore.set((state) => ({ ...state, active: { col: 0, row: 0 }, anchor: { col: sheet.cols - 1, row: sheet.rows - 1 } }))
        return true
      default:
        return false
    }
  }

  // Status line: count, sum and average of the marked numbers.
  let count = 0
  let sum = 0
  const marked = (rect.bottom - rect.top + 1) * (rect.right - rect.left + 1)
  if (marked > 1 && marked <= 200000) {
    for (const key of Object.keys(sheet.cells)) {
      const pos = parseCellKey(key)
      if (!pos || pos.row < rect.top || pos.row > rect.bottom || pos.col < rect.left || pos.col > rect.right) continue
      const value = calc.value(sheet.id, pos.col, pos.row)
      if (typeof value === 'number') {
        count++
        sum += value
      }
    }
  }

  const barText = editing ? editing.text : editText(activeCell)
  const rowHeight = basic ? 40 : 28
  const fileName = name

  return (
    <section className="grid-page" aria-label={t.nav.sheet}>
      <div className="grid-toolbar" role="toolbar" aria-label="Bearbeiten">
        <h1 className="grid-title">
          {fileName} {dirty && <span className="grid-muted">· {t.file.unsaved}</span>}
        </h1>
        <Button onClick={undo} disabled={!history.canUndo} title="Strg+Z">
          <Undo2 aria-hidden="true" /> {t.edit.undo}
        </Button>
        <Button onClick={redo} disabled={!history.canRedo} title="Strg+Y">
          <Redo2 aria-hidden="true" /> {t.edit.redo}
        </Button>
        <Button onClick={autoSum} title={t.edit.sumHint}>
          <Sigma aria-hidden="true" /> {t.edit.sum}
        </Button>
        <Button aria-pressed={!!activeCell?.style?.bold} onClick={() => toggleStyle('bold')} title="Strg+B">
          <Bold aria-hidden="true" /> {t.edit.bold}
        </Button>
        {basic ? (
          <Button aria-pressed={activeCell?.style?.format === 'euro'} onClick={() => setStyle({ format: activeCell?.style?.format === 'euro' ? undefined : 'euro' })}>
            <Euro aria-hidden="true" /> {t.edit.euro}
          </Button>
        ) : (
          <>
            <Button aria-pressed={!!activeCell?.style?.italic} onClick={() => toggleStyle('italic')} title="Strg+I">
              <Italic aria-hidden="true" /> {t.edit.italic}
            </Button>
            <Button aria-pressed={activeCell?.style?.align === 'left'} onClick={() => setStyle({ align: 'left' })} aria-label={t.edit.alignLeft} title={t.edit.alignLeft}>
              <AlignLeft aria-hidden="true" />
            </Button>
            <Button aria-pressed={activeCell?.style?.align === 'center'} onClick={() => setStyle({ align: 'center' })} aria-label={t.edit.alignCenter} title={t.edit.alignCenter}>
              <AlignCenter aria-hidden="true" />
            </Button>
            <Button aria-pressed={activeCell?.style?.align === 'right'} onClick={() => setStyle({ align: 'right' })} aria-label={t.edit.alignRight} title={t.edit.alignRight}>
              <AlignRight aria-hidden="true" />
            </Button>
            <label className="grid-select">
              {t.edit.format}
              <select
                value={activeCell?.style?.format ?? 'standard'}
                onChange={(event) => {
                  const format = event.target.value as NumberFormat
                  setStyle({ format: format === 'standard' ? undefined : format, decimals: undefined })
                }}
              >
                {FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {t.edit.formats[format]}
                  </option>
                ))}
              </select>
            </label>
            <Button onClick={() => changeDecimals(1)} aria-label={t.edit.moreDecimals} title={t.edit.moreDecimals}>
              ,0+
            </Button>
            <Button onClick={() => changeDecimals(-1)} aria-label={t.edit.lessDecimals} title={t.edit.lessDecimals}>
              ,0−
            </Button>
            <fieldset className="grid-fills">
              <legend className="grid-sr">{t.edit.fill}</legend>
              <button type="button" className="grid-fill grid-fill-none" aria-label={t.edit.fillNone} title={t.edit.fillNone} onClick={() => setStyle({ fill: undefined })} />
              {FILL_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className="grid-fill"
                  style={{ background: color }}
                  aria-label={t.edit.fillName(color)}
                  title={t.edit.fill}
                  aria-pressed={activeCell?.style?.fill === color}
                  onClick={() => setStyle({ fill: color })}
                />
              ))}
            </fieldset>
            <Button onClick={() => setStyle(null)}>{t.edit.clearFormat}</Button>
          </>
        )}
      </div>

      {!basic && (
        <div className="grid-toolbar" role="toolbar" aria-label="Zeilen und Spalten">
          <Button onClick={insertRows}>{t.edit.insertRow}</Button>
          <Button onClick={deleteRows}>{t.edit.deleteRow}</Button>
          <Button onClick={insertCols}>{t.edit.insertCol}</Button>
          <Button onClick={deleteCols}>{t.edit.deleteCol}</Button>
          <Button onClick={() => sort(true)} title={t.edit.sortHint}>
            <ArrowDownAZ aria-hidden="true" /> {t.edit.sortUp}
          </Button>
          <Button onClick={() => sort(false)} title={t.edit.sortHint}>
            <ArrowDownZA aria-hidden="true" /> {t.edit.sortDown}
          </Button>
          <Button onClick={fillDown} title="Strg+D">
            {t.edit.fillDown}
          </Button>
          <Button onClick={() => changeWidth(20)}>{t.edit.wider}</Button>
          <Button onClick={() => changeWidth(-20)}>{t.edit.narrower}</Button>
        </div>
      )}

      <div className="grid-bar">
        <label className="grid-sr" htmlFor="grid-name-box">
          {t.edit.cellName}
        </label>
        <input
          id="grid-name-box"
          className="grid-name-box"
          value={nameBox ?? rectName(rect)}
          onFocus={() => setNameBox(rectName(rect))}
          onChange={(event) => setNameBox(event.target.value)}
          onBlur={() => setNameBox(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              const target = parseCellKey((nameBox ?? '').trim().split(':')[0] ?? '')
              if (target) {
                setNameBox(null)
                moveTo(target)
                ;(document.querySelector('.grid-table') as HTMLElement | null)?.focus()
              } else notify(t.edit.formulaHint, 'info')
            } else if (event.key === 'Escape') {
              setNameBox(null)
              ;(document.querySelector('.grid-table') as HTMLElement | null)?.focus()
            }
          }}
        />
        <span className="grid-fx" aria-hidden="true">
          fx
        </span>
        <input
          className="grid-bar-input"
          aria-label={t.edit.formulaBar}
          placeholder={t.edit.formulaHint}
          value={barText}
          spellCheck={false}
          onFocus={() => {
            if (!selectionStore.get().editing) setEditing({ text: editText(activeCell), where: 'bar', cell: active })
            else setEditing({ ...selectionStore.get().editing!, where: 'bar' })
          }}
          onChange={(event) => {
            const current = selectionStore.get().editing
            setEditing({ text: event.target.value, where: 'bar', cell: current?.cell ?? active })
          }}
          onBlur={(event) => {
            if (event.relatedTarget && (event.relatedTarget as HTMLElement).classList.contains('grid-cell-input')) return
            if (selectionStore.get().editing?.where === 'bar') finishEditing(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              finishEditing({ dRow: 1, dCol: 0 })
            } else if (event.key === 'Escape') {
              event.preventDefault()
              cancelEditing()
            } else if (event.key === 'Tab') {
              event.preventDefault()
              finishEditing({ dRow: 0, dCol: 1 })
            }
          }}
        />
      </div>

      <GridView sheet={sheet} calc={calc} rowHeight={rowHeight} onShortcut={onShortcut} />

      <div className="grid-footer">
        <SheetTabs basic={basic} />
        <Button onClick={() => growQuietly(sheet.rows + 100, sheet.cols)}>{t.edit.moreRows}</Button>
        <span className="grid-status" aria-live="polite">
          {count > 0 ? t.grid.status(count, formatGeneral(sum), formatGeneral(sum / count)) : marked > 1 ? t.grid.selected(marked) : ''}
        </span>
      </div>
    </section>
  )
}
