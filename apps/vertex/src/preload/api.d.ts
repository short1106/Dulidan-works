import type { VertexApi } from '../shared/api'

declare global {
  interface Window {
    vertex: VertexApi
  }
}
