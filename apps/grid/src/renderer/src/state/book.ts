import { useSyncExternalStore } from 'react'
import { createStore } from '@dulidan/core'
import { notify } from '@dulidan/design-system'
import type { Calculator } from '../../../main/engine/calc'
import { calculate, newWorkbook, type Workbook } from '../../../main/workbook'
import type { OpenedFile } from '../../../shared/api'
import { de as t } from '../i18n/de'

export interface BookState {
  workbook: Workbook
  /** Where the .grid file is, or null for a new or imported table. */
  path: string | null
  /** Name for the title bar and as suggestion when saving. */
  name: string
  dirty: boolean
  sheetId: string
}

function fresh(): BookState {
  const workbook = newWorkbook()
  return { workbook, path: null, name: t.file.untitled, dirty: false, sheetId: workbook.sheets[0]!.id }
}

export const bookStore = createStore<BookState>(fresh())

export function useBook(): BookState {
  return useSyncExternalStore(bookStore.subscribe, bookStore.get)
}

// ---- Calculation, done once per change ----

let calcFor: Workbook | null = null
let calcCache: Calculator | null = null

export function calcOf(workbook: Workbook): Calculator {
  if (calcFor !== workbook || !calcCache) {
    calcCache = calculate(workbook)
    calcFor = workbook
  }
  return calcCache
}

// ---- Undo: whole workbooks are kept (unchanged sheets are shared, so this is cheap) ----

const MAX_UNDO = 100
let undoStack: Array<{ workbook: Workbook; sheetId: string }> = []
let redoStack: Array<{ workbook: Workbook; sheetId: string }> = []
const historyStore = createStore({ canUndo: false, canRedo: false })

export function useHistory(): { canUndo: boolean; canRedo: boolean } {
  return useSyncExternalStore(historyStore.subscribe, historyStore.get)
}

function updateHistory(): void {
  historyStore.set({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 })
}

/** Changes the workbook. The crash backup follows a moment later. */
export function edit(change: (workbook: Workbook, sheetId: string) => Workbook, nextSheetId?: string): void {
  const state = bookStore.get()
  const workbook = change(state.workbook, state.sheetId)
  if (workbook === state.workbook && !nextSheetId) return
  undoStack.push({ workbook: state.workbook, sheetId: state.sheetId })
  if (undoStack.length > MAX_UNDO) undoStack = undoStack.slice(-MAX_UNDO)
  redoStack = []
  const sheetId = nextSheetId ?? (workbook.sheets.some((s) => s.id === state.sheetId) ? state.sheetId : workbook.sheets[0]!.id)
  bookStore.set({ ...state, workbook, sheetId, dirty: true })
  updateHistory()
  scheduleBackup()
}

export function undo(): void {
  const previous = undoStack.pop()
  if (!previous) return
  const state = bookStore.get()
  redoStack.push({ workbook: state.workbook, sheetId: state.sheetId })
  bookStore.set({ ...state, ...previous, dirty: true })
  updateHistory()
  scheduleBackup()
}

export function redo(): void {
  const next = redoStack.pop()
  if (!next) return
  const state = bookStore.get()
  undoStack.push({ workbook: state.workbook, sheetId: state.sheetId })
  bookStore.set({ ...state, ...next, dirty: true })
  updateHistory()
  scheduleBackup()
}

export function selectSheet(sheetId: string): void {
  bookStore.set((state) => ({ ...state, sheetId }))
}

function replace(state: BookState): void {
  undoStack = []
  redoStack = []
  updateHistory()
  bookStore.set(state)
}

let backupTimer: ReturnType<typeof setTimeout> | null = null

function scheduleBackup(): void {
  if (backupTimer) clearTimeout(backupTimer)
  backupTimer = setTimeout(() => {
    const { workbook, dirty } = bookStore.get()
    if (dirty) void window.grid.recovery.save(workbook).catch(() => undefined)
  }, 2000)
}

function baseName(name: string): string {
  return name.replace(/\.(grid|xlsx|csv)$/i, '')
}

export async function saveBook(saveAs = false): Promise<boolean> {
  const state = bookStore.get()
  try {
    const path = await window.grid.file.save(state.workbook, saveAs ? null : state.path, baseName(state.name))
    if (!path) return false
    bookStore.set((current) => ({ ...current, path, name: path.split(/[\\/]/).pop() ?? current.name, dirty: false }))
    notify(t.file.saved, 'success')
    return true
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
    return false
  }
}

export async function exportXlsx(): Promise<void> {
  const state = bookStore.get()
  try {
    const path = await window.grid.file.exportXlsx(state.workbook, baseName(state.name))
    if (path) notify(t.file.xlsxSaved, 'success')
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
  }
}

export async function exportCsv(): Promise<void> {
  const state = bookStore.get()
  const sheet = state.workbook.sheets.find((s) => s.id === state.sheetId)
  try {
    const name = state.workbook.sheets.length > 1 ? `${baseName(state.name)} - ${sheet?.name ?? ''}` : baseName(state.name)
    const path = await window.grid.file.exportCsv(state.workbook, state.sheetId, name)
    if (path) notify(t.file.csvSaved, 'success')
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
  }
}

export function loadOpened(file: OpenedFile): void {
  replace({ workbook: file.workbook, path: file.path, name: file.name, dirty: false, sheetId: file.workbook.sheets[0]!.id })
  if (file.kind !== 'grid') notify(t.file.imported, 'info')
}

/** Opens a file. Asks first when there are unsaved changes. */
export async function openBook(confirmDiscard: () => Promise<boolean>): Promise<boolean> {
  if (bookStore.get().dirty && !(await confirmDiscard())) return false
  try {
    const opened = await window.grid.file.open()
    if (!opened) return false
    loadOpened(opened)
    await window.grid.recovery.discard()
    return true
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.openError, 'error')
    return false
  }
}

export async function newBook(confirmDiscard: () => Promise<boolean>): Promise<boolean> {
  if (bookStore.get().dirty && !(await confirmDiscard())) return false
  replace(fresh())
  await window.grid.recovery.discard()
  return true
}

export function restoreBackup(workbook: Workbook): void {
  replace({ workbook, path: null, name: t.file.untitled, dirty: true, sheetId: workbook.sheets[0]!.id })
}
