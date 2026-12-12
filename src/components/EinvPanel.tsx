import { useState } from 'react'
import type { FirmDb } from '../db/firmDb'
import { getParty } from '../db/repo'
import type { EinvInfo, FirmProfile, PartySnapshot, TransportInfo, Voucher, VoucherLine } from '../db/types'
import { EINV_TYPES, EWB_TYPES, EWB_VEHICLE, buildEinvoice, buildEwayBill, einvBlock, ewbBlock, parseEinv, readPortalReply, type EinvInput } from '../lib/einvoice'
import { isNative, safeName } from '../lib/exporter'
import { loadPortalLogins } from '../lib/portalCreds'
import { runPortal } from '../lib/portalBot'
import { Link } from 'react-router-dom'
import { todayIso } from '../lib/gst'
import { saveJson } from '../lib/xlsx'
import { Field, Seg, Sheet, toast } from './ui'

const PORTAL_EINV = 'https://einvoice1.gst.gov.in'
const PORTAL_EWB = 'https://ewaybillgst.gov.in'

export function EinvPanel({ db, profile, v, lines, party, onSaved }: { db: FirmDb; profile: FirmProfile; v: Voucher & { lines: VoucherLine[] }; lines: VoucherLine[]; party: PartySnapshot; onSaved: () => void }) {
  const [sheet, setSheet] = useState<'ewb' | 'enter' | null>(null)
  if (profile.gstType !== 'regular' || v.status !== 'active') return null
  const isEinvType = (EINV_TYPES as readonly string[]).includes(v.type)
  const isEwbType = (EWB_TYPES as readonly string[]).includes(v.type)
  if (!isEinvType && !isEwbType) return null
  const info = parseEinv(v)
  const x: EinvInput = { v, lines, profile, party, partyRec: v.party_id ? getParty(db, v.party_id) ?? null : null }
  const showEinv = !!profile.einvoice && isEinvType && !!party.gstin
  const eBlock = einvBlock(x)
  const wBlock = isEwbType ? ewbBlock(x) : 'n/a'
  if (!showEinv && wBlock === 'n/a') return null
  const save = (patch: Partial<EinvInfo>) => {
    const next = { ...info, ...patch }
    db.run('UPDATE vouchers SET einv = ? WHERE id = ?', [JSON.stringify(next), v.id])
    onSaved()
  }
  const base = safeName(v.number)
  const native = isNative()
  const portal = async (kind: 'ewb' | 'einv', json: unknown) => {
    const logins = await loadPortalLogins(db.firmId)
    const login = kind === 'ewb' ? logins.ewb : logins.einv ?? logins.ewb
    if (!login) toast('Tip: save your portal login in More → Portal login to skip typing it')
    try {
      await runPortal({ kind, login, json, docNo: v.number, onResult: (r) => { save(r); toast(kind === 'ewb' ? `E-way bill ${r.ewbNo} saved on the bill` : 'IRN saved on the bill') }, onDiag: () => toast('Page report saved (More → Portal login)') })
    } catch (e) { toast(`Could not open the portal: ${(e as Error).message}`) }
  }

  return (
    <div className="card no-print">
      <h2>E-invoice and e-way bill</h2>
      {info.irn && <div className="muted" style={{ fontSize: '0.85em', wordBreak: 'break-all' }}>IRN {info.irn}{info.ackNo ? ` · Ack ${info.ackNo}` : ''}</div>}
      {info.ewbNo && <div className="muted" style={{ fontSize: '0.85em' }}>E-way bill {info.ewbNo}{info.ewbDt ? ` · ${info.ewbDt}` : ''}</div>}
      {showEinv && eBlock && <div className="banner warn">{eBlock}</div>}
      {info.irn && !info.signedQr && <div className="banner warn">The signed QR is not on this bill yet. Download the e-invoice (JSON or Excel) from the portal and pick it under “Edit IRN / EWB” so the QR prints.</div>}
      {wBlock && wBlock !== 'n/a' && isEwbType && <div className="muted" style={{ fontSize: '0.85em' }}>E-way bill: {wBlock}</div>}
      {isEwbType && !wBlock && v.total <= 50000 && !info.ewbNo && <div className="muted" style={{ fontSize: '0.85em' }}>Value is ₹50,000 or less, so an e-way bill is usually not needed.</div>}
      <div className="grid2" style={{ marginTop: 8 }}>
        {showEinv && !eBlock && native && !info.irn && <button className="btn primary" onClick={() => void portal('einv', buildEinvoice(x))}>Generate IRN on portal</button>}
        {showEinv && !eBlock && <button className="btn" onClick={() => saveJson(buildEinvoice(x), `EINV_${base}.json`).then(() => toast('E-invoice JSON ready'))}>e-Invoice JSON</button>}
        {showEinv && !native && <a className="btn" href={PORTAL_EINV} target="_blank" rel="noopener">Open e-invoice portal</a>}
        {isEwbType && !wBlock && <button className={`btn ${native && !info.ewbNo ? 'primary' : ''}`} onClick={() => setSheet('ewb')}>{native ? 'E-way bill' : 'e-Way Bill JSON'}</button>}
        {isEwbType && !wBlock && !native && <a className="btn" href={PORTAL_EWB} target="_blank" rel="noopener">Open e-way bill portal</a>}
        <button className="btn" onClick={() => setSheet('enter')}>{info.irn || info.ewbNo ? 'Edit IRN / EWB' : 'Enter IRN / e-way bill no'}</button>
      </div>
      {(showEinv || isEwbType) && <div className="muted" style={{ fontSize: '0.8em', marginTop: 6 }}>{native ? <>The portal opens inside the app with your login filled (<Link className="link" to="/settings/portal">portal login</Link>). Type the captcha/OTP, tap Upload and Generate; the number comes back to this bill by itself.</> : 'Upload the JSON on the portal under Bulk upload, then bring back the IRN / e-way bill number here (paste or pick the portal’s reply file) so they print on the invoice.'}</div>}
      {sheet === 'ewb' && <EwbSheet info={info} native={native} onClose={() => setSheet(null)} onMake={(t, how) => { save({ transport: t }); setSheet(null); if (how === 'portal') void portal('ewb', buildEwayBill(x, t)); else void saveJson(buildEwayBill(x, t), `EWB_${base}.json`).then(() => toast('E-way bill JSON ready')) }} />}
      {sheet === 'enter' && <EnterSheet info={info} docNo={v.number} onClose={() => setSheet(null)} onSave={(p) => { save(p); setSheet(null); toast('Saved on the bill') }} />}
    </div>
  )
}

