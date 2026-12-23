import { useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, Info, Briefcase, Feather, Sparkles } from 'lucide-react'
import { ask, BootAnimation, Button, DulidanMark, ModeChooser, NoticeArea, notify, type BootVariant, QuestionDialog } from '@dulidan/design-system'
import type { Mode } from '@dulidan/core'
import { FileButtons } from './components/FileButtons'
import { PrintLayout } from './components/PrintLayout'
import { de as t } from './i18n/de'
import { DrawPage } from './pages/DrawPage'
import { HelpPage } from './pages/HelpPage'
import { SettingsPage } from './pages/SettingsPage'
import { loadOpened, redo, restoreBackup, saveDoc, undo, useDoc } from './state/doc'
import { updateSettings, useSettings } from './state/settings'
import { setSelected } from './state/ui'

type Page = 'draw' | 'help' | 'settings'

const MODE_CARDS = [
  { mode: 'basic' as const, icon: <Feather />, name: t.modes.basic.name, text: t.modes.basic.text },
  { mode: 'expert' as const, icon: <Briefcase />, name: t.modes.expert.name, text: t.modes.expert.text },
  { mode: 'pro' as const, icon: <Sparkles />, name: t.modes.pro.name, text: t.modes.pro.text }
]

/**
 * Flow: start animation -> mode choice on the first start -> offer to restore
 * an unsaved drawing after a crash -> drawing, help, settings.
 */
export function App(): React.JSX.Element {
  const settings = useSettings()
  const { drawing } = useDoc()
  const [bootDone, setBootDone] = useState(false)
  const [page, setPage] = useState<Page>('draw')
  const [variant] = useState<BootVariant>(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || !settings.animations) return 'static'
    return settings.mode === 'basic' ? 'basic' : 'full'
  })

  useEffect(() => {
    document.title = t.app.name
    const off = window.vertex.file.onOpened((file) => {
      loadOpened(file)
      setSelected([])
      setPage('draw')
    })
    // Undo, redo and save work everywhere, except while typing in a field.
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select')
      if (key === 's') {
        event.preventDefault()
        void saveDoc(event.shiftKey)
      } else if (!typing && key === 'z' && !event.shiftKey) {
        event.preventDefault()
        undo()
      } else if (!typing && (key === 'y' || (key === 'z' && event.shiftKey))) {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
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
    { id: 'draw', label: t.nav.draw },
    { id: 'help', label: t.nav.help },
    { id: 'settings', label: t.nav.settings }
  ]

  return (
    <div className="vertex-shell">
      <nav className="vertex-nav vertex-no-print" aria-label={t.nav.menu}>
        <div className="vertex-brand">
          <DulidanMark size={30} tile title="" />
          <span>{t.app.name}</span>
        </div>
        {pages.map((item) => (
          <Button key={item.id} variant={page === item.id ? 'primary' : 'ghost'} aria-current={page === item.id ? 'page' : undefined} onClick={() => setPage(item.id)}>
            {item.label}
          </Button>
        ))}
        <FileButtons basic={settings.mode === 'basic'} onOpened={() => setPage('draw')} />
      </nav>
      <main className="vertex-main vertex-no-print">
        {page === 'draw' && <DrawPage basic={settings.mode === 'basic'} />}
        {page === 'help' && <HelpPage />}
        {page === 'settings' && <SettingsPage />}
      </main>
      {/* Always in the page, visible only when printing to PDF (see styles). */}
      <PrintLayout drawing={drawing} />
      {notices}
    </div>
  )
}

/** A file from a double click, or after a crash the backup of an unsaved drawing. */
async function startup(): Promise<void> {
  try {
    const launched = await window.vertex.file.launch()
    if (launched) {
      loadOpened(launched)
      return
    }
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.openError, 'error')
  }
  const backup = await window.vertex.recovery.load()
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
  else await window.vertex.recovery.discard()
}
