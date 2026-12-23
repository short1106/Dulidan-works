import { useSyncExternalStore } from 'react'
import { createStore } from '@dulidan/core'

export type Tool = 'select' | 'rect' | 'ellipse' | 'line' | 'polygon' | 'star' | 'text' | 'pen'

export interface UiState {
  tool: Tool
  /** Ids of the selected shapes. */
  selected: string[]
  /** Screen pixels per drawing pixel; null means "fit the page into the window". */
  zoom: number | null
}

export const uiStore = createStore<UiState>({ tool: 'select', selected: [], zoom: null })

export function useUi(): UiState {
  return useSyncExternalStore(uiStore.subscribe, uiStore.get)
}

export function setTool(tool: Tool): void {
  uiStore.set((state) => ({ ...state, tool, selected: tool === 'select' ? state.selected : [] }))
}

export function setSelected(selected: string[]): void {
  uiStore.set((state) => ({ ...state, selected }))
}

export function setZoom(zoom: number | null): void {
  uiStore.set((state) => ({ ...state, zoom: zoom === null ? null : Math.min(8, Math.max(0.05, zoom)) }))
}
