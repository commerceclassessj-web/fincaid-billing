import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BRAND } from '../config/brand'
import { GstinField } from '../components/GstinField'
import { Field, Seg, Toggle, toast } from '../components/ui'
import { defaultProfile } from '../db/defaults'
import { formatNumber } from '../db/repo'
import type { FirmProfile, TemplateId } from '../db/types'
import { checkGstin, fyOf, stateOptions, todayIso } from '../lib/gst'
import { useApp } from '../state/app'
import { TEMPLATE_LIST } from '../templates/list'

const STEPS = ['Business details', 'GST and business type', 'Invoice style', 'Invoice numbering', 'Bank and terms']

export default function Setup() {
  const { createFirm, firms, licence } = useApp()
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [p, setP] = useState<FirmProfile>(defaultProfile())
  const [template, setTemplate] = useState<TemplateId>('classic')
  const [prefix, setPrefix] = useState('INV')
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<FirmProfile>) => setP((x) => ({ ...x, ...patch }))
  const first = firms.length === 0
  const atLimit = firms.filter((f) => !f.archived).length >= licence.maxFirms

  if (atLimit) {
    return (
      <div className="page">
        <div className="card">
          <h2>Firm limit reached</h2>
          <p className="muted">Your plan allows {licence.maxFirms} firms. Request a licence key with more firms to add another.</p>
          <button className="btn block" onClick={() => nav(-1)}>Back</button>
        </div>
      </div>
    )
  }

  const validate = (): string | null => {
    if (step === 0) {
      if (!p.name.trim()) return 'Enter the business name'
      if (p.gstin && !checkGstin(p.gstin).ok) return 'GSTIN is not valid'
      if (!p.stateCode) return 'Select the state'
    }
    if (step === 3 && !/^[A-Za-z0-9/-]{0,8}$/.test(prefix)) return 'Prefix can have up to 8 letters, digits, / or -'
    return null
  }

  const next = async () => {
    const err = validate()
    if (err) { toast(err); return }
    if (step < STEPS.length - 1) { setStep(step + 1); return }
    setBusy(true)
    try {
      await createFirm({ ...p, name: p.name.trim(), legalName: p.legalName.trim() || p.name.trim() }, { template, prefix })
      toast('Firm created')
      nav('/', { replace: true })
    } finally { setBusy(false) }
  }

  const fy = fyOf(todayIso()).label
  return (
    <div className="app">
      <div className="page" style={{ paddingBottom: 120 }}>
        {first && step === 0 && (
          <div style={{ padding: '8px 0' }}>
            <div className="small" style={{ fontWeight: 800, color: 'var(--accent)' }}>{BRAND.appName.toUpperCase()}</div>
            <h1 style={{ fontSize: '1.6em', fontWeight: 800, marginTop: 4 }}>Welcome! Let's set up your firm</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>Takes about 2 minutes. Everything can be changed later in Settings.</p>
          </div>
        )}
        <div>
          <div className="small" style={{ fontWeight: 700, color: 'var(--accent)' }}>STEP {step + 1} OF {STEPS.length}</div>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            {STEPS.map((_, i) => <span key={i} style={{ flex: 1, height: 6, borderRadius: 6, background: i <= step ? 'var(--accent)' : 'var(--line-strong)' }} />)}
          </div>
          <h2 style={{ fontSize: '1.4em', fontWeight: 800, marginTop: 14 }}>{STEPS[step]}</h2>
        </div>

        {step === 0 && (
          <div className="card form">
            <Field label="Business name *"><input value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Shree Ganesh Traders" /></Field>
            <GstinField value={p.gstin} onChange={(v) => set({ gstin: v })} onValid={(st, pan) => set({ stateCode: st, pan })} />
            <Field label="Legal name (as per GST)"><input value={p.legalName} onChange={(e) => set({ legalName: e.target.value })} /></Field>
            <Field label="State *">
              <select value={p.stateCode} onChange={(e) => set({ stateCode: e.target.value })}>
                <option value="">Select state</option>
                {stateOptions.filter((s) => Number(s.code) < 90).map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}
              </select>
            </Field>
            <Field label="Address"><textarea value={p.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="City"><input value={p.city} onChange={(e) => set({ city: e.target.value })} /></Field>
              <Field label="PIN code"><input value={p.pincode} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value })} /></Field>
            </div>
            <div className="grid2">
              <Field label="Phone"><input value={p.phone} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} /></Field>
              <Field label="Email"><input value={p.email} type="email" onChange={(e) => set({ email: e.target.value })} /></Field>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="card form">
            <Field label="GST registration">
              <Seg value={p.gstType} onChange={(v) => set({ gstType: v })} options={[{ v: 'regular', l: 'Regular' }, { v: 'composition', l: 'Composition' }]} />
            </Field>
            {p.gstType === 'composition' && <div className="banner info">Sales will be made on a Bill of Supply with no GST charged.</div>}
            <Field label="You sell">
              <Seg value={p.businessType} onChange={(v) => set({ businessType: v })} options={[{ v: 'goods', l: 'Goods' }, { v: 'services', l: 'Services' }, { v: 'both', l: 'Both' }]} />
            </Field>
            <Field label="HSN digits on invoices" hint="4 digits if turnover is up to ₹5 crore, 6 digits above that">
              <Seg value={String(p.hsnDigits) as '4' | '6'} onChange={(v) => set({ hsnDigits: Number(v) as 4 | 6 })} options={[{ v: '4', l: '4 digits' }, { v: '6', l: '6 digits' }]} />
            </Field>
            <Toggle label="Track stock" sub="Stock goes up on purchase and down on sale" checked={p.trackStock} onChange={(v) => set({ trackStock: v })} />
          </div>
        )}

        {step === 2 && (
          <div className="grid2">
            {TEMPLATE_LIST.map((t) => (
              <button key={t.id} type="button" className="card" onClick={() => setTemplate(t.id)}
                style={{ textAlign: 'left', cursor: 'pointer', border: `2px solid ${template === t.id ? 'var(--accent)' : 'transparent'}` }}>
                <div style={{ height: 110, borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--line)', padding: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ height: 14, borderRadius: 3, background: t.thumb }} />
                  <span style={{ height: 5, width: '70%', background: 'var(--line-strong)', borderRadius: 3 }} />
                  <span style={{ height: 5, width: '50%', background: 'var(--line-strong)', borderRadius: 3 }} />
                  <span style={{ flex: 1, border: '1px solid var(--line-strong)', borderRadius: 3 }} />
                </div>
                <div style={{ fontWeight: 700, marginTop: 8 }}>{t.name}</div>
                <div className="small muted">{t.paper}</div>
              </button>
            ))}
          </div>
        )}

        {step === 3 && (
          <div className="card form">
            <Field label="Invoice prefix" hint="Financial year is added automatically and restarts every 1 April">
              <input value={prefix} maxLength={8} onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
            </Field>
            <div className="banner info">First invoice: <b>{formatNumber({ prefix: `${prefix}/{FY}/`, padding: 4 }, fy, 1)}</b></div>
            <p className="small muted" style={{ margin: 0 }}>Numbers are automatic, but you can type a different number on any invoice and skip numbers to fill in later.</p>
          </div>
        )}

        {step === 4 && (
          <div className="card form">
            <div className="grid2">
              <Field label="Bank name"><input value={p.bank.bankName} onChange={(e) => set({ bank: { ...p.bank, bankName: e.target.value } })} /></Field>
              <Field label="Branch"><input value={p.bank.branch} onChange={(e) => set({ bank: { ...p.bank, branch: e.target.value } })} /></Field>
            </div>
            <div className="grid2">
              <Field label="Account number"><input value={p.bank.account} inputMode="numeric" onChange={(e) => set({ bank: { ...p.bank, account: e.target.value } })} /></Field>
              <Field label="IFSC"><input value={p.bank.ifsc} onChange={(e) => set({ bank: { ...p.bank, ifsc: e.target.value.toUpperCase() } })} /></Field>
            </div>
            <Field label="UPI ID" hint="A payment QR code is printed on invoices"><input value={p.bank.upi} onChange={(e) => set({ bank: { ...p.bank, upi: e.target.value } })} placeholder="name@bank" /></Field>
            <Field label="Terms and conditions"><textarea rows={4} value={p.terms} onChange={(e) => set({ terms: e.target.value })} /></Field>
          </div>
        )}
      </div>
      <div className="footer-bar">
        {step > 0 ? <button className="btn grow" onClick={() => setStep(step - 1)}>Back</button>
          : !first ? <button className="btn grow" onClick={() => nav(-1)}>Cancel</button> : null}
        <button className="btn primary grow" style={{ flex: 2 }} disabled={busy} onClick={next}>
          {step < STEPS.length - 1 ? `Next: ${STEPS[step + 1]}` : 'Finish setup'}
        </button>
      </div>
    </div>
  )
}
