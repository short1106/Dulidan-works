import { useState } from 'react'
import { ask, Button, Dialog, notify, TextField } from '@dulidan/design-system'
import { addSheet, checkSheetName, moveSheet, removeSheet, renameSheet } from '../../../main/workbook'
import { de as t } from '../i18n/de'
import { bookStore, edit, selectSheet, useBook } from '../state/book'
import { setEditing } from '../state/selection'
import { finishEditing } from '../lib/actions'
import { selectionStore } from '../state/selection'

/** The sheets of the workbook as tabs below the table. */
export function SheetTabs({ basic }: { basic: boolean }): React.JSX.Element {
  const { workbook, sheetId } = useBook()
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const current = workbook.sheets.find((s) => s.id === sheetId)
  const problem = renaming ? checkSheetName(workbook, renaming.id, renaming.name) : null

  function choose(id: string): void {
    if (selectionStore.get().editing) finishEditing(null)
    setEditing(null)
    selectSheet(id)
    selectionStore.set({ active: { col: 0, row: 0 }, anchor: { col: 0, row: 0 }, editing: null })
  }

  async function remove(): Promise<void> {
    if (!current) return
    if (workbook.sheets.length <= 1) {
      notify(t.sheets.lastSheet, 'info')
      return
    }
    const answer = await ask({
      title: t.sheets.removeTitle,
      text: t.sheets.removeText(current.name),
      choices: [
        { value: 'ja', label: t.sheets.removeOk, variant: 'primary' },
        { value: 'nein', label: t.sheets.cancel, variant: 'ghost' }
      ],
      cancelValue: 'nein'
    })
    if (answer === 'ja') edit((wb) => removeSheet(wb, current.id))
  }

  return (
    <div className="grid-tabs">
      <div role="tablist" aria-label={t.sheets.label} className="grid-tablist">
        {workbook.sheets.map((sheet) => (
          <button
            key={sheet.id}
            role="tab"
            aria-selected={sheet.id === sheetId}
            className="grid-tab"
            onClick={() => choose(sheet.id)}
            onDoubleClick={() => !basic && setRenaming({ id: sheet.id, name: sheet.name })}
          >
            {sheet.name}
          </button>
        ))}
      </div>
      <Button
        onClick={() => {
          const { workbook: wb } = bookStore.get()
          const result = addSheet(wb)
          edit(() => result.workbook, result.sheet.id)
          selectionStore.set({ active: { col: 0, row: 0 }, anchor: { col: 0, row: 0 }, editing: null })
        }}
      >
        {t.sheets.add}
      </Button>
      {!basic && current && (
        <>
          <Button onClick={() => setRenaming({ id: current.id, name: current.name })}>{t.sheets.rename}</Button>
          <Button onClick={() => edit((wb) => moveSheet(wb, current.id, -1))} disabled={workbook.sheets[0]?.id === current.id}>
            {t.sheets.left}
          </Button>
          <Button onClick={() => edit((wb) => moveSheet(wb, current.id, 1))} disabled={workbook.sheets[workbook.sheets.length - 1]?.id === current.id}>
            {t.sheets.right}
          </Button>
          <Button onClick={() => void remove()}>{t.sheets.remove}</Button>
        </>
      )}
      <Dialog
        open={renaming !== null}
        title={t.sheets.renameTitle}
        onClose={() => setRenaming(null)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              {t.sheets.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={problem !== null}
              onClick={() => {
                if (!renaming || problem) return
                edit((wb) => renameSheet(wb, renaming.id, renaming.name))
                setRenaming(null)
              }}
            >
              {t.sheets.ok}
            </Button>
          </>
        }
      >
        {renaming && (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (problem) return
              edit((wb) => renameSheet(wb, renaming.id, renaming.name))
              setRenaming(null)
            }}
          >
            <TextField label={t.sheets.newName} value={renaming.name} autoFocus onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} />
            {problem && <p role="alert">{problem}</p>}
          </form>
        )}
      </Dialog>
    </div>
  )
}
