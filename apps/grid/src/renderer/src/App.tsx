import { useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, Info, Briefcase, Feather, Sparkles } from 'lucide-react'
import { ask, BootAnimation, Button, DulidanMark, ModeChooser, NoticeArea, notify, type BootVariant, QuestionDialog } from '@dulidan/design-system'
import type { Mode } from '@dulidan/core'
import { FileButtons } from './components/FileButtons'
import { PrintLayout } from './components/PrintLayout'
import { de as t } from './i18n/de'
import { finishEditing } from './lib/actions'
import { HelpPage } from './pages/HelpPage'
import { SettingsPage } from './pages/SettingsPage'
import { SheetPage } from './pages/SheetPage'
import { bookStore, calcOf, loadOpened, restoreBackup, useBook } from './state/book'
import { selectionStore } from './state/selection'
import { updateSettings, useSettings } from './state/settings'

type Page = 'sheet' | 'help' | 'settings'

const MODE_CARDS = [
  { mode: 'basic' as const, icon: <Feather />, name: t.modes.basic.name, text: t.modes.basic.text },
  { mode: 'expert' as const, icon: <Briefcase />, name: t.modes.expert.name, text: t.modes.expert.text },
  { mode: 'pro' as const, icon: <Sparkles />, name: t.modes.pro.name, text: t.modes.pro.text }
]

/**
 * Flow: start animation -> mode choice on the first start -> offer to restore
 * an unsaved table after a crash -> table, formula help, settings.
 */
export function App(): React.JSX.Element {
  const settings = useSettings()
  const { workbook, sheetId } = useBook()
  const [bootDone, setBootDone] = useState(false)
  const [page, setPage] = useState<Page>('sheet')
  const [variant] = useState<BootVariant>(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || !settings.animations) return 'static'
    return settings.mode === 'basic' ? 'basic' : 'full'
  })

  useEffect(() => {
    document.title = t.app.name
    return window.grid.file.onOpened((file) => {
      loadOpened(file)
      setPage('sheet')
    })
  }, [])

  useEffect(() => {
    if (bootDone) void startup()
  }, [bootDone])

  const notices = (
    <>
      <NoticeArea icons={{ info: <Info />, success: <CircleCheck />, error: <CircleAlert /> }} closeLabel={t.notices.close} />
      <QuestionDialog />
    </>
  )

  if (!bootDone) {
    return <BootAnimation programName={t.app.name} variant={variant} pace="quick" skipHint={t.app.skipHint} onDone={() => setBootDone(true)} />
  }

  if (settings.mode === null) {
    return (
      <>
        <ModeChooser
          title={t.modes.chooserTitle}
          text={t.modes.chooserText}
          chooseLabel={t.modes.choose}
          cards={MODE_CARDS}
          logo={<DulidanMark size={56} tile title="" />}
          onChoose={(mode: Mode) => void updateSettings({ mode })}
        />
        {notices}
      </>
    )
  }

  const pages: Array<{ id: Page; label: string }> = [
    { id: 'sheet', label: t.nav.sheet },
    { id: 'help', label: t.nav.help },
    { id: 'settings', label: t.nav.settings }
  ]
  const sheet = workbook.sheets.find((s) => s.id === sheetId) ?? workbook.sheets[0]!

  return (
    <div className="grid-shell">
      <nav className="grid-nav grid-no-print" aria-label={t.nav.menu}>
        <div className="grid-brand">
          <DulidanMark size={30} tile title="" />
          <span>{t.app.name}</span>
        </div>
        {pages.map((item) => (
          <Button key={item.id} variant={page === item.id ? 'primary' : 'ghost'} aria-current={page === item.id ? 'page' : undefined} onClick={() => setPage(item.id)}>
            {item.label}
          </Button>
        ))}
        <FileButtons basic={settings.mode === 'basic'} onPdf={exportPdf} onOpened={() => setPage('sheet')} />
      </nav>
      <main className="grid-main grid-no-print">
        {page === 'sheet' && <SheetPage />}
        {page === 'help' && <HelpPage />}
        {page === 'settings' && <SettingsPage />}
      </main>
      {/* Always in the page, visible only when printing to PDF (see styles). */}
      <PrintLayout sheet={sheet} calc={calcOf(workbook)} />
      {notices}
    </div>
  )
}

async function exportPdf(landscape: boolean): Promise<void> {
  if (selectionStore.get().editing) finishEditing(null)
  const { name, workbook, sheetId } = bookStore.get()
  const sheet = workbook.sheets.find((s) => s.id === sheetId)
  const base = name.replace(/\.(grid|xlsx|csv)$/i, '')
  try {
    const path = await window.grid.pdf.export(workbook.sheets.length > 1 && sheet ? `${base} - ${sheet.name}` : base, landscape)
    if (path) notify(t.file.pdfSaved, 'success')
  } catch (error) {
    notify(error instanceof Error ? error.message : t.notices.error, 'error')
  }
}

/** A file from a double click, or after a crash the backup of an unsaved table. */
async function startup(): Promise<void> {
  try {
    const launched = await window.grid.file.launch()
    if (launched) {
      loadOpened(launched)
      return
    }
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.openError, 'error')
  }
  const backup = await window.grid.recovery.load()
  if (!backup) return
  const restore = await ask({
    title: t.file.recoveryTitle,
    text: t.file.recoveryText,
    choices: [
      { value: 'ja', label: t.file.recoveryOk, variant: 'primary' },
      { value: 'nein', label: t.file.recoveryNo, variant: 'ghost' }
    ],
    cancelValue: 'nein'
  })
  if (restore === 'ja') restoreBackup(backup)
  else await window.grid.recovery.discard()
}
