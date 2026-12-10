import { useState } from 'react'
import { BRAND } from '../config/brand'
import { LICENCE_CONTACT } from '../config/licenceKeys'
import { Field, TopBar, toast } from '../components/ui'
import { fmtDate } from '../lib/gst'
import { TRIAL_DAYS, useApp } from '../state/app'

export default function Licence() {
  const { licence, install, firms, licenceKeys, addLicenceKey, profile } = useApp()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const active = firms.filter((f) => !f.archived).length
  const licensed = licence.status === 'licensed'
  const title = { trial: 'Trial period', expired: 'Trial over', licensed: licence.plan === 'Lifetime' ? 'Lifetime licence' : 'Licensed', lapsed: 'Licence expired' }[licence.status]
  const tone = licensed ? { background: 'var(--ok-bg, #DCFCE7)', color: 'var(--ok, #166534)' } : { background: 'var(--warn-bg)', color: 'var(--warn)' }
  const deviceId = install?.deviceId ?? ''

  const activate = async () => {
    setBusy(true)
    try {
      const k = await addLicenceKey(key)
      setKey('')
      toast(k.kind === 'addon' ? `Added ${k.firms} more firm${k.firms > 1 ? 's' : ''}` : `Licence active${k.expiry ? ` till ${fmtDate(k.expiry)}` : ' for lifetime'}`)
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  const requestText = `Please send a ${BRAND.appName} licence key.\nDevice ID: ${deviceId}\nFirm: ${profile?.name ?? ''}${profile?.gstin ? `\nGSTIN: ${profile.gstin}` : ''}\nFirms needed: ${Math.max(active, 1)}\nStatus: ${title}`
  const request = (via: 'wa' | 'mail') => {
    const url = via === 'wa'
      ? `https://wa.me/${LICENCE_CONTACT.whatsapp}?text=${encodeURIComponent(requestText)}`
      : `mailto:${LICENCE_CONTACT.email}?subject=${encodeURIComponent(`${BRAND.appName} licence key`)}&body=${encodeURIComponent(requestText)}`
    window.open(url, '_blank', 'noopener')
  }

  return (
    <>
      <TopBar title="Licence" />
      <div className="page">
        <div className="card" style={tone}>
          <div className="small" style={{ fontWeight: 700, letterSpacing: 0.5 }}>STATUS</div>
          <div style={{ fontSize: '1.5em', fontWeight: 800, marginTop: 4 }}>{title}</div>
          {licence.status === 'trial' && <>
            <div className="small">{licence.daysLeft} of {TRIAL_DAYS} days left</div>
            <div style={{ height: 8, background: 'rgba(120,53,15,0.15)', borderRadius: 6, marginTop: 10 }}>
              <div style={{ width: `${Math.min(100, ((TRIAL_DAYS - licence.daysLeft) / TRIAL_DAYS) * 100)}%`, height: 8, background: '#B45309', borderRadius: 6 }} />
            </div>
          </>}
          {licensed && <div className="small">{licence.expiry ? `Valid till ${fmtDate(licence.expiry)} (${licence.daysLeft} days left)` : 'No expiry'}</div>}
          {licence.status === 'lapsed' && licence.expiry && <div className="small">Ended on {fmtDate(licence.expiry)}. The app keeps working; documents carry a watermark until you renew.</div>}
          <div className="small" style={{ marginTop: 10 }}>Firms: {active} of {licence.maxFirms} used{licensed ? '' : ' · Documents show a watermark'}</div>
        </div>
        <div className="card">
          <div className="small muted">Your Device ID</div>
          <div className="row between">
            <b style={{ fontSize: '1.2em', letterSpacing: 1 }} data-testid="device-id">{deviceId}</b>
            <button className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(deviceId); toast('Copied') } catch { toast('Copy not allowed here') } }}>Copy</button>
          </div>
          <div className="grid2" style={{ marginTop: 10 }}>
            <button className="btn" onClick={() => request('wa')}>Request key on WhatsApp</button>
            <button className="btn" onClick={() => request('mail')}>Request key by email</button>
          </div>
        </div>
        <div className="card form">
          <h2>Enter licence key</h2>
          <Field label="Licence or add-on key" hint="Paste the whole key you received. It works offline and only on this phone."><textarea className="input" rows={3} aria-label="Licence key" value={key} onChange={(e) => setKey(e.target.value)} /></Field>
          <button className="btn primary" disabled={busy || key.replace(/[^0-9A-Za-z]/g, '').length < 100} onClick={() => void activate()}>Activate</button>
        </div>
        {licenceKeys.length > 0 && (
          <div className="card">
            <h2>Keys on this phone</h2>
            <div className="list">
              {licenceKeys.map((k) => (
                <div key={k.raw} className="list-row">
                  <div className="grow"><div className="t">{k.kind === 'main' ? `Licence, ${k.firms} firm${k.firms > 1 ? 's' : ''}` : `Add-on, ${k.firms} more firm${k.firms > 1 ? 's' : ''}`}</div>
                    <div className="s">Issued {fmtDate(k.issued)} · {k.expiry ? `till ${fmtDate(k.expiry)}` : 'lifetime'}</div></div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
