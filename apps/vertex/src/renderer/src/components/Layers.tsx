import { Eye, EyeOff, Lock, LockOpen } from 'lucide-react'
import { IconButton } from '@dulidan/design-system'
import { updateShapes } from '../../../main/drawing'
import { de as t } from '../i18n/de'
import { edit, useDoc } from '../state/doc'
import { setSelected, setTool, useUi } from '../state/ui'

/** All shapes, top shape first, with show/hide and lock. */
export function Layers(): React.JSX.Element {
  const { drawing } = useDoc()
  const { selected } = useUi()
  const shapes = [...drawing.shapes].reverse()
  return (
    <section className="vx-layers" aria-labelledby="vx-layers-title">
      <h2 id="vx-layers-title">{t.layers.title}</h2>
      {!shapes.length && <p className="vx-muted">{t.layers.empty}</p>}
      <ul>
        {shapes.map((shape) => (
          <li key={shape.id} className={selected.includes(shape.id) ? 'is-selected' : undefined}>
            <button
              type="button"
              className="vx-layer-name"
              aria-pressed={selected.includes(shape.id)}
              disabled={shape.locked}
              onClick={(event) => {
                setTool('select')
                if (event.shiftKey || event.ctrlKey) setSelected(selected.includes(shape.id) ? selected.filter((id) => id !== shape.id) : [...selected, shape.id])
                else setSelected([shape.id])
              }}
            >
              {shape.name}
              {shape.locked && <span className="vx-muted"> ({t.layers.locked})</span>}
            </button>
            <IconButton
              label={shape.hidden ? t.layers.show(shape.name) : t.layers.hide(shape.name)}
              icon={shape.hidden ? <EyeOff /> : <Eye />}
              onClick={() => edit((d) => updateShapes(d, [shape.id], (s) => ({ hidden: !s.hidden })))}
            />
            <IconButton
              label={shape.locked ? t.layers.unlock(shape.name) : t.layers.lock(shape.name)}
              icon={shape.locked ? <Lock /> : <LockOpen />}
              onClick={() => {
                edit((d) => updateShapes(d, [shape.id], (s) => ({ locked: !s.locked })))
                if (!shape.locked) setSelected(selected.filter((id) => id !== shape.id))
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
