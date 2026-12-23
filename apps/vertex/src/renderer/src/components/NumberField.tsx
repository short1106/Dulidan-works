import { useEffect, useState } from 'react'

/** A number input that changes the drawing when Enter is pressed or focus leaves. */
export function NumberField({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number }): React.JSX.Element {
  const shown = String(Math.round(value * 100) / 100)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  function commit(): void {
    const parsed = Number(text.replace(',', '.'))
    if (!Number.isFinite(parsed)) return setText(shown)
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed))
    if (clamped !== value) onChange(clamped)
    else setText(shown)
  }
  return (
    <label className="vx-number">
      <span>{label}</span>
      <input
        type="number"
        value={text}
        min={min}
        max={max}
        step={step}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
          if (event.key === 'Escape') setText(shown)
        }}
      />
    </label>
  )
}
