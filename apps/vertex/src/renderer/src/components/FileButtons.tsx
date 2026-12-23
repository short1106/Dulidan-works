import { useState } from 'react'
import { ask, Button, Dialog } from '@dulidan/design-system'
import { newDrawing, PAGE_SIZES } from '../../../main/drawing'
import { de as t } from '../i18n/de'
import { exportPdf, exportPng, exportSvg } from '../lib/actions'
import { newDoc, openDoc, saveDoc } from '../state/doc'
import { setSelected, setZoom } from '../state/ui'

export async function confirmDiscard(): Promise<boolean> {
  return (
    (await ask({
      title: t.file.discardTitle,
      text: t.file.discardText,
      choices: [
        { value: 'ja', label: t.file.discardOk, variant: 'primary' },
        { value: 'nein', label: t.file.keep, variant: 'ghost' }
      ],
      cancelValue: 'nein'
    })) === 'ja'
  )
}

/** New (with page size), open, save and export, in the side bar. */
export function FileButtons({ basic, onOpened }: { basic: boolean; onOpened: () => void }): React.JSX.Element {
  const [choosing, setChoosing] = useState(false)
  const [size, setSize] = useState(PAGE_SIZES[0]!.id)
  const reset = (): void => {
    setSelected([])
    setZoom(null)
    onOpened()
  }
  return (
    <div className="vertex-file" role="group" aria-labelledby="vertex-file-title">
      <h2 id="vertex-file-title" className="vertex-file-title">
        {t.file.title}
      </h2>
      <Button onClick={() => setChoosing(true)}>{t.file.new}</Button>
      <Button onClick={() => void openDoc(confirmDiscard).then((ok) => ok && reset())}>{t.file.open}</Button>
      <Button variant="primary" onClick={() => void saveDoc()} title="Strg+S">
        {t.file.save}
      </Button>
      {!basic && <Button onClick={() => void saveDoc(true)}>{t.file.saveAs}</Button>}
      <Button onClick={() => void exportPdf()}>{t.file.pdf}</Button>
      <Button onClick={() => void exportPng()}>{t.file.png}</Button>
      {!basic && <Button onClick={() => void exportSvg()}>{t.file.svg}</Button>}
      <Dialog
        open={choosing}
        title={t.file.newTitle}
        onClose={() => setChoosing(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setChoosing(false)}>
              {t.file.cancel}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setChoosing(false)
                const page = PAGE_SIZES.find((p) => p.id === size) ?? PAGE_SIZES[0]!
                void newDoc(confirmDiscard, newDrawing(page)).then((ok) => ok && reset())
              }}
            >
              {t.file.create}
            </Button>
          </>
        }
      >
        <fieldset className="vx-sizes">
          <legend>{t.file.newText}</legend>
          {PAGE_SIZES.map((page) => (
            <label key={page.id} className="vx-check">
              <input type="radio" name="vx-size" value={page.id} checked={size === page.id} onChange={() => setSize(page.id)} />
              {page.label}
            </label>
          ))}
        </fieldset>
      </Dialog>
    </div>
  )
}
