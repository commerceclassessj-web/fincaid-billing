import { presets, type Period } from '../lib/period'

export function PeriodBar({ value, onChange, single }: { value: Period; onChange: (p: Period) => void; single?: boolean }) {
  return (
    <div className="card form no-print" style={{ gap: 8 }}>
      <div className="chips">
        {presets().map((x) => (
          <button key={x.label} type="button" className={`chip ${x.p.from === value.from && x.p.to === value.to ? 'ok' : ''}`} onClick={() => onChange(x.p)}>{x.label}</button>
        ))}
      </div>
      <div className="grid2">
        {!single && <label className="field"><span>From</span><input type="date" value={value.from} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} /></label>}
        <label className="field"><span>{single ? 'As on' : 'To'}</span><input type="date" value={value.to} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} /></label>
      </div>
    </div>
  )
}
