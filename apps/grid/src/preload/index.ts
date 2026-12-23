import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type GridApi, type OpenedFile } from '../shared/api'

// The only bridge between the window and the system. Small on purpose.
const invoke = (channel: string, ...args: unknown[]): Promise<never> => ipcRenderer.invoke(channel, ...args) as Promise<never>

const api: GridApi = {
  appInfo: () => invoke(IPC.appInfo),
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (patch) => invoke(IPC.settingsUpdate, patch)
  },
  file: {
    open: () => invoke(IPC.fileOpen),
    launch: () => invoke(IPC.fileLaunch),
    save: (workbook, path, name) => invoke(IPC.fileSave, workbook, path, name),
    exportXlsx: (workbook, name) => invoke(IPC.fileExportXlsx, workbook, name),
    exportCsv: (workbook, sheetId, name) => invoke(IPC.fileExportCsv, workbook, sheetId, name),
    onOpened: (listener) => {
      const handler = (_event: unknown, file: OpenedFile): void => listener(file)
      ipcRenderer.on(IPC.fileOpened, handler)
      return () => ipcRenderer.removeListener(IPC.fileOpened, handler)
    }
  },
  recovery: {
    save: (workbook) => invoke(IPC.recoverySave, workbook),
    load: () => invoke(IPC.recoveryLoad),
    discard: () => invoke(IPC.recoveryDiscard)
  },
  pdf: { export: (name, landscape) => invoke(IPC.pdfExport, name, landscape) }
}

contextBridge.exposeInMainWorld('grid', api)
