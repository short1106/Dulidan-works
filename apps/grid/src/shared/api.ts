/**
 * Messages between the Grid window and the main process.
 * Only plain data crosses the bridge.
 */
import type { Settings } from '@dulidan/core'
import type { Workbook } from '../main/workbook'

export type { Workbook }

export interface OpenedFile {
  workbook: Workbook
  /** Path of a .grid file, or null for an imported Excel or CSV file (saved as .grid). */
  path: string | null
  /** File name for the title, e.g. "Preise.xlsx". */
  name: string
  kind: 'grid' | 'xlsx' | 'csv'
}

export interface GridApi {
  appInfo: () => Promise<{ name: string; version: string }>
  settings: {
    get: () => Promise<Settings>
    update: (patch: Partial<Settings>) => Promise<Settings>
  }
  file: {
    /** Shows the open dialog (Grid, Excel and CSV files). */
    open: () => Promise<OpenedFile | null>
    /** A file the program was started with (double click), once. */
    launch: () => Promise<OpenedFile | null>
    /** Saves as .grid to `path`, or asks for a place when `path` is null. */
    save: (workbook: Workbook, path: string | null, suggestedName: string) => Promise<string | null>
    exportXlsx: (workbook: Workbook, suggestedName: string) => Promise<string | null>
    /** Exports one sheet as CSV. */
    exportCsv: (workbook: Workbook, sheetId: string, suggestedName: string) => Promise<string | null>
    /** Called when a file is opened by double click while Grid is already running. */
    onOpened: (listener: (file: OpenedFile) => void) => () => void
  }
  recovery: {
    save: (workbook: Workbook) => Promise<void>
    load: () => Promise<Workbook | null>
    discard: () => Promise<void>
  }
  pdf: { export: (suggestedName: string, landscape: boolean) => Promise<string | null> }
}

export const IPC = {
  appInfo: 'grid:app-info',
  settingsGet: 'grid:settings-get',
  settingsUpdate: 'grid:settings-update',
  fileOpen: 'grid:file-open',
  fileLaunch: 'grid:file-launch',
  fileSave: 'grid:file-save',
  fileExportXlsx: 'grid:file-export-xlsx',
  fileExportCsv: 'grid:file-export-csv',
  fileOpened: 'grid:file-opened',
  recoverySave: 'grid:recovery-save',
  recoveryLoad: 'grid:recovery-load',
  recoveryDiscard: 'grid:recovery-discard',
  pdfExport: 'grid:pdf-export'
} as const
