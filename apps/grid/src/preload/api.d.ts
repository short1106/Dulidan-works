import type { GridApi } from '../shared/api'

declare global {
  interface Window {
    grid: GridApi
  }
}
