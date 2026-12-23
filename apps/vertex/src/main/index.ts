import { readFile, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { normalizeSettings, type Settings } from '@dulidan/core'
import { JsonFile, atomicWriteFile } from '@dulidan/core/node'
import { renderPdf, startAutoUpdate } from '@dulidan/core/electron'
import { IPC, type OpenedDrawing } from '../shared/api'
import { normalizeDrawing, parseFile, serializeFile, type Drawing } from './drawing'

// Tests and the "wie neu" start use their own folder, so real data stays untouched.
if (process.env['VERTEX_USER_DATA']) app.setPath('userData', process.env['VERTEX_USER_DATA'])

const devServerUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined
const FILTER = [{ name: 'Vertex-Grafik', extensions: ['vertex'] }]
/** Pictures are stored inside the file; bigger files are refused. */
const MAX_FILE_BYTES = 200 * 1024 * 1024

let mainWindow: BrowserWindow | null = null
let launchFile: string | null = findFileArgument(process.argv)

function findFileArgument(argv: readonly string[]): string | null {
  return argv.slice(1).find((arg) => !arg.startsWith('-') && extname(arg).toLowerCase() === '.vertex') ?? null
}

function safeName(name: string, fallback: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').trim() || fallback
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: 'Dulidan Vertex',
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

function recoveryPath(): string {
  return join(app.getPath('userData'), 'recovery.vertex')
}

async function readDrawing(path: string): Promise<OpenedDrawing> {
  if ((await stat(path)).size > MAX_FILE_BYTES) throw new Error('Die Datei ist zu groß (höchstens 200 MB).')
  return { drawing: parseFile(await readFile(path, 'utf8')), path }
}

async function askTarget(window: BrowserWindow, title: string, name: string, extension: string, label: string): Promise<string | null> {
  const result = await dialog.showSaveDialog(window, { title, defaultPath: `${safeName(name, 'Grafik')}.${extension}`, filters: [{ name: label, extensions: [extension] }] })
  if (result.canceled || !result.filePath) return null
  return result.filePath.toLowerCase().endsWith(`.${extension}`) ? result.filePath : `${result.filePath}.${extension}`
}

function registerIpc(settingsFile: JsonFile<Settings>): void {
  ipcMain.handle(IPC.appInfo, () => ({ name: 'Dulidan Vertex', version: app.getVersion() }))
  ipcMain.handle(IPC.settingsGet, () => settingsFile.get())
  ipcMain.handle(IPC.settingsUpdate, (_event, patch: Partial<Settings>) => settingsFile.update(patch))

  ipcMain.handle(IPC.fileOpen, async (event): Promise<OpenedDrawing | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showOpenDialog(window, { title: 'Grafik öffnen', filters: FILTER, properties: ['openFile'] })
    if (result.canceled || !result.filePaths[0]) return null
    return readDrawing(result.filePaths[0])
  })

  ipcMain.handle(IPC.fileLaunch, async (): Promise<OpenedDrawing | null> => {
    const path = launchFile
    launchFile = null
    return path ? readDrawing(path) : null
  })

  ipcMain.handle(IPC.fileSave, async (event, drawing: Drawing, path: string | null, name: string): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    let target = path
    if (!target) {
      if (!window) return null
      target = await askTarget(window, 'Grafik speichern', name, 'vertex', 'Vertex-Grafik')
      if (!target) return null
    }
    await atomicWriteFile(target, serializeFile(normalizeDrawing(drawing)))
    await rm(recoveryPath(), { force: true })
    return target
  })

  ipcMain.handle(IPC.fileExportSvg, async (event, svg: string, name: string): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const target = await askTarget(window, 'Als SVG speichern', name, 'svg', 'SVG-Grafik')
    if (!target) return null
    if (typeof svg !== 'string' || !svg.includes('<svg')) throw new Error('Die SVG-Datei konnte nicht erstellt werden.')
    await atomicWriteFile(target, svg)
    return target
  })

  ipcMain.handle(IPC.fileExportPng, async (event, png: Uint8Array, name: string): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const bytes = Buffer.from(png)
    // Only a real PNG picture is written.
    if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Das Bild konnte nicht erstellt werden.')
    const target = await askTarget(window, 'Als Bild (PNG) speichern', name, 'png', 'PNG-Bild')
    if (!target) return null
    await atomicWriteFile(target, bytes)
    return target
  })

  ipcMain.handle(IPC.recoverySave, (_event, drawing: Drawing) => atomicWriteFile(recoveryPath(), serializeFile(normalizeDrawing(drawing))))
  ipcMain.handle(IPC.recoveryLoad, async (): Promise<Drawing | null> => {
    try {
      return parseFile(await readFile(recoveryPath(), 'utf8'))
    } catch {
      return null
    }
  })
  ipcMain.handle(IPC.recoveryDiscard, () => rm(recoveryPath(), { force: true }))

  // The window shows only the page when printing; the PDF page has exactly its size.
  ipcMain.handle(IPC.pdfExport, async (event, name: string, width: number, height: number) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const target = await askTarget(window, 'Als PDF speichern', name, 'pdf', 'PDF')
    if (!target) return null
    const pageSize = { width: Math.max(1, width / 96), height: Math.max(1, height / 96) }
    await atomicWriteFile(target, await renderPdf(window.webContents, { noMargins: true, pageNumbers: false, pageSize }))
    return target
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
    const path = findFileArgument(argv)
    if (path) {
      readDrawing(path)
        .then((file) => mainWindow?.webContents.send(IPC.fileOpened, file))
        .catch((error: unknown) => dialog.showErrorBox('Datei öffnen', error instanceof Error ? error.message : String(error)))
    }
  })

  void app.whenReady().then(async () => {
    startAutoUpdate('vertex')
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
