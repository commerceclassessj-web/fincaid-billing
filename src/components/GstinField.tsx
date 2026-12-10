import { useEffect, useState } from 'react'
import { checkGstin } from '../lib/gst'
import { CaptchaWrong, fetchCaptcha, lookupGstin, portalLookupAvailable, type GstDetails } from '../lib/gstPortal'
import { Sheet, toast } from './ui'

/** Captcha-only lookup inside the Android app. */
function PortalSheet({ gstin, onDone, onClose }: { gstin: string; onDone: (d: GstDetails) => void; onClose: () => void }) {
  const [img, setImg] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = async () => {
    setBusy(true); setErr(''); setCode('')
    try { setImg(await fetchCaptcha()) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async () => {
    if (!code.trim()) return
    setBusy(true); setErr('')
    try { onDone(await lookupGstin(gstin, code)) } catch (e) {
      setErr((e as Error).message)
      if (e instanceof CaptchaWrong) { setBusy(false); await load(); return }
    } finally { setBusy(false) }
  }
  return (
    <Sheet title="Fetch from GST portal" onClose={onClose}>
      <div className="form">
        <div className="small muted">GSTIN <b>{gstin}</b>. Type the characters shown below.</div>
        <div className="row" style={{ alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, minHeight: 60, background: '#fff', borderRadius: 10, border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {img ? <img src={img} alt="Captcha" style={{ maxHeight: 56, maxWidth: '100%' }} /> : <span className="small muted">{busy ? 'Loading…' : ''}</span>}
          </div>
          <button type="button" className="btn small" disabled={busy} onClick={load}>New</button>
        </div>
        <input className="input" value={code} inputMode="numeric" autoFocus placeholder="Captcha" aria-label="Captcha"
          style={{ fontSize: 20, letterSpacing: 4, textAlign: 'center' }} onChange={(e) => setCode(e.target.value.replace(/\s/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit() }} />
        {err && <div className="banner bad">{err}</div>}
        <button type="button" className="btn primary" disabled={busy || !code} onClick={submit}>{busy ? 'Please wait…' : 'Get details'}</button>
      </div>
    </Sheet>
  )
}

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
export function GstinField({ value, onChange, onValid, onFetched }: { value: string; onChange: (v: string) => void; onValid?: (stateCode: string, pan: string) => void; onFetched?: (d: GstDetails) => void }) {
  const c = value ? checkGstin(value) : null
  const [opened, setOpened] = useState(false)
  const [portal, setPortal] = useState(false)
  const native = portalLookupAvailable() && !!onFetched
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
          if (native) { setPortal(true); return }
          copyText(value)
          window.open(PORTAL, '_blank', 'noopener')
          setOpened(true)
          toast('GSTIN copied. Paste it on the GST site and type the captcha.')
        }}>Fetch details</button>
      </div>
      {portal && c?.ok && <PortalSheet gstin={value} onClose={() => setPortal(false)} onDone={(d) => {
        setPortal(false)
        onFetched?.(d)
        toast(`Filled from GST portal · ${d.status || 'status not shown'}`)
      }} />}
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
