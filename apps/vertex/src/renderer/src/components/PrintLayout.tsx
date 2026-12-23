import type { Drawing } from '../../../main/drawing'
import { shapeNode } from '../../../main/svg'
import { toReact } from './Canvas'

/** Only visible when printing to PDF: the page in its real size, without handles. */
export function PrintLayout({ drawing }: { drawing: Drawing }): React.JSX.Element {
  return (
    <div className="vx-print" aria-hidden="true">
      <svg width={`${drawing.width}px`} height={`${drawing.height}px`} viewBox={`0 0 ${drawing.width} ${drawing.height}`}>
        {drawing.background && <rect width={drawing.width} height={drawing.height} fill={drawing.background} />}
        {drawing.shapes.map((shape, i) => {
          const node = shapeNode(shape)
          return node ? toReact(node, i) : null
        })}
      </svg>
    </div>
  )
}