function EwbSheet({ info, native, onClose, onMake }: { info: EinvInfo; native: boolean; onClose: () => void; onMake: (t: TransportInfo, how: 'portal' | 'json') => void }) {
  const [t, setT] = useState<TransportInfo>(info.transport ?? { mode: '1', vehicleNo: '', distance: 0, transporterId: '', transporterName: '', docNo: '', docDate: todayIso() })
  const set = (p: Partial<TransportInfo>) => setT({ ...t, ...p })
  const veh = t.vehicleNo.replace(/[\s-]/g, '').toUpperCase()
  const vehBad = t.mode === '1' && veh && !EWB_VEHICLE.test(veh)
  const ok = t.mode === '1' ? !!veh || !!t.transporterId : !!t.docNo
  return (
    <Sheet title="Transport details" onClose={onClose}>
      <div className="form">
        <Field label="Mode"><Seg value={t.mode} onChange={(m) => set({ mode: m })} options={[{ v: '1', l: 'Road' }, { v: '2', l: 'Rail' }, { v: '3', l: 'Air' }, { v: '4', l: 'Ship' }]} /></Field>
        {t.mode === '1' && <Field label="Vehicle number" hint={vehBad ? 'Looks wrong; format like MH12AB1234' : 'Leave empty if the transporter will add it (Part B)'}><input className="input" aria-label="Vehicle number" value={t.vehicleNo} onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} placeholder="MH12AB1234" /></Field>}
        <Field label="Distance in km" hint="0 lets the portal work it out from the pincodes"><input className="input" type="number" inputMode="numeric" aria-label="Distance" value={t.distance || ''} onChange={(e) => set({ distance: Number(e.target.value) })} /></Field>
        <Field label="Transporter ID (GSTIN or TRANSIN)"><input className="input" value={t.transporterId} onChange={(e) => set({ transporterId: e.target.value.toUpperCase() })} /></Field>
        <Field label="Transporter name"><input className="input" value={t.transporterName} onChange={(e) => set({ transporterName: e.target.value })} /></Field>
        <div className="grid2">
          <Field label={t.mode === '1' ? 'LR / GR number' : 'RR / airway bill / BL no'}><input className="input" value={t.docNo} onChange={(e) => set({ docNo: e.target.value })} /></Field>
          <Field label="Date"><input className="input" type="date" value={t.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
        </div>
        {native && <button className="btn primary" disabled={!ok} onClick={() => onMake({ ...t, vehicleNo: veh }, 'portal')}>Generate on portal</button>}
        <button className={`btn ${native ? '' : 'primary'}`} disabled={!ok} onClick={() => onMake({ ...t, vehicleNo: veh }, 'json')}>{native ? 'Only download JSON' : 'Make e-way bill JSON'}</button>
      </div>
    </Sheet>
  )
}

