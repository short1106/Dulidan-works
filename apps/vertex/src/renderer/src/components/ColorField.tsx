import { PALETTE } from '../../../main/drawing'
import { de as t } from '../i18n/de'

/** Color choice: quick colors, own color, and (optionally) "none". */
export function ColorField({ label, value, onChange, allowNone, basic }: { label: string; value: string | null; onChange: (color: string | null) => void; allowNone?: boolean; basic: boolean }): React.JSX.Element {
  const colors = basic ? PALETTE.slice(0, 12) : PALETTE
  return (
    <fieldset className="vx-color">
      <legend>{label}</legend>
      <div className="vx-swatches">
        {allowNone && (
          <button type="button" className="vx-swatch vx-swatch-none" aria-pressed={value === null} aria-label={t.props.none} title={t.props.none} onClick={() => onChange(null)} />
        )}
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            className="vx-swatch"
            style={{ background: color }}
            aria-pressed={value === color}
            aria-label={t.props.color(color)}
            title={color}
            onClick={() => onChange(color)}
          />
        ))}
        <label className="vx-swatch vx-swatch-own" title={t.props.ownColor}>
          <span className="vx-sr">{t.props.ownColor}</span>
          <input type="color" value={value ?? '#000000'} onChange={(event) => onChange(event.target.value)} />
        </label>
      </div>
    </fieldset>
  )
}
