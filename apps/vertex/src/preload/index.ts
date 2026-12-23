import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type OpenedDrawing, type VertexApi } from '../shared/api'

// The only bridge between the window and the system. Small on purpose.
const invoke = (channel: string, ...args: unknown[]): Promise<never> => ipcRenderer.invoke(channel, ...args) as Promise<never>

const api: VertexApi = {
  appInfo: () => invoke(IPC.appInfo),
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (patch) => invoke(IPC.settingsUpdate, patch)
  },
  file: {
    open: () => invoke(IPC.fileOpen),
    launch: () => invoke(IPC.fileLaunch),
    save: (drawing, path, name) => invoke(IPC.fileSave, drawing, path, name),
    exportSvg: (svg, name) => invoke(IPC.fileExportSvg, svg, name),
    exportPng: (png, name) => invoke(IPC.fileExportPng, png, name),
    onOpened: (listener) => {
      const handler = (_event: unknown, file: OpenedDrawing): void => listener(file)
      ipcRenderer.on(IPC.fileOpened, handler)
      return () => ipcRenderer.removeListener(IPC.fileOpened, handler)
    }
  },
  recovery: {
    save: (drawing) => invoke(IPC.recoverySave, drawing),
    load: () => invoke(IPC.recoveryLoad),
    discard: () => invoke(IPC.recoveryDiscard)
  },
  pdf: { export: (name, width, height) => invoke(IPC.pdfExport, name, width, height) }
}

contextBridge.exposeInMainWorld('vertex', api)
