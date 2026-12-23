/**
 * Messages between the Vertex window and the main process.
 * Only plain data crosses the bridge.
 */
import type { Settings } from '@dulidan/core'
import type { Drawing } from '../main/drawing'

export type { Drawing }

export interface OpenedDrawing {
  drawing: Drawing
  path: string
}

export interface VertexApi {
  appInfo: () => Promise<{ name: string; version: string }>
  settings: {
    get: () => Promise<Settings>
    update: (patch: Partial<Settings>) => Promise<Settings>
  }
  file: {
    open: () => Promise<OpenedDrawing | null>
    /** A file the program was started with (double click), once. */
    launch: () => Promise<OpenedDrawing | null>
    /** Saves to `path`, or asks for a place when `path` is null. */
    save: (drawing: Drawing, path: string | null, suggestedName: string) => Promise<string | null>
    /** `svg` is the finished file text, made by the window (with the fonts inside). */
    exportSvg: (svg: string, suggestedName: string) => Promise<string | null>
    /** `png` is the picture made by the window. */
    exportPng: (png: Uint8Array, suggestedName: string) => Promise<string | null>
    onOpened: (listener: (file: OpenedDrawing) => void) => () => void
  }
  recovery: {
    save: (drawing: Drawing) => Promise<void>
    load: () => Promise<Drawing | null>
    discard: () => Promise<void>
  }
  /** The page in its own size (width and height in pixels at 96 dpi). */
  pdf: { export: (suggestedName: string, width: number, height: number) => Promise<string | null> }
}

export const IPC = {
  appInfo: 'vertex:app-info',
  settingsGet: 'vertex:settings-get',
  settingsUpdate: 'vertex:settings-update',
  fileOpen: 'vertex:file-open',
  fileLaunch: 'vertex:file-launch',
  fileSave: 'vertex:file-save',
  fileExportSvg: 'vertex:file-export-svg',
  fileExportPng: 'vertex:file-export-png',
  fileOpened: 'vertex:file-opened',
  recoverySave: 'vertex:recovery-save',
  recoveryLoad: 'vertex:recovery-load',
  recoveryDiscard: 'vertex:recovery-discard',
  pdfExport: 'vertex:pdf-export'
} as const