function EnterSheet({ info, docNo, onClose, onSave }: { info: EinvInfo; docNo: string; onClose: () => void; onSave: (p: Partial<EinvInfo>) => void }) {
  const [f, setF] = useState<EinvInfo>({ ...info })
  const [paste, setPaste] = useState('')
  const absorb = (text: string) => {
    const got = readPortalReply(text, docNo)
    if (!Object.keys(got).length) { toast('Could not find IRN or e-way bill number in that'); return }
    setF((o) => ({ ...o, ...got }))
    toast(`Found ${Object.keys(got).join(', ')}`)
  }
  const set = (p: Partial<EinvInfo>) => setF({ ...f, ...p })
  return (
    <Sheet title="IRN and e-way bill" onClose={onClose}>
      <div className="form">
        <Field label="Paste the portal reply" hint="JSON from the e-invoice or e-way bill portal, or any text with the IRN and signed QR">
          <textarea className="input" rows={3} aria-label="Portal reply" value={paste} onChange={(e) => setPaste(e.target.value)} />
        </Field>
        <div className="grid2">
          <button className="btn" disabled={!paste.trim()} onClick={() => absorb(paste)}>Read pasted text</button>
          <label className="btn">Pick reply file<input type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) absorb(await file.text()) }} /></label>
        </div>
        <Field label="IRN"><input className="input" aria-label="IRN" value={f.irn ?? ''} onChange={(e) => set({ irn: e.target.value.trim() })} /></Field>
        <div className="grid2">
          <Field label="Ack no"><input className="input" aria-label="Ack no" value={f.ackNo ?? ''} onChange={(e) => set({ ackNo: e.target.value.trim() })} /></Field>
          <Field label="Ack date"><input className="input" value={f.ackDt ?? ''} onChange={(e) => set({ ackDt: e.target.value })} placeholder="2026-12-10 11:30" /></Field>
        </div>
        <Field label="Signed QR code" hint={f.signedQr ? `${f.signedQr.length} characters; it prints as the e-invoice QR` : 'Long text starting with eyJ…'}><textarea className="input" rows={2} value={f.signedQr ?? ''} onChange={(e) => set({ signedQr: e.target.value.trim() })} /></Field>
        <div className="grid2">
          <Field label="E-way bill no"><input className="input" aria-label="E-way bill no" inputMode="numeric" value={f.ewbNo ?? ''} onChange={(e) => set({ ewbNo: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="EWB date"><input className="input" value={f.ewbDt ?? ''} onChange={(e) => set({ ewbDt: e.target.value })} /></Field>
        </div>
        {f.irn && f.irn.length !== 64 && <div className="banner warn">An IRN is 64 characters; this one has {f.irn.length}.</div>}
        <button className="btn primary" onClick={() => onSave(f)}>Save on the bill</button>
      </div>
    </Sheet>
  )
}
