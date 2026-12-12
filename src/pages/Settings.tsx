import { BankFields } from '../components/BankFields'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GstinField } from '../components/GstinField'
import { Field, Seg, Toggle, TopBar, toast } from '../components/ui'
import {
  getInvoiceSettings, getSeriesMap, missingNumbers, saveInvoiceSettings, saveProfile, saveSeriesMap, type SeriesMap,
} from '../db/repo'
import { defaultSeries, validateFormat, type Series } from '../lib/numbering'
import { SeriesEditor } from './Setup'
import { VOUCHER_LABEL, type FirmProfile, type InvoiceSettings, type VoucherType } from '../db/types'
import { checkGstin, fyOf, stateOptions, todayIso } from '../lib/gst'
import { THEMES, useApp, useFirm, type ThemeId } from '../state/app'
import { TEMPLATE_LIST } from '../templates/list'
import { BLOCK_LABEL, DEFAULT_LAYOUT, FULL_ONLY, REQUIRED, normLayout, type LayoutBlock } from '../templates/layout'
import { sampleDoc } from '../templates/sample'
import { ScaledDoc } from '../components/ScaledDoc'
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
    if (p.gstType !== 'unregistered' && !p.gstin) return toast('Enter the GSTIN, or choose Not registered')
    saveProfile(db, { ...p, gstin: p.gstType === 'unregistered' ? '' : p.gstin })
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
          <GstinField value={p.gstin} onChange={(v) => set({ gstin: v })} onValid={(st, pan) => set({ stateCode: st, pan, gstType: p.gstType === 'unregistered' ? 'regular' : p.gstType })}
            onFetched={(g) => set({ name: p.name || g.tradeName, legalName: g.legalName, address: g.address || p.address, city: g.city || p.city, pincode: g.pincode || p.pincode, stateCode: g.stateCode, gstType: /composition/i.test(g.taxpayerType) ? 'composition' : 'regular' })} />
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
        </div>
        <div className="card form">
          <h2>GST and business</h2>
          <Field label="GST registration" hint={p.gstType === 'unregistered' ? 'Bills print as plain Invoice with no GST columns or details' : p.gstType === 'composition' ? 'Sales print as Bill of Supply without tax' : 'Tax Invoice with CGST/SGST or IGST'}>
            <Seg value={p.gstType} onChange={(v) => set({ gstType: v })} options={[{ v: 'regular', l: 'Regular' }, { v: 'composition', l: 'Composition' }, { v: 'unregistered', l: 'Not registered' }]} />
          </Field>
          {p.gstType !== 'unregistered' && <Field label="HSN digits"><Seg value={String(p.hsnDigits) as '4' | '6'} onChange={(v) => set({ hsnDigits: Number(v) as 4 | 6 })} options={[{ v: '4', l: '4 digits' }, { v: '6', l: '6 digits' }]} /></Field>}
          <Field label="You sell"><Seg value={p.businessType} onChange={(v) => set({ businessType: v })} options={[{ v: 'goods', l: 'Goods' }, { v: 'services', l: 'Services' }, { v: 'both', l: 'Both' }]} /></Field>
          <Field label="How will you use the app?" hint={p.mode === 'full' ? 'Everything: ledgers, journal, contra, trial balance, P&L, balance sheet' : 'Simple: bills, stock, receipts, payments and party ledgers. You can switch any time; no data is lost'}>
            <Seg value={p.mode} onChange={(v) => set({ mode: v })} options={[{ v: 'billing', l: 'Billing only' }, { v: 'full', l: 'Full accounting' }]} />
          </Field>
          {p.businessType !== 'services' && <Toggle label="Track stock" checked={p.trackStock} onChange={(v) => set({ trackStock: v })} />}
          {p.businessType !== 'services' && <>
            <div className="small" style={{ fontWeight: 700, marginTop: 6 }}>Optional item features</div>
            <Toggle label="Batch and expiry" sub="Batch number and expiry month on each bill line; batch-wise stock with expiry alerts" checked={!!p.features?.batch} onChange={(v) => set({ features: { ...p.features, batch: v } })} />
            <Toggle label="Barcode" sub="Barcode on items; scan with the camera or a scanner to add items to a bill" checked={!!p.features?.barcode} onChange={(v) => set({ features: { ...p.features, barcode: v } })} />
            <Toggle label="Second unit" sub="Sell or buy in another unit, e.g. 1 BOX = 12 PCS; stock stays in the main unit" checked={!!p.features?.altUnit} onChange={(v) => set({ features: { ...p.features, altUnit: v } })} />
          </>}
          {p.gstType === 'regular' && <Toggle label="E-invoicing applies to this firm" sub="Needed when yearly turnover crossed ₹5 crore in any year since 2017-18. Shows e-invoice JSON and IRN fields on B2B bills" checked={!!p.einvoice} onChange={(v) => set({ einvoice: v })} />}
          {p.gstType === 'regular' && <Toggle label="Reverse charge option on sales bills" sub="Turn on only if you supply services notified under reverse charge" checked={p.showReverseCharge} onChange={(v) => set({ showReverseCharge: v })} />}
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
            <BankFields bank={p.bank} onChange={(b) => set({ bank: b })} />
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
  ['discount', 'Discount column'], ['mrp', 'MRP column'], ['prevBalance', 'Previous balance'], ['copyLabel', 'Original / Duplicate label'], ['signature', 'Signature image'],
]

