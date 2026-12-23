import { useEffect, useRef } from 'react'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react'
import { Button, IconButton } from '@dulidan/design-system'
import { alignShapes, arrange, PAGE_SIZES, updateShapes, type AlignTo, type FontId, type Shape } from '../../../main/drawing'
import { de as t } from '../i18n/de'
import { changeText, deleteSelected, duplicateSelected } from '../lib/actions'
import { edit, useDoc } from '../state/doc'
import { useUi } from '../state/ui'
import { ColorField } from './ColorField'
import { NumberField } from './NumberField'

function set(ids: string[], patch: Partial<Shape>): void {
  edit((d) => updateShapes(d, ids, () => patch))
}

const ALIGNS: Array<{ to: AlignTo; icon: React.ReactNode }> = [
  { to: 'left', icon: <AlignStartVertical /> },
  { to: 'center', icon: <AlignCenterVertical /> },
  { to: 'right', icon: <AlignEndVertical /> },
  { to: 'top', icon: <AlignStartHorizontal /> },
  { to: 'middle', icon: <AlignCenterHorizontal /> },
  { to: 'bottom', icon: <AlignEndHorizontal /> }
]

function PageProps({ basic }: { basic: boolean }): React.JSX.Element {
  const { drawing } = useDoc()
  const current = PAGE_SIZES.find((p) => Math.abs(p.width - drawing.width) < 0.5 && Math.abs(p.height - drawing.height) < 0.5)
  return (
    <>
      <h2>{t.props.page}</h2>
      <label className="vx-select">
        <span>{t.props.size}</span>
        <select
          aria-label={t.props.size}
          value={current?.id ?? 'custom'}
          onChange={(event) => {
            const size = PAGE_SIZES.find((p) => p.id === event.target.value)
            if (size) edit((d) => ({ ...d, width: size.width, height: size.height }))
          }}
        >
          {PAGE_SIZES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          {!current && <option value="custom">{t.props.custom}</option>}
        </select>
      </label>
      {!basic && (
        <div className="vx-pair">
          <NumberField label={t.props.width} value={drawing.width} min={16} max={20000} onChange={(width) => edit((d) => ({ ...d, width }))} />
          <NumberField label={t.props.height} value={drawing.height} min={16} max={20000} onChange={(height) => edit((d) => ({ ...d, height }))} />
        </div>
      )}
      <ColorField label={t.props.background} value={drawing.background} allowNone={!basic} basic={basic} onChange={(background) => edit((d) => ({ ...d, background }))} />
    </>
  )
}

/** Right panel: settings of the selected shape(s), or of the page when nothing is selected. */
export function Properties({ basic }: { basic: boolean }): React.JSX.Element {
  const { drawing } = useDoc()
  const { selected } = useUi()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const shapes = drawing.shapes.filter((s) => selected.includes(s.id))
  const shape = shapes.length === 1 ? shapes[0]! : null

  useEffect(() => {
    const focus = (): void => {
      requestAnimationFrame(() => {
        textRef.current?.focus()
        textRef.current?.select()
      })
    }
    window.addEventListener('vertex:focus-text', focus)
    return () => window.removeEventListener('vertex:focus-text', focus)
  }, [])

  if (!shapes.length) {
    return (
      <aside className="vx-panel" aria-label={t.props.title}>
        <PageProps basic={basic} />
      </aside>
    )
  }
  const ids = shapes.map((s) => s.id)
  const first = shapes[0]!
  const isLine = shapes.every((s) => s.kind === 'line' || s.kind === 'path')
  const isText = shape?.kind === 'text'
  const isImage = shapes.every((s) => s.kind === 'image')

  return (
    <aside className="vx-panel" aria-label={t.props.title}>
      <h2>{shape ? shape.name : t.props.selectedCount(shapes.length)}</h2>
      <div className="vx-row">
        <Button icon={<Copy />} onClick={duplicateSelected} title="Strg+D">
          {t.edit.duplicate}
        </Button>
        <Button icon={<Trash2 />} onClick={deleteSelected} title="Entf">
          {t.edit.delete}
        </Button>
      </div>

      {isText && shape && (
        <>
          <label className="vx-textarea">
            <span>{t.props.text}</span>
            <textarea ref={textRef} value={shape.text ?? ''} rows={3} onChange={(event) => changeText(shape.id, { text: event.target.value })} />
          </label>
          <label className="vx-select">
            <span>{t.props.font}</span>
            <select aria-label={t.props.font} value={shape.font ?? 'inter'} onChange={(event) => changeText(shape.id, { font: event.target.value as FontId })}>
              {(Object.keys(t.props.fonts) as FontId[]).map((font) => (
                <option key={font} value={font}>
                  {t.props.fonts[font]}
                </option>
              ))}
            </select>
          </label>
          <NumberField label={t.props.fontSize} value={shape.fontSize ?? 48} min={4} max={1000} onChange={(fontSize) => changeText(shape.id, { fontSize })} />
          <div className="vx-row" role="group" aria-label={t.props.align}>
            <Button variant={shape.bold ? 'primary' : 'secondary'} aria-pressed={!!shape.bold} onClick={() => changeText(shape.id, { bold: !shape.bold })}>
              {t.props.bold}
            </Button>
            <Button variant={shape.italic ? 'primary' : 'secondary'} aria-pressed={!!shape.italic} onClick={() => changeText(shape.id, { italic: !shape.italic })}>
              {t.props.italic}
            </Button>
          </div>
          {!basic && (
            <div className="vx-row" role="group" aria-label={t.props.align}>
              {(['left', 'center', 'right'] as const).map((align) => (
                <Button key={align} variant={shape.align === align ? 'primary' : 'secondary'} aria-pressed={shape.align === align} onClick={() => changeText(shape.id, { align })}>
                  {t.props.alignText[align]}
                </Button>
              ))}
            </div>
          )}
        </>
      )}

      {!isImage && !isLine && (
        <ColorField label={isText ? t.props.textColor : t.props.fill} value={first.fill} allowNone={!isText} basic={basic} onChange={(fill) => set(ids, { fill })} />
      )}
      {!isImage && (!basic || isLine) && (
        <ColorField label={t.props.stroke} value={first.stroke} allowNone={!isLine} basic={basic} onChange={(stroke) => set(ids, { stroke, strokeWidth: stroke && !first.stroke ? Math.max(first.strokeWidth, 2) : first.strokeWidth })} />
      )}
      {!isImage && (first.stroke || isLine) && (
        <NumberField label={t.props.strokeWidth} value={first.strokeWidth} min={0} max={500} onChange={(strokeWidth) => set(ids, { strokeWidth })} />
      )}

      {shape?.kind === 'rect' && <NumberField label={t.props.radius} value={shape.radius ?? 0} min={0} max={10000} onChange={(radius) => set(ids, { radius })} />}
      {(shape?.kind === 'polygon' || shape?.kind === 'star') && (
        <NumberField label={shape.kind === 'star' ? t.props.points : t.props.sides} value={shape.sides ?? 5} min={3} max={40} onChange={(sides) => set(ids, { sides: Math.round(sides) })} />
      )}
      {shape?.kind === 'line' && (
        <label className="vx-check">
          <input type="checkbox" checked={!!shape.arrow} onChange={(event) => set(ids, { arrow: event.target.checked })} />
          {t.props.arrow}
        </label>
      )}
      {shape?.kind === 'path' && !basic && (
        <label className="vx-check">
          <input type="checkbox" checked={!!shape.closed} onChange={(event) => set(ids, { closed: event.target.checked })} />
          {t.props.closed}
        </label>
      )}

      {!basic && (
        <>
          <label className="vx-range">
            <span>
              {t.props.opacity}: {Math.round(first.opacity * 100)} %
            </span>
            <input type="range" min={5} max={100} value={Math.round(first.opacity * 100)} onChange={(event) => set(ids, { opacity: Number(event.target.value) / 100 })} />
          </label>
          {shape && (
            <>
              <label className="vx-select">
                <span>{t.props.name}</span>
                <input type="text" aria-label={t.props.name} value={shape.name} maxLength={80} onChange={(event) => set(ids, { name: event.target.value })} />
              </label>
              <div className="vx-pair">
                <NumberField label={t.props.x} value={shape.x} onChange={(x) => set(ids, { x })} />
                <NumberField label={t.props.y} value={shape.y} onChange={(y) => set(ids, { y })} />
              </div>
              {shape.kind !== 'text' && (
                <div className="vx-pair">
                  <NumberField label={t.props.w} value={shape.w} min={shape.kind === 'line' ? -20000 : 1} max={20000} onChange={(w) => set(ids, { w })} />
                  <NumberField label={t.props.h} value={shape.h} min={shape.kind === 'line' ? -20000 : 1} max={20000} onChange={(h) => set(ids, { h })} />
                </div>
              )}
              {shape.kind !== 'line' && <NumberField label={t.props.rotation} value={shape.rotation} min={-360} max={360} onChange={(rotation) => set(ids, { rotation })} />}
            </>
          )}
          <h3>{t.props.arrange}</h3>
          <div className="vx-icons">
            <IconButton label={t.props.front} icon={<ArrowUpToLine />} onClick={() => edit((d) => arrange(d, ids, 'front'))} />
            <IconButton label={t.props.forward} icon={<ChevronUp />} onClick={() => edit((d) => arrange(d, ids, 'forward'))} />
            <IconButton label={t.props.backward} icon={<ChevronDown />} onClick={() => edit((d) => arrange(d, ids, 'backward'))} />
            <IconButton label={t.props.back} icon={<ArrowDownToLine />} onClick={() => edit((d) => arrange(d, ids, 'back'))} />
          </div>
        </>
      )}
      <h3>
        {t.props.alignTitle}: {shapes.length > 1 ? t.props.alignMany : t.props.alignOne}
      </h3>
      <div className="vx-icons">
        {ALIGNS.filter((a) => !basic || a.to === 'center' || a.to === 'middle').map((a) => (
          <IconButton key={a.to} label={t.props.aligns[a.to]} icon={a.icon} onClick={() => edit((d) => alignShapes(d, ids, a.to))} />
        ))}
      </div>
    </aside>
  )
}
