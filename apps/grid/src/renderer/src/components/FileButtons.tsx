import { useState } from 'react'
import { ask, Button } from '@dulidan/design-system'
import { de as t } from '../i18n/de'
import { exportCsv, exportXlsx, newBook, openBook, saveBook } from '../state/book'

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

/** New, open, save and export, in the side bar. */
export function FileButtons({ basic, onPdf, onOpened }: { basic: boolean; onPdf: (landscape: boolean) => Promise<void>; onOpened: () => void }): React.JSX.Element {
  const [landscape, setLandscape] = useState(false)
  return (
    <div className="grid-file" role="group" aria-labelledby="grid-file-title">
      <h2 id="grid-file-title" className="grid-file-title">
        {t.file.title}
      </h2>
      <Button onClick={() => void newBook(confirmDiscard).then((ok) => ok && onOpened())}>{t.file.new}</Button>
      <Button onClick={() => void openBook(confirmDiscard).then((ok) => ok && onOpened())}>{t.file.open}</Button>
      <Button variant="primary" onClick={() => void saveBook()} title="Strg+S">
        {t.file.save}
      </Button>
      {!basic && <Button onClick={() => void saveBook(true)}>{t.file.saveAs}</Button>}
      <Button onClick={() => void onPdf(landscape)}>{t.file.pdf}</Button>
      {!basic && (
        <>
          <label className="grid-check">
            <input type="checkbox" checked={landscape} onChange={(event) => setLandscape(event.target.checked)} />
            {t.file.landscape}
          </label>
          <Button onClick={() => void exportXlsx()}>{t.file.xlsx}</Button>
          <Button onClick={() => void exportCsv()}>{t.file.csv}</Button>
        </>
      )}
    </div>
  )
}
