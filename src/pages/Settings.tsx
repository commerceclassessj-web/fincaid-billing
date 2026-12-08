import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GstinField } from '../components/GstinField'
import { Field, Seg, Toggle, TopBar, toast } from '../components/ui'
import {
  formatNumber, getInvoiceSettings, getNumbering, missingNumbers, saveInvoiceSettings, saveNumbering, saveProfile,
} from '../db/repo'
import { VOUCHER_LABEL, type FirmProfile, type InvoiceSettings, type Numbering, type VoucherType } from '../db/types'
import { checkGstin, fyOf, stateOptions, todayIso } from '../lib/gst'
import { THEMES, useApp, useFirm, type ThemeId } from '../state/app'
import { TEMPLATE_LIST } from '../templates/list'
import { ACTIONS, DEFAULT_CARDS } from './Home'

export function Appearance() {
  const { settings, updateSettings } = useApp()
  return (
    <>
      <TopBar title="Appearance" />
      <div className="page">
        <div className="card">
          <h2>Theme colour</h2>
          <div className="grid3">
            {(Object.keys(THEMES) as ThemeId[]).map((k) => (
              <button key={k} className="card" onClick={() => updateSettings({ theme: k })}
                style={{ border: `2px solid ${settings.theme === k ? THEMES[k].accent : 'var(--line)'}`, cursor: 'pointer', textAlign: 'center' }}>
                <span style={{ display: 'block', height: 36, borderRadius: 10, background: THEMES[k].accent }} />
                <div style={{ fontWeight: 700, marginTop: 6 }}>{THEMES[k].name}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="card">
          <Toggle label="Dark mode" checked={settings.dark} onChange={(v) => updateSettings({ dark: v })} />
          <div className="field" style={{ marginTop: 12 }}><span>Screen density</span>
            <Seg value={settings.density} onChange={(v) => updateSettings({ density: v })} options={[{ v: 'comfortable', l: 'Comfortable' }, { v: 'compact', l: 'Compact' }]} /></div>
          <div className="field" style={{ marginTop: 12 }}><span>Text size</span>
            <Seg value={settings.textSize} onChange={(v) => updateSettings({ textSize: v })} options={[{ v: 'small', l: 'Small' }, { v: 'medium', l: 'Medium' }, { v: 'large', l: 'Large' }]} /></div>
        </div>
      </div>
    </>
  )
}

export function HomeCards() {
  const { settings, updateSettings } = useApp()
  const cards = settings.homeCards ?? DEFAULT_CARDS
  const move = (k: string, dir: -1 | 1) => {
    const i = cards.indexOf(k)
    const j = i + dir
    if (j < 0 || j >= cards.length) return
    const n = [...cards]; [n[i], n[j]] = [n[j], n[i]]
    updateSettings({ homeCards: n })
  }
  return (
    <>
      <TopBar title="Home cards" sub="Turn cards on or off and change their order" />
      <div className="page">
        <div className="list">
          {Object.entries(ACTIONS).map(([k, a]) => {
            const on = cards.includes(k)
            return (
              <div key={k} className="list-row" style={{ cursor: 'default' }}>
                <div className="grow t">{a.label}</div>
                {on && <><button className="icon-btn" aria-label="Move up" onClick={() => move(k, -1)}>↑</button><button className="icon-btn" aria-label="Move down" onClick={() => move(k, 1)}>↓</button></>}
                <label className="toggle" style={{ border: 0 }}><input type="checkbox" checked={on} aria-label={`Show ${a.label}`}
                  onChange={(e) => updateSettings({ homeCards: e.target.checked ? [...cards, k] : cards.filter((x) => x !== k) })} /></label>
              </div>
            )
          })}
        </div>
        <button className="btn" onClick={() => updateSettings({ homeCards: null })}>Reset to default</button>
      </div>
    </>
  )
}

function readImage(file: File, max = 400): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      resolve(c.toDataURL('image/png'))
      URL.revokeObjectURL(img.src)
    }
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

export function FirmProfileSettings() {
  const { db, profile, refreshProfile, renameFirmEntry } = useFirm()
  const [p, setP] = useState<FirmProfile>(profile)
  const set = (x: Partial<FirmProfile>) => setP((o) => ({ ...o, ...x }))
  const nav = useNavigate()
  const save = async () => {
    if (!p.name.trim()) return toast('Enter the business name')
    if (p.gstin && !checkGstin(p.gstin).ok) return toast('GSTIN is not valid')
    saveProfile(db, p)
    await renameFirmEntry(db.firmId, p.name, p.gstin)
    refreshProfile()
    toast('Firm profile saved')
    nav(-1)
  }
  const pick = (key: 'logo' | 'signature') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) set({ [key]: await readImage(f, key === 'logo' ? 300 : 400) })
  }
  return (
    <>
      <TopBar title="Firm profile" />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="card form">
          <Field label="Business name"><input value={p.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <GstinField value={p.gstin} onChange={(v) => set({ gstin: v })} onValid={(st, pan) => set({ stateCode: st, pan })} />
          <Field label="Legal name"><input value={p.legalName} onChange={(e) => set({ legalName: e.target.value })} /></Field>
          <Field label="State"><select value={p.stateCode} onChange={(e) => set({ stateCode: e.target.value })}>{stateOptions.filter((s) => Number(s.code) < 90).map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}</select></Field>
          <Field label="Address"><textarea value={p.address} onChange={(e) => set({ address: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="City"><input value={p.city} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="PIN code"><input value={p.pincode} onChange={(e) => set({ pincode: e.target.value })} /></Field>
          </div>
          <div className="grid2">
            <Field label="Phone"><input value={p.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
            <Field label="Email"><input value={p.email} onChange={(e) => set({ email: e.target.value })} /></Field>
          </div>
          <Field label="GST registration"><Seg value={p.gstType} onChange={(v) => set({ gstType: v })} options={[{ v: 'regular', l: 'Regular' }, { v: 'composition', l: 'Composition' }]} /></Field>
          <Field label="HSN digits"><Seg value={String(p.hsnDigits) as '4' | '6'} onChange={(v) => set({ hsnDigits: Number(v) as 4 | 6 })} options={[{ v: '4', l: '4 digits' }, { v: '6', l: '6 digits' }]} /></Field>
        </div>
        <div className="card form">
          <h2>Logo and signature</h2>
          <div className="grid2">
            <label className="btn" style={{ borderStyle: 'dashed' }}>{p.logo ? <img src={p.logo} alt="Logo" style={{ height: 32 }} /> : 'Upload logo'}<input type="file" accept="image/*" hidden onChange={pick('logo')} /></label>
            <label className="btn" style={{ borderStyle: 'dashed' }}>{p.signature ? <img src={p.signature} alt="Signature" style={{ height: 32 }} /> : 'Upload signature'}<input type="file" accept="image/*" hidden onChange={pick('signature')} /></label>
          </div>
          {(p.logo || p.signature) && <button className="link small" onClick={() => set({ logo: '', signature: '' })}>Remove both</button>}
        </div>
        <div className="card form">
          <h2>Bank and UPI</h2>
          <div className="grid2">
            <Field label="Bank name"><input value={p.bank.bankName} onChange={(e) => set({ bank: { ...p.bank, bankName: e.target.value } })} /></Field>
            <Field label="Branch"><input value={p.bank.branch} onChange={(e) => set({ bank: { ...p.bank, branch: e.target.value } })} /></Field>
          </div>
          <div className="grid2">
            <Field label="Account number"><input value={p.bank.account} onChange={(e) => set({ bank: { ...p.bank, account: e.target.value } })} /></Field>
            <Field label="IFSC"><input value={p.bank.ifsc} onChange={(e) => set({ bank: { ...p.bank, ifsc: e.target.value.toUpperCase() } })} /></Field>
          </div>
          <Field label="UPI ID"><input value={p.bank.upi} onChange={(e) => set({ bank: { ...p.bank, upi: e.target.value } })} /></Field>
          <Field label="Terms and conditions"><textarea rows={4} value={p.terms} onChange={(e) => set({ terms: e.target.value })} /></Field>
        </div>
      </div>
      <div className="footer-bar"><button className="btn grow" onClick={() => nav(-1)}>Cancel</button><button className="btn primary grow" onClick={save}>Save</button></div>
    </>
  )
}

const SWATCHES = ['#4338CA', '#0F766E', '#C2410C', '#9F1239', '#15803D', '#334155', '#0369A1', '#7E22CE']
const SHOW_LABELS: [keyof InvoiceSettings['show'], string][] = [
  ['logo', 'Logo'], ['bank', 'Bank details'], ['upi', 'UPI payment QR code'], ['terms', 'Terms and conditions'], ['hsn', 'HSN/SAC column'],
  ['discount', 'Discount column'], ['prevBalance', 'Previous balance'], ['copyLabel', 'Original / Duplicate label'], ['signature', 'Signature image'],
]

export function InvoiceDesign() {
  const { db, bump } = useFirm()
  const [s, setS] = useState<InvoiceSettings>(getInvoiceSettings(db))
  const [newField, setNewField] = useState('')
  const update = (x: Partial<InvoiceSettings>) => { const n = { ...s, ...x }; setS(n); saveInvoiceSettings(db, n); bump() }
  return (
    <>
      <TopBar title="Invoice design" sub="Changes apply to all documents of this firm" />
      <div className="page">
        <div className="card">
          <h2>Template</h2>
          <div className="grid2">
            {TEMPLATE_LIST.map((t) => (
              <button key={t.id} className="btn" style={{ borderColor: s.template === t.id ? 'var(--accent)' : undefined, borderWidth: 2, flexDirection: 'column', minHeight: 60, gap: 0 }} onClick={() => update({ template: t.id })}>
                {t.name}<span className="small muted" style={{ fontWeight: 500 }}>{t.paper}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="card">
          <h2>Document colour</h2>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {SWATCHES.map((c) => <button key={c} aria-label={`Colour ${c}`} onClick={() => update({ color: c })} style={{ width: 40, height: 40, borderRadius: '50%', background: c, border: `3px solid ${s.color === c ? 'var(--ink)' : 'var(--card)'}`, cursor: 'pointer' }} />)}
          </div>
        </div>
        <div className="card">
          <h2>Show on documents</h2>
          {SHOW_LABELS.map(([k, l]) => <Toggle key={k} label={l} checked={s.show[k]} onChange={(v) => update({ show: { ...s.show, [k]: v } })} />)}
        </div>
        <div className="card form">
          <h2>Extra fields on invoices</h2>
          <div className="chips">{s.customFields.map((f) => <button key={f} className="chip" onClick={() => update({ customFields: s.customFields.filter((x) => x !== f) })}>{f} ✕</button>)}</div>
          <div className="row"><input className="input" placeholder="e.g. Transporter, PO No" value={newField} onChange={(e) => setNewField(e.target.value)} />
            <button className="btn" onClick={() => { if (newField.trim()) { update({ customFields: [...s.customFields, newField.trim()] }); setNewField('') } }}>Add</button></div>
        </div>
        <p className="small muted">Logo, signature, bank details and terms are set in <Link className="link" to="/settings/firm">Firm profile</Link>.</p>
      </div>
    </>
  )
}

const NUM_TYPES: VoucherType[] = ['sale', 'purchase', 'sale_return', 'purchase_return', 'quotation', 'proforma', 'challan']

export function NumberingSettings() {
  const { db } = useFirm()
  const [n, setN] = useState<Numbering>(getNumbering(db))
  const fy = fyOf(todayIso()).label
  const nav = useNavigate()
  return (
    <>
      <TopBar title="Invoice numbering" sub="Use {FY} where the financial year should appear" />
      <div className="page" style={{ paddingBottom: 120 }}>
        {NUM_TYPES.map((t) => (
          <div key={t} className="card form">
            <h2>{VOUCHER_LABEL[t]}</h2>
            <div className="grid2">
              <Field label="Prefix"><input value={n[t].prefix} onChange={(e) => setN({ ...n, [t]: { ...n[t], prefix: e.target.value.toUpperCase() } })} /></Field>
              <Field label="Digits"><select value={n[t].padding} onChange={(e) => setN({ ...n, [t]: { ...n[t], padding: Number(e.target.value) } })}>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select></Field>
            </div>
            <div className="small muted">Example: <b>{formatNumber(n[t], fy, 1)}</b>{t === 'sale' && formatNumber(n[t], fy, 1).length > 16 ? ' · too long, GST allows 16 characters' : ''}</div>
          </div>
        ))}
      </div>
      <div className="footer-bar"><button className="btn grow" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn primary grow" onClick={() => { saveNumbering(db, n); toast('Numbering saved'); nav(-1) }}>Save</button></div>
    </>
  )
}

export function MissingNumbers() {
  const { db, version } = useFirm()
  const fy = fyOf(todayIso()).label
  const rows = useMemo(() => (['sale', 'purchase', 'sale_return'] as VoucherType[]).map((t) => ({ t, list: missingNumbers(db, t, fy) })), [db, fy, version])
  return (
    <>
      <TopBar title="Skipped numbers" sub={`FY 20${fy}`} />
      <div className="page">
        <p className="small muted" style={{ margin: 0 }}>These numbers were skipped and are reserved. Fill them before filing GSTR-1, or mark them cancelled.</p>
        {rows.map(({ t, list }) => (
          <div key={t} className="card">
            <h2>{VOUCHER_LABEL[t]}</h2>
            {list.length === 0 ? <div className="small muted">No gaps</div> : (
              <div className="chips">{list.map((num) => <Link key={num} className="chip warn" to={`/voucher/new/${t}?number=${encodeURIComponent(num)}`}>{num}</Link>)}</div>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
