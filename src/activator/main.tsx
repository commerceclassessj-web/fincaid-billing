import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-700.css'
import '../index.css'
import { download } from '../lib/exporter'
import { addDays, todayIso } from '../lib/gst'
import { cleanDeviceId, makeKey, newSigningKey, publicOf, readKey } from '../lib/licence'
import { saveExcel } from '../lib/xlsx'

/*
 * Admin Activator: runs only on the owner's laptop, fully offline.
 * The secret signing key is kept in this browser (localStorage of this file) and in a key file the owner saves.
 * Only the public key goes into the app.
 */

interface Issued { at: string; customer: string; phone: string; deviceId: string; kind: 'main' | 'addon'; plan: string; expiry: string | null; firms: number; key: string; note: string }
const LS_SECRET = 'fincaid-activator-secret'
const LS_LOG = 'fincaid-activator-log'
const PLANS: { v: string; l: string; days: number | null }[] = [
  { v: '7d', l: '7 days', days: 7 }, { v: '15d', l: '15 days', days: 15 }, { v: '1m', l: '1 month', days: 30 }, { v: '3m', l: '3 months', days: 91 },
  { v: '6m', l: '6 months', days: 182 }, { v: '1y', l: '1 year', days: 365 }, { v: 'life', l: 'Lifetime', days: null }, { v: 'custom', l: 'Custom days', days: 0 },
]

