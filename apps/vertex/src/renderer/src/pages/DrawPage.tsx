import { Circle, Hexagon, ImagePlus, Minus, MousePointer2, Pencil, Redo2, Square, Star, Type, Undo2, ZoomIn, ZoomOut, Maximize } from 'lucide-react'
import { IconButton } from '@dulidan/design-system'
import { Canvas } from '../components/Canvas'
import { Layers } from '../components/Layers'
import { Properties } from '../components/Properties'
import { de as t } from '../i18n/de'
import { addImage, copySelected, cutSelected, cycleSelection, deleteSelected, duplicateSelected, nudge, paste, selectAll } from '../lib/actions'
import { redo, undo, useDoc, useHistory } from '../state/doc'
import { setSelected, setTool, setZoom, uiStore, useUi, type Tool } from '../state/ui'

const TOOLS: Array<{ tool: Tool; icon: React.ReactNode; key: string; basic: boolean }> = [
  { tool: 'select', icon: <MousePointer2 />, key: 'V', basic: true },
  { tool: 'rect', icon: <Square />, key: 'R', basic: true },
  { tool: 'ellipse', icon: <Circle />, key: 'E', basic: true },
  { tool: 'line', icon: <Minus />, key: 'L', basic: true },
  { tool: 'polygon', icon: <Hexagon />, key: 'G', basic: false },
  { tool: 'star', icon: <Star />, key: 'S', basic: true },
  { tool: 'text', icon: <Type />, key: 'T', basic: true },
  { tool: 'pen', icon: <Pencil />, key: 'P', basic: true }
]

function currentScale(): number {
  const svg = document.querySelector<SVGSVGElement>('.vx-svg')
  const width = Number(svg?.getAttribute('width') ?? 0)
  const viewBox = svg?.viewBox.baseVal.width ?? 0
  return viewBox ? width / viewBox : 1
}

/** Keys on the drawing area. Shortcuts with Ctrl work everywhere (see App). */
function onCanvasKey(event: React.KeyboardEvent): void {
  const step = event.shiftKey ? 10 : 1
  const ctrl = event.ctrlKey || event.metaKey
  const key = event.key
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
  if (arrows[key]) {
    nudge(...arrows[key]!)
  } else if (key === 'Delete' || key === 'Backspace') {
    deleteSelected()
  } else if (key === 'Escape') {
    setSelected([])
    setTool('select')
  } else if (key === 'Tab') {
    // Tab moves out of the drawing when nothing is selected and Shift+Tab is pressed.
    if (event.shiftKey && !uiStore.get().selected.length) return
    cycleSelection(event.shiftKey)
  } else if (key === 'Enter' && uiStore.get().selected.length === 1) {
    window.dispatchEvent(new Event('vertex:focus-text'))
  } else if (ctrl && key.toLowerCase() === 'a') selectAll()
  else if (ctrl && key.toLowerCase() === 'd') duplicateSelected()
  else if (ctrl && key.toLowerCase() === 'c') copySelected()
  else if (ctrl && key.toLowerCase() === 'x') cutSelected()
  else if (ctrl && key.toLowerCase() === 'v') paste()
  else if (!ctrl && !event.altKey && (key === '+' || key === '=')) setZoom(currentScale() * 1.25)
  else if (!ctrl && !event.altKey && key === '-') setZoom(currentScale() / 1.25)
  else if (!ctrl && !event.altKey && key === '0') setZoom(null)
  else if (!ctrl && !event.altKey) {
    const tool = TOOLS.find((item) => item.key === key.toUpperCase())
    if (!tool) return
    setTool(tool.tool)
  } else return
  event.preventDefault()
}

export function DrawPage({ basic }: { basic: boolean }): React.JSX.Element {
  const { drawing, name, dirty } = useDoc()
  const { tool, zoom } = useUi()
  const { canUndo, canRedo } = useHistory()
  const tools = TOOLS.filter((item) => !basic || item.basic)

  return (
    <div className="vx-page-layout">
      <div className="vx-toolbar" role="toolbar" aria-label={t.tools.label}>
        <h1 className="vx-title">
          {name}
          {dirty && <span className="vx-dirty"> · {t.file.unsaved}</span>}
        </h1>
        <IconButton label={t.edit.undo} icon={<Undo2 />} shortcut="Strg+Z" showLabel={basic} disabled={!canUndo} onClick={undo} />
        <IconButton label={t.edit.redo} icon={<Redo2 />} shortcut="Strg+Y" showLabel={basic} disabled={!canRedo} onClick={redo} />
        <span className="vx-sep" />
        {/* Basic mode: only "Ganze Seite", with words; zooming also works with Ctrl and the mouse wheel. */}
        {!basic && <IconButton label={t.edit.zoomOut} icon={<ZoomOut />} shortcut="−" onClick={() => setZoom(currentScale() / 1.25)} />}
        <span className="vx-zoom" aria-live="polite">
          {Math.round(currentScale() * 100)} %
        </span>
        {!basic && <IconButton label={t.edit.zoomIn} icon={<ZoomIn />} shortcut="+" onClick={() => setZoom(currentScale() * 1.25)} />}
        <IconButton label={t.edit.zoomFit} icon={<Maximize />} shortcut="0" showLabel active={zoom === null} onClick={() => setZoom(null)} />
      </div>
      <div className="vx-work">
        <div className="vx-tools" role="toolbar" aria-orientation="vertical" aria-label={t.tools.label}>
          {tools.map((item) => (
            <IconButton
              key={item.tool}
              label={t.tools[item.tool]}
              icon={item.icon}
              shortcut={item.key}
              showLabel={basic}
              active={tool === item.tool}
              onClick={() => setTool(item.tool)}
            />
          ))}
          <IconButton label={t.tools.image} icon={<ImagePlus />} showLabel={basic} onClick={() => void addImage()} />
        </div>
        <div className="vx-center">
          <Canvas drawing={drawing} onKey={onCanvasKey} basic={basic} />
          <p className="vx-hint" aria-live="polite">
            {t.tools.hints[tool]}
          </p>
        </div>
        <div className="vx-side">
          <Properties basic={basic} />
          {!basic && <Layers />}
        </div>
      </div>
    </div>
  )
}

