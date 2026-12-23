import { readFile, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { normalizeSettings, type Settings } from '@dulidan/core'
import { JsonFile, atomicWriteFile } from '@dulidan/core/node'
import { renderPdf, startAutoUpdate } from '@dulidan/core/electron'
import { IPC, type OpenedFile } from '../shared/api'
import { sheetFromCsv, sheetToCsv } from './csv'
import { calculate, normalizeWorkbook, parseFile, serializeFile, type Workbook } from './workbook'
import { readXlsx, writeXlsx } from './xlsx'

// Tests and the "wie neu" start use their own folder, so real data stays untouched.
if (process.env['GRID_USER_DATA']) app.setPath('userData', process.env['GRID_USER_DATA'])

const devServerUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined
const OPEN_FILTERS = [
  { name: 'Tabellen (Grid, Excel, CSV)', extensions: ['grid', 'xlsx', 'csv'] },
  { name: 'Grid-Tabelle', extensions: ['grid'] },
  { name: 'Excel-Tabelle', extensions: ['xlsx'] },
  { name: 'CSV-Datei', extensions: ['csv'] }
]
const OPENABLE = ['.grid', '.xlsx', '.csv']
/** Bigger files are refused, so a wrong file cannot freeze the program. */
const MAX_FILE_BYTES = 100 * 1024 * 1024

let mainWindow: BrowserWindow | null = null
let launchFile: string | null = findFileArgument(process.argv)

function findFileArgument(argv: readonly string[]): string | null {
  return argv.slice(1).find((arg) => !arg.startsWith('-') && OPENABLE.includes(extname(arg).toLowerCase())) ?? null
}

function safeName(name: string, fallback: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').trim() || fallback
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    title: 'Dulidan Grid',
    show: false,
    backgroundColor: '#0b0614',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window.on('ready-to-show', () => window.show())
  if (devServerUrl) void window.loadURL(devServerUrl)
  else void window.loadFile(join(__dirname, '../renderer/index.html'))
  return window
}

/** Crash backup: a copy of the unsaved workbook, removed again after a normal save. */
function recoveryPath(): string {
  return join(app.getPath('userData'), 'recovery.grid')
}

async function readAny(path: string): Promise<OpenedFile> {
  const info = await stat(path)
  if (info.size > MAX_FILE_BYTES) throw new Error('Die Datei ist zu groß (höchstens 100 MB).')
  const name = basename(path)
  const ext = extname(path).toLowerCase()
  if (ext === '.xlsx') return { workbook: readXlsx(new Uint8Array(await readFile(path))), path: null, name, kind: 'xlsx' }
  if (ext === '.csv') {
    const bytes = await readFile(path)
    // CSV from older programs is often Windows-1252 instead of UTF-8.
    let text = new TextDecoder('utf-8').decode(bytes)
    if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(bytes)
    const sheet = sheetFromCsv(text, safeName(basename(path, extname(path)), 'Tabelle1').slice(0, 31).replace(/[[\]!']/g, ''))
    return { workbook: normalizeWorkbook({ sheets: [sheet] }), path: null, name, kind: 'csv' }
  }
  return { workbook: parseFile(await readFile(path, 'utf8')), path, name, kind: 'grid' }
}

function registerIpc(settingsFile: JsonFile<Settings>): void {
  ipcMain.handle(IPC.appInfo, () => ({ name: 'Dulidan Grid', version: app.getVersion() }))
  ipcMain.handle(IPC.settingsGet, () => settingsFile.get())
  ipcMain.handle(IPC.settingsUpdate, (_event, patch: Partial<Settings>) => settingsFile.update(patch))

  ipcMain.handle(IPC.fileOpen, async (event): Promise<OpenedFile | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showOpenDialog(window, { title: 'Tabelle öffnen', filters: OPEN_FILTERS, properties: ['openFile'] })
    if (result.canceled || !result.filePaths[0]) return null
    return readAny(result.filePaths[0])
  })

  ipcMain.handle(IPC.fileLaunch, async (): Promise<OpenedFile | null> => {
    const path = launchFile
    launchFile = null
    return path ? readAny(path) : null
  })

  ipcMain.handle(IPC.fileSave, async (event, workbook: Workbook, path: string | null, suggestedName: string): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    let target = path
    if (!target) {
      if (!window) return null
      const result = await dialog.showSaveDialog(window, {
        title: 'Tabelle speichern',
        defaultPath: `${safeName(suggestedName, 'Tabelle')}.grid`,
        filters: [{ name: 'Grid-Tabelle', extensions: ['grid'] }]
      })
      if (result.canceled || !result.filePath) return null
      target = result.filePath.toLowerCase().endsWith('.grid') ? result.filePath : `${result.filePath}.grid`
    }
    await atomicWriteFile(target, serializeFile(normalizeWorkbook(workbook)))
    await rm(recoveryPath(), { force: true })
    return target
  })

  ipcMain.handle(IPC.fileExportXlsx, async (event, workbook: Workbook, suggestedName: string): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showSaveDialog(window, {
      title: 'Als Excel-Datei speichern',
      defaultPath: `${safeName(suggestedName, 'Tabelle')}.xlsx`,
      filters: [{ name: 'Excel-Tabelle', extensions: ['xlsx'] }]
    })
    if (result.canceled || !result.filePath) return null
    const target = result.filePath.toLowerCase().endsWith('.xlsx') ? result.filePath : `${result.filePath}.xlsx`
    const clean = normalizeWorkbook(workbook)
    await atomicWriteFile(target, writeXlsx(clean, calculate(clean)))
    return target
  })

  ipcMain.handle(IPC.fileExportCsv, async (event, workbook: Workbook, sheetId: string, suggestedName: string): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const clean = normalizeWorkbook(workbook)
    const sheet = clean.sheets.find((s) => s.id === sheetId) ?? clean.sheets[0]!
    const result = await dialog.showSaveDialog(window, {
      title: 'Als CSV speichern',
      defaultPath: `${safeName(suggestedName, 'Tabelle')}.csv`,
      filters: [{ name: 'CSV-Datei', extensions: ['csv'] }]
    })
    if (result.canceled || !result.filePath) return null
    const target = result.filePath.toLowerCase().endsWith('.csv') ? result.filePath : `${result.filePath}.csv`
    await atomicWriteFile(target, sheetToCsv(sheet, calculate(clean)))
    return target
  })

  ipcMain.handle(IPC.recoverySave, (_event, workbook: Workbook) => atomicWriteFile(recoveryPath(), serializeFile(normalizeWorkbook(workbook))))
  ipcMain.handle(IPC.recoveryLoad, async (): Promise<Workbook | null> => {
    try {
      return parseFile(await readFile(recoveryPath(), 'utf8'))
    } catch {
      return null
    }
  })
  ipcMain.handle(IPC.recoveryDiscard, () => rm(recoveryPath(), { force: true }))

  // The window shows the sheet in print layout first. Only that goes into the PDF.
  ipcMain.handle(IPC.pdfExport, async (event, suggestedName: string, landscape: boolean) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showSaveDialog(window, {
      title: 'Als PDF speichern',
      defaultPath: `${safeName(suggestedName, 'Tabelle')}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return null
    await atomicWriteFile(result.filePath, await renderPdf(window.webContents, { landscape }))
    return result.filePath
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // A second start (double click on a file) opens the file in the running window.
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
    const path = findFileArgument(argv)
    if (path) {
      readAny(path)
        .then((file) => mainWindow?.webContents.send(IPC.fileOpened, file))
        .catch((error: unknown) => dialog.showErrorBox('Datei öffnen', error instanceof Error ? error.message : String(error)))
    }
  })

  void app.whenReady().then(async () => {
    startAutoUpdate('grid')
    const settingsFile = new JsonFile<Settings>(join(app.getPath('userData'), 'settings.json'), normalizeSettings)
    await settingsFile.load()
    registerIpc(settingsFile)
    mainWindow = createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