function Activator() {
  const [secret, setSecret] = useState(() => localStorage.getItem(LS_SECRET) ?? '')
  const [pub, setPub] = useState('')
  const [log, setLog] = useState<Issued[]>(() => JSON.parse(localStorage.getItem(LS_LOG) ?? '[]'))
  const [f, setF] = useState({ customer: '', phone: '', deviceId: '', kind: 'main' as 'main' | 'addon', plan: '1y', days: 30, start: todayIso(), firms: 1, note: '' })
  const [out, setOut] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { if (secret) void publicOf(secret).then(setPub).catch(() => setPub('')) }, [secret])
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })

  const create = async () => {
    if (secret && !confirm('A signing key already exists. Making a new one makes every key issued so far useless in new app builds. Continue?')) return
    const k = await newSigningKey()
    localStorage.setItem(LS_SECRET, k.secret)
    setSecret(k.secret)
    download(new Blob([JSON.stringify({ secret: k.secret, public: k.public, created: new Date().toISOString() }, null, 1)], { type: 'application/json' }), 'fincaid-signing-key.json')
    setMsg('New signing key made. The key file was downloaded: keep it on a pen drive or offline. Send only the PUBLIC key for the app build.')
  }
  const load = async (file: File) => {
    try {
      const j = JSON.parse(await file.text()) as { secret: string }
      if (!/^[0-9a-f]{64}$/.test(j.secret)) throw new Error('Not a signing key file')
      localStorage.setItem(LS_SECRET, j.secret); setSecret(j.secret); setMsg('Signing key loaded')
    } catch (e) { setMsg((e as Error).message) }
  }
  const plan = PLANS.find((p) => p.v === f.plan)!
  const days = plan.v === 'custom' ? f.days : plan.days
  const expiry = days === null ? null : addDays(f.start, days - 1)
  const idOk = cleanDeviceId(f.deviceId).length === 12

  const generate = async () => {
    try {
      const key = await makeKey({ kind: f.kind, deviceId: f.deviceId, issued: todayIso(), expiry, firms: f.firms, serial: crypto.getRandomValues(new Uint16Array(1))[0] }, secret)
      await readKey(key, [pub])
      setOut(key)
      const row: Issued = { at: new Date().toISOString(), customer: f.customer, phone: f.phone, deviceId: cleanDeviceId(f.deviceId), kind: f.kind, plan: plan.l + (plan.v === 'custom' ? ` (${f.days})` : ''), expiry, firms: f.firms, key, note: f.note }
      const next = [row, ...log]
      setLog(next); localStorage.setItem(LS_LOG, JSON.stringify(next))
    } catch (e) { setMsg((e as Error).message) }
  }
  const shareText = out ? `Your Fincaid licence key${f.kind === 'addon' ? ' (add-on firms)' : ''}:\n${out}\n\nOpen the app → More → Licence → paste the key → Activate.` : ''

  return (
    <div className="app" style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="page">
        <h1 style={{ fontSize: '1.5em', fontWeight: 800 }}>Fincaid Admin Activator</h1>
        <div className="small muted">Works offline. Keep this file and the signing key file only on your own laptop.</div>
        {msg && <div className="banner info">{msg}</div>}
        <div className="card form">
          <h2>Signing key</h2>
          {secret ? <>
            <div className="small">Public key (put this in the app build, safe to share):</div>
            <code style={{ wordBreak: 'break-all', fontSize: 12 }} data-testid="public-key">{pub}</code>
            <button className="btn small" onClick={() => void navigator.clipboard.writeText(pub).then(() => setMsg('Public key copied'))}>Copy public key</button>
          </> : <div className="banner warn">No signing key yet. Make one, or load your saved key file.</div>}
          <div className="grid2">
            <button className="btn" onClick={() => void create()}>{secret ? 'Make a new signing key' : 'Make signing key'}</button>
            <label className="btn">Load key file<input type="file" accept=".json" hidden onChange={(e) => { const x = e.target.files?.[0]; if (x) void load(x) }} /></label>
          </div>
        </div>
        {secret && <div className="card form">
          <h2>Make a licence key</h2>
          <div className="grid2">
            <label className="field"><span>Customer name</span><input className="input" value={f.customer} onChange={(e) => set({ customer: e.target.value })} /></label>
            <label className="field"><span>Phone</span><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
          </div>
          <label className="field"><span>Device ID (from the customer’s Licence screen)</span><input className="input" aria-label="Device ID" value={f.deviceId} onChange={(e) => set({ deviceId: e.target.value.toUpperCase() })} placeholder="ABCD-EFGH-JKMN" /></label>
          <div className="chips">
            <button className={`chip ${f.kind === 'main' ? 'ok' : ''}`} onClick={() => set({ kind: 'main' })}>Licence</button>
            <button className={`chip ${f.kind === 'addon' ? 'ok' : ''}`} onClick={() => set({ kind: 'addon' })}>Add-on firms</button>
          </div>
          <label className="field"><span>Validity</span>
            <select className="input" aria-label="Validity" value={f.plan} onChange={(e) => set({ plan: e.target.value })}>{PLANS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}</select></label>
          <div className="grid2">
            {plan.v === 'custom' && <label className="field"><span>Days</span><input className="input" type="number" value={f.days} onChange={(e) => set({ days: Math.max(1, Number(e.target.value)) })} /></label>}
            <label className="field"><span>Starts on</span><input className="input" type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} /></label>
            <label className="field"><span>{f.kind === 'main' ? 'Firms allowed' : 'Extra firms'}</span><input className="input" type="number" aria-label="Firms" min={1} max={250} value={f.firms} onChange={(e) => set({ firms: Math.min(250, Math.max(1, Number(e.target.value))) })} /></label>
          </div>
          <label className="field"><span>Note (payment ref etc.)</span><input className="input" value={f.note} onChange={(e) => set({ note: e.target.value })} /></label>
          <div className="small muted">{expiry ? `Valid till ${expiry}` : 'No expiry'}{f.kind === 'addon' ? ' · works together with the customer’s main licence' : ''}</div>
          <button className="btn primary" disabled={!idOk} onClick={() => void generate()}>Make key</button>
          {out && <>
            <textarea className="input" rows={3} readOnly value={out} aria-label="Generated key" />
            <div className="grid2">
              <button className="btn" onClick={() => void navigator.clipboard.writeText(out).then(() => setMsg('Key copied'))}>Copy key</button>
              <a className="btn" target="_blank" rel="noopener" href={`https://wa.me/${f.phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(shareText)}`}>Send on WhatsApp</a>
            </div>
          </>}
        </div>}
        {log.length > 0 && <div className="card">
          <div className="row between"><h2>Keys issued ({log.length})</h2>
            <button className="btn small" onClick={() => void saveExcel([{ name: 'Keys', head: ['Issued at', 'Customer', 'Phone', 'Device ID', 'Type', 'Plan', 'Valid till', 'Firms', 'Note', 'Key'], rows: log.map((r) => [r.at.slice(0, 16).replace('T', ' '), r.customer, r.phone, r.deviceId, r.kind, r.plan, r.expiry ?? 'Lifetime', r.firms, r.note, r.key]) }], `Fincaid_keys_${todayIso()}.xlsx`)}>Excel</button></div>
          <div className="list">{log.slice(0, 50).map((r) => <div key={r.key} className="list-row"><div className="grow"><div className="t">{r.customer || r.deviceId} · {r.kind === 'main' ? 'Licence' : 'Add-on'} · {r.firms} firm(s)</div><div className="s">{r.plan} · {r.expiry ? `till ${r.expiry}` : 'lifetime'} · {r.at.slice(0, 10)}</div></div></div>)}</div>
        </div>}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Activator /></StrictMode>)