function LayoutEditor({ value, onChange }: { value: LayoutBlock[]; onChange: (l: LayoutBlock[]) => void }) {
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= value.length) return
    const n = [...value]; [n[i], n[j]] = [n[j], n[i]]; onChange(n)
  }
  const patch = (i: number, x: Partial<LayoutBlock>) => onChange(value.map((b, k) => (k === i ? { ...b, ...x } : b)))
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Page layout (A4 / A5 Classic)</h2>
        <button className="link small" onClick={() => onChange(DEFAULT_LAYOUT)}>Reset</button></div>
      <p className="small muted">Move blocks up or down. Two half-width blocks next to each other print side by side. Watch the preview below.</p>
      <div className="list" style={{ border: '1px solid var(--line)' }}>
        {value.map((b, i) => (
          <div key={b.id} className="list-row" style={{ opacity: b.hidden ? 0.5 : 1, gap: 6 }}>
            <div className="grow"><div className="t" style={{ fontSize: 14 }}>{BLOCK_LABEL[b.id]}</div>
              <div className="s">{FULL_ONLY.includes(b.id) ? 'Full width' : b.half ? 'Half width' : 'Full width'}{b.hidden ? ' · hidden' : ''}</div></div>
            {!FULL_ONLY.includes(b.id) && <button className="btn small" onClick={() => patch(i, { half: !b.half })}>{b.half ? 'Half' : 'Full'}</button>}
            {!REQUIRED.includes(b.id) && <button className="btn small" onClick={() => patch(i, { hidden: !b.hidden })}>{b.hidden ? 'Show' : 'Hide'}</button>}
            <button className="btn small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} style={{ padding: '0 8px' }}>↑</button>
            <button className="btn small" aria-label="Move down" disabled={i === value.length - 1} onClick={() => move(i, 1)} style={{ padding: '0 8px' }}>↓</button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function InvoiceDesign() {
  const { db, bump, profile } = useFirm()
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
        {(s.template === 'classic' || s.template === 'compact') && <LayoutEditor value={normLayout(s.layout)} onChange={(l) => update({ layout: l })} />}
        <p className="small muted">Logo, signature, bank details and terms are set in <Link className="link" to="/settings/firm">Firm profile</Link>.</p>
        <div className="card">
          <h2>Live preview</h2>
          <p className="small muted" style={{ marginTop: 0 }}>Sample bill with your firm details. Updates as you change settings.</p>
          <ScaledDoc d={sampleDoc(profile, s)} />
        </div>
      </div>
    </>
  )
}

const NUM_TYPES: VoucherType[] = ['sale', 'sale_return', 'purchase_return', 'quotation', 'proforma', 'challan']

export function NumberingSettings() {
  const { db } = useFirm()
  const [m, setM] = useState<SeriesMap>(() => getSeriesMap(db))
  const [type, setType] = useState<VoucherType>('sale')
  const [idx, setIdx] = useState(0)
  const nav = useNavigate()
  const list = m[type]
  const cur = list[Math.min(idx, list.length - 1)]
  const setCur = (s: Series) => setM({ ...m, [type]: list.map((x, i) => (i === idx ? s : x)) })
  const addSeries = () => {
    const n = list.length + 1
    const base = defaultSeries(type)
    setM({ ...m, [type]: [...list, { ...base, id: 's' + Date.now().toString(36), name: `Series ${n}`, format: 'B' + n + '/' + base.format }] })
    setIdx(list.length)
  }
  const removeSeries = () => {
    const used = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM vouchers WHERE type = ? AND series = ?', [type, cur.id])?.n ?? 0
    if (used) { toast(`${used} bills use this series, it cannot be removed`); return }
    setM({ ...m, [type]: list.filter((_, i) => i !== idx) }); setIdx(0)
  }
  const bad = NUM_TYPES.flatMap((t) => m[t].map((s) => validateFormat(s.format, s.padding)).filter(Boolean))
  return (
    <>
      <TopBar title="Invoice numbering" sub="Formats, series and restart rules" />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="card form">
          <Field label="Document"><select value={type} onChange={(e) => { setType(e.target.value as VoucherType); setIdx(0) }}>{NUM_TYPES.map((t) => <option key={t} value={t}>{VOUCHER_LABEL[t]}</option>)}</select></Field>
          <div className="chips">
            {list.map((s, i) => <button type="button" key={s.id} className={`chip ${i === idx ? 'ok' : ''}`} onClick={() => setIdx(i)}>{s.name}</button>)}
            <button type="button" className="chip" onClick={addSeries}>+ Add series</button>
          </div>
          <div className="grid2">
            <Field label="Series name"><input value={cur.name} onChange={(e) => setCur({ ...cur, name: e.target.value })} /></Field>
            {list.length > 1 && <div className="field"><span>&nbsp;</span><button type="button" className="btn" onClick={removeSeries}>Remove series</button></div>}
          </div>
          <p className="small muted" style={{ margin: 0 }}>Use more than one series for separate counters, for example shop and online sales. You pick the series on the bill.</p>
        </div>
        <SeriesEditor value={cur} onChange={setCur} />
        <p className="small muted">Purchases use a simple internal number. The supplier's bill number is entered on each purchase.</p>
      </div>
      <div className="footer-bar"><button className="btn grow" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn primary grow" disabled={bad.length > 0} onClick={() => { saveSeriesMap(db, m); toast('Numbering saved'); nav(-1) }}>Save</button></div>
    </>
  )
}

export function MissingNumbers() {
  const { db, version } = useFirm()
  const fy = fyOf(todayIso()).label
  const rows = useMemo(() => (['sale', 'sale_return', 'purchase_return'] as VoucherType[]).map((t) => ({ t, list: missingNumbers(db, t, fy) })), [db, fy, version])
  return (
    <>
      <TopBar title="Skipped numbers" sub={`FY 20${fy}`} />
      <div className="page">
        <p className="small muted" style={{ margin: 0 }}>These numbers were skipped and are reserved. Fill them before filing GSTR-1, or mark them cancelled.</p>
        {rows.map(({ t, list }) => (
          <div key={t} className="card">
            <h2>{VOUCHER_LABEL[t]}</h2>
            {list.length === 0 ? <div className="small muted">No gaps</div> : (
              <div className="chips">{list.map((g) => <Link key={g.series + g.number} className="chip warn" to={`/voucher/new/${t}?series=${encodeURIComponent(g.series)}&seq=${g.seq}&period=${encodeURIComponent(g.period)}`}>{g.number}</Link>)}</div>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
