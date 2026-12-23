import { useSyncExternalStore } from 'react'
import { createStore } from '@dulidan/core'
import { rectOf, type CellPos, type Rect } from '../../../main/engine/address'

export interface Editing {
  /** Text in the input while typing. */
  text: string
  /** Where the user types: in the cell itself or in the bar above the table. */
  where: 'cell' | 'bar'
  /** Cell being edited (stays fixed while the selection moves in point mode). */
  cell: CellPos
}

export interface SelectionState {
  active: CellPos
  /** The other corner of the marked block (equal to `active` for one cell). */
  anchor: CellPos
  editing: Editing | null
}

export const selectionStore = createStore<SelectionState>({ active: { col: 0, row: 0 }, anchor: { col: 0, row: 0 }, editing: null })

export function useSelection(): SelectionState {
  return useSyncExternalStore(selectionStore.subscribe, selectionStore.get)
}

export function selectedRect(state: SelectionState = selectionStore.get()): Rect {
  return rectOf(state.active, state.anchor)
}

export function select(active: CellPos, extend = false): void {
  selectionStore.set((state) => ({ ...state, active, anchor: extend ? state.anchor : active }))
}

export function selectRect(rect: Rect): void {
  selectionStore.set((state) => ({ ...state, active: { col: rect.left, row: rect.top }, anchor: { col: rect.right, row: rect.bottom } }))
}

export function setEditing(editing: Editing | null): void {
  selectionStore.set((state) => ({ ...state, editing }))
}

/** In a formula, after one of these characters a click on a cell inserts its name. */
export function wantsReference(text: string): boolean {
  return text.startsWith('=') && /[=(;+\-*/^&<>:,]\s*$/.test(text)
}
