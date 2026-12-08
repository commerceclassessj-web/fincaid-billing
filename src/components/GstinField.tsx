import { checkGstin } from '../lib/gst'
import { toast } from './ui'

const PORTAL = 'https://services.gst.gov.in/services/searchtp'

/**
 * GSTIN entry with the offline check (format, state, PAN, check digit).
 * In the browser the portal lookup opens the GST site's public search with
 * the GSTIN copied; the Android build will fill details after the user types
 * the captcha inside the app.
 */
export function GstinField({ value, onChange, onValid }: { value: string; onChange: (v: string) => void; onValid?: (stateCode: string, pan: string) => void }) {
  const c = value ? checkGstin(value) : null
  return (
    <div className="field">
      <span>GSTIN</span>
      <div className="row">
        <input className="input" value={value} maxLength={15} placeholder="15-character GSTIN (optional)"
          style={{ textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: 600, borderColor: c ? (c.ok ? 'var(--ok)' : 'var(--bad)') : undefined }}
          onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/\s/g, '')
            onChange(v)
            const r = checkGstin(v)
            if (r.ok && r.stateCode && r.pan) onValid?.(r.stateCode, r.pan)
          }} />
        <button type="button" className="btn small" disabled={!c?.ok} onClick={async () => {
          try { await navigator.clipboard.writeText(value) } catch { /* clipboard may be blocked */ }
          window.open(PORTAL, '_blank', 'noopener')
          toast('GSTIN copied. Paste it on the GST site, type the captcha, then copy the name and address here.')
        }}>Fetch details</button>
      </div>
      {c && (
        <div className="chips">
          <span className={`chip ${c.formatOk ? 'ok' : 'bad'}`}>{c.formatOk ? 'Format valid' : c.message}</span>
          {c.formatOk && <span className={`chip ${c.checksumOk ? 'ok' : 'bad'}`}>{c.checksumOk ? 'Check digit OK' : 'Check digit wrong'}</span>}
          {c.stateName && <span className="chip info">State {c.stateCode} {c.stateName}</span>}
          {c.pan && c.formatOk && <span className="chip">PAN {c.pan}</span>}
        </div>
      )}
    </div>
  )
}
