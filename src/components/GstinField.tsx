import { useState } from 'react'
import { checkGstin } from '../lib/gst'
import { toast } from './ui'

const PORTAL = 'https://services.gst.gov.in/services/searchtp'

/** Copies text synchronously (works inside the click, before focus moves to a new tab). */
export function copyText(text: string): boolean {
  let ok = false
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select(); ta.setSelectionRange(0, text.length)
    ok = document.execCommand('copy')
    ta.remove()
  } catch { /* ignore */ }
  navigator.clipboard?.writeText(text).catch(() => undefined)
  return ok
}

/**
 * GSTIN entry with the offline check (format, state, PAN, check digit).
 * In the browser the portal lookup opens the GST site's public search with
 * the GSTIN copied; the Android build will fill details after the user types
 * the captcha inside the app.
 */
export function GstinField({ value, onChange, onValid }: { value: string; onChange: (v: string) => void; onValid?: (stateCode: string, pan: string) => void }) {
  const c = value ? checkGstin(value) : null
  const [opened, setOpened] = useState(false)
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
        <button type="button" className="btn small" disabled={!c?.ok} onClick={() => {
          copyText(value)
          window.open(PORTAL, '_blank', 'noopener')
          setOpened(true)
          toast('GSTIN copied. Paste it on the GST site and type the captcha.')
        }}>Fetch details</button>
      </div>
      {opened && c?.ok && (
        <div className="banner info" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="grow">On the GST site, paste <b style={{ letterSpacing: 0.5 }}>{value}</b>, type the captcha, then copy the legal name and address here.</span>
          <button type="button" className="btn small" onClick={() => toast(copyText(value) ? 'GSTIN copied' : 'Select the GSTIN and copy it')}>Copy again</button>
          <button type="button" className="btn small" onClick={() => setOpened(false)}>Done</button>
        </div>
      )}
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
