import { useSyncExternalStore } from 'react'
import { createStore } from '@dulidan/core'
import { notify } from '@dulidan/design-system'
import { newDrawing, type Drawing } from '../../../main/drawing'
import type { OpenedDrawing } from '../../../shared/api'
import { de as t } from '../i18n/de'

export interface DocState {
  drawing: Drawing
  /** Where the file is, or null for a new drawing. */
  path: string | null
  name: string
  dirty: boolean
}

export const docStore = createStore<DocState>({ drawing: newDrawing(), path: null, name: t.file.untitled, dirty: false })

export function useDoc(): DocState {
  return useSyncExternalStore(docStore.subscribe, docStore.get)
}

// ---- Undo: whole drawings are kept (unchanged shapes are shared, so this is cheap) ----

const MAX_UNDO = 100
let undoStack: Drawing[] = []
let redoStack: Drawing[] = []
const historyStore = createStore({ canUndo: false, canRedo: false })

export function useHistory(): { canUndo: boolean; canRedo: boolean } {
  return useSyncExternalStore(historyStore.subscribe, historyStore.get)
}

function updateHistory(): void {
  historyStore.set({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 })
}

function remember(previous: Drawing): void {
  undoStack.push(previous)
  if (undoStack.length > MAX_UNDO) undoStack = undoStack.slice(-MAX_UNDO)
  redoStack = []
  updateHistory()
}

/** One change, one step for "Rückgängig". */
export function edit(change: (drawing: Drawing) => Drawing): void {
  const state = docStore.get()
  const drawing = change(state.drawing)
  if (drawing === state.drawing) return
  remember(state.drawing)
  docStore.set({ ...state, drawing, dirty: true })
  scheduleBackup()
}

// A drag (moving, resizing) changes the drawing many times but is one step.
let gestureStart: Drawing | null = null

export function beginGesture(): void {
  gestureStart = docStore.get().drawing
}

export function live(change: (drawing: Drawing) => Drawing): void {
  docStore.set((state) => ({ ...state, drawing: change(state.drawing) }))
}

export function endGesture(): void {
  const start = gestureStart
  gestureStart = null
  const state = docStore.get()
  if (!start || start === state.drawing) return
  remember(start)
  docStore.set({ ...state, dirty: true })
  scheduleBackup()
}

export function undo(): void {
  const previous = undoStack.pop()
  if (!previous) return
  const state = docStore.get()
  redoStack.push(state.drawing)
  docStore.set({ ...state, drawing: previous, dirty: true })
  updateHistory()
  scheduleBackup()
}

export function redo(): void {
  const next = redoStack.pop()
  if (!next) return
  const state = docStore.get()
  undoStack.push(state.drawing)
  docStore.set({ ...state, drawing: next, dirty: true })
  updateHistory()
  scheduleBackup()
}

function replace(state: DocState): void {
  undoStack = []
  redoStack = []
  updateHistory()
  docStore.set(state)
}

let backupTimer: ReturnType<typeof setTimeout> | null = null

function scheduleBackup(): void {
  if (backupTimer) clearTimeout(backupTimer)
  backupTimer = setTimeout(() => {
    const { drawing, dirty } = docStore.get()
    if (dirty) void window.vertex.recovery.save(drawing).catch(() => undefined)
  }, 2000)
}

export function baseName(name: string): string {
  return name.replace(/\.vertex$/i, '')
}

export async function saveDoc(saveAs = false): Promise<boolean> {
  const state = docStore.get()
  try {
    const path = await window.vertex.file.save(state.drawing, saveAs ? null : state.path, baseName(state.name))
    if (!path) return false
    docStore.set((current) => ({ ...current, path, name: path.split(/[\\/]/).pop() ?? current.name, dirty: false }))
    notify(t.file.saved, 'success')
    return true
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.saveError, 'error')
    return false
  }
}

export function loadOpened(file: OpenedDrawing): void {
  replace({ drawing: file.drawing, path: file.path, name: file.path.split(/[\\/]/).pop() ?? t.file.untitled, dirty: false })
}

export async function openDoc(confirmDiscard: () => Promise<boolean>): Promise<boolean> {
  if (docStore.get().dirty && !(await confirmDiscard())) return false
  try {
    const opened = await window.vertex.file.open()
    if (!opened) return false
    loadOpened(opened)
    await window.vertex.recovery.discard()
    return true
  } catch (error) {
    notify(error instanceof Error ? error.message : t.file.openError, 'error')
    return false
  }
}

export async function newDoc(confirmDiscard: () => Promise<boolean>, drawing: Drawing = newDrawing()): Promise<boolean> {
  if (docStore.get().dirty && !(await confirmDiscard())) return false
  replace({ drawing, path: null, name: t.file.untitled, dirty: false })
  await window.vertex.recovery.discard()
  return true
}

export function restoreBackup(drawing: Drawing): void {
  replace({ drawing, path: null, name: t.file.untitled, dirty: true })
}
