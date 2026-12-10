import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { GstinField } from '../components/GstinField'
import { Field, NumInput, Seg, TopBar, toast } from '../components/ui'
import { deleteParty, getParty, listVouchers, partyBalance, saveParty } from '../db/repo'
import type { Party } from '../db/types'
import { checkGstin, fmtDate, money, stateOptions } from '../lib/gst'
import { useFirm } from '../state/app'
import { statusChip } from './Sales'

type Draft = Omit<Party, 'id' | 'active'> & { id?: number }
const empty = (): Draft => ({
  name: '', kind: 'customer', reg_type: 'unregistered', gstin: '', legal_name: '', state_code: '', address: '', city: '',
  pincode: '', phone: '', email: '', pan: '', opening_balance: 0, credit_days: 0,
})

export default function PartyForm() {
  const { id } = useParams()
  const { db, bump, version, profile } = useFirm()
  const nav = useNavigate()
  const existing = id && id !== 'new' ? getParty(db, Number(id)) : undefined
  const [editing, setEditing] = useState(!existing)
  const [p, setP] = useState<Draft>(existing ? { ...existing } : { ...empty(), state_code: profile.stateCode })
  const [openingSide, setOpeningSide] = useState<'dr' | 'cr'>(existing && existing.opening_balance < 0 ? 'cr' : 'dr')
  const set = (x: Partial<Draft>) => setP((o) => ({ ...o, ...x }))
  const vouchers = useMemo(() => (existing ? listVouchers(db, ['sale', 'purchase', 'sale_return', 'purchase_return']).filter((v) => v.party_id === existing.id) : []), [db, existing?.id, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const balance = existing ? partyBalance(db, existing.id) : 0

  const save = () => {
    if (!p.name.trim()) return toast('Enter party name')
    if (p.gstin && !checkGstin(p.gstin).ok) return toast('GSTIN is not valid')
    const ob = Math.abs(p.opening_balance) * (openingSide === 'cr' ? -1 : 1)
    const reg = p.gstin ? (p.reg_type === 'unregistered' ? 'regular' : p.reg_type) : p.reg_type
    const newId = saveParty(db, { ...p, name: p.name.trim(), gstin: p.gstin || null, opening_balance: ob, reg_type: reg })
    bump()
    toast('Party saved')
    if (existing) setEditing(false)
    else nav(`/party/${newId}`, { replace: true })
  }

  if (existing && !editing) {
    return (
      <>
        <TopBar title={existing.name} sub={existing.gstin || existing.phone || ''} right={<button className="btn small" onClick={() => setEditing(true)}>Edit</button>} />
        <div className="page">
          <div className="card" style={{ background: balance >= 0 ? 'var(--ok-bg)' : 'var(--bad-bg)', color: balance >= 0 ? 'var(--ok)' : 'var(--bad)' }}>
            <div className="small">{balance > 0.005 ? 'You will receive' : balance < -0.005 ? 'You will pay' : 'Settled'}</div>
            <div style={{ fontSize: '1.8em', fontWeight: 800 }}>{money(Math.abs(balance))}</div>
          </div>
          <div className="grid2">
            <Link className="btn primary" to={`/voucher/new/sale?party=${existing.id}`}>New sale</Link>
            <Link className="btn" to={`/voucher/new/purchase?party=${existing.id}`}>New purchase</Link>
          </div>
          <div className="grid2">
            <Link className="btn" to={`/entry/new/receipt?party=${existing.id}`}>Receipt</Link>
            <Link className="btn" to={`/entry/new/payment?party=${existing.id}`}>Payment</Link>
          </div>
          <Link className="btn" to={`/ledger/P${existing.id}`}>Ledger statement (share PDF / image)</Link>
          <div className="card small" style={{ lineHeight: 1.7 }}>
            {existing.legal_name && <div>Legal name: {existing.legal_name}</div>}
            {existing.address && <div>{existing.address}{existing.city ? `, ${existing.city}` : ''} {existing.pincode}</div>}
            {existing.phone && <div>Phone: <a className="link" href={`tel:${existing.phone}`}>{existing.phone}</a></div>}
            {existing.email && <div>Email: {existing.email}</div>}
            <div>Opening balance: {money(existing.opening_balance)} · Credit {existing.credit_days} days</div>
          </div>
          <div className="section-title"><h2>Bills</h2></div>
          {vouchers.length === 0 ? <div className="card empty">No bills yet</div> : (
            <div className="list">
              {vouchers.map((v) => (
                <Link key={v.id} to={`/voucher/${v.id}`} className="list-row">
                  <div className="grow"><div className="t">{v.number}</div><div className="s">{fmtDate(v.date)} · {v.type.replace('_', ' ')}</div></div>
                  <div className="right"><div className="t">{money(v.total)}</div>{statusChip(v)}</div>
                </Link>
              ))}
            </div>
          )}
          <p className="small muted" style={{ margin: 0 }}>Full ledger statement with payments comes with the accounting module.</p>
        </div>
      </>
    )
  }

  return (
    <>
      <TopBar title={existing ? 'Edit party' : 'New party'} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <Seg value={p.kind} onChange={(v) => set({ kind: v })} options={[{ v: 'customer', l: 'Customer' }, { v: 'supplier', l: 'Supplier' }, { v: 'both', l: 'Both' }]} />
        <div className="card form">
          <GstinField value={p.gstin ?? ''} onChange={(v) => set({ gstin: v })}
            onValid={(st, pan) => set({ state_code: st, pan, reg_type: p.reg_type === 'unregistered' ? 'regular' : p.reg_type })}
            onFetched={(g) => set({ name: g.tradeName, legal_name: g.legalName, address: g.address || p.address, city: g.city || p.city, pincode: g.pincode || p.pincode, state_code: g.stateCode, reg_type: /composition/i.test(g.taxpayerType) ? 'composition' : 'regular' })} />
          <Field label="Party name *"><input value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="Trade name" /></Field>
          <Field label="Legal name"><input value={p.legal_name ?? ''} onChange={(e) => set({ legal_name: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Registration">
              <select value={p.reg_type} onChange={(e) => set({ reg_type: e.target.value as Draft['reg_type'] })}>
                <option value="regular">Regular</option><option value="composition">Composition</option>
                <option value="unregistered">Unregistered</option><option value="sez">SEZ</option><option value="overseas">Overseas</option>
              </select>
            </Field>
            <Field label="State">
              <select value={p.state_code ?? ''} onChange={(e) => set({ state_code: e.target.value })}>
                <option value="">Select</option>
                {stateOptions.map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Address"><textarea value={p.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="City"><input value={p.city ?? ''} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="PIN code"><input value={p.pincode ?? ''} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value })} /></Field>
          </div>
          <div className="grid2">
            <Field label="Phone"><input value={p.phone ?? ''} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} /></Field>
            <Field label="Email"><input value={p.email ?? ''} type="email" onChange={(e) => set({ email: e.target.value })} /></Field>
          </div>
        </div>
        <div className="card form">
          <div className="grid2">
            <Field label="Opening balance"><NumInput className="input" value={Math.abs(p.opening_balance)} onChange={(n) => set({ opening_balance: n })} /></Field>
            <Field label="Type"><Seg value={openingSide} onChange={setOpeningSide} options={[{ v: 'dr', l: 'To receive' }, { v: 'cr', l: 'To pay' }]} /></Field>
          </div>
          <Field label="Credit days"><NumInput className="input" value={p.credit_days} onChange={(n) => set({ credit_days: Math.round(n) })} /></Field>
        </div>
      </div>
      <div className="footer-bar">
        {existing && <button className="btn danger" onClick={() => { if (confirm('Delete this party?')) { deleteParty(db, existing.id); bump(); nav('/parties', { replace: true }) } }}>Delete</button>}
        <button className="btn grow" onClick={() => (existing ? setEditing(false) : nav(-1))}>Cancel</button>
        <button className="btn primary grow" onClick={save}>Save party</button>
      </div>
    </>
  )
}
