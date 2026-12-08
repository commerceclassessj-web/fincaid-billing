import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { Field, NumInput, Seg, Sheet, Toggle, TopBar, initials, toast } from '../components/ui'
import { GstinField } from '../components/GstinField'
import {
  computeDraft, getInvoiceSettings, getParty, getVoucher, listItems, listParties, missingNumbers, nextNumber, partyBalance,
  saveItem, saveParty, saveVoucher, type VoucherDraft,
} from '../db/repo'
import { UNITS, VOUCHER_LABEL, type Party, type PartySnapshot, type VoucherType } from '../db/types'
import { GST_RATES, checkGstin, fmt, fyOf, money, stateLabel, stateOptions, todayIso } from '../lib/gst'
import { useFirm } from '../state/app'

const CASH_PARTY: PartySnapshot = { name: 'Cash Sale', gstin: '', address: '', state_code: '', phone: '', reg_type: 'unregistered' }
const snap = (p: Party): PartySnapshot => ({
  name: p.name, gstin: p.gstin ?? '', address: [p.address, p.city, p.pincode].filter(Boolean).join(', '),
  state_code: p.state_code ?? '', phone: p.phone ?? '', reg_type: p.reg_type,
})

type Line = VoucherDraft['lines'][number]

export default function VoucherForm() {
  const { id, type: typeParam } = useParams()
  const [sp] = useSearchParams()
  const { db, profile, bump } = useFirm()
  const nav = useNavigate()
  const settings = getInvoiceSettings(db)

  const initial = useMemo<VoucherDraft>(() => {
    const fromId = sp.get('from')
    const src = id ? getVoucher(db, Number(id)) : fromId ? getVoucher(db, Number(fromId)) : undefined
    const type = (id && src ? src.type : (typeParam as VoucherType)) || 'sale'
    const date = id && src ? src.date : todayIso()
    const base: VoucherDraft = {
      type, date, number: id && src ? src.number : (sp.get('number') ?? nextNumber(db, type, date).number),
      party_id: null, party: type === 'sale' ? CASH_PARTY : { ...CASH_PARTY, name: '' }, place_of_supply: profile.stateCode,
      reverse_charge: false, paid: 0, payment_mode: 'Cash', ref_no: '', ref_date: '', notes: '',
      extra: Object.fromEntries(settings.customFields.map((f) => [f, ''])), lines: [],
    }
    if (src) {
      base.party_id = src.party_id
      base.party = src.party_snapshot ? JSON.parse(src.party_snapshot) : base.party
      base.place_of_supply = src.place_of_supply ?? profile.stateCode
      base.reverse_charge = !!src.reverse_charge
      base.notes = src.notes ?? ''
      base.extra = { ...base.extra, ...(src.extra ? JSON.parse(src.extra) : {}) }
      base.lines = src.lines.map((l) => ({ item_id: l.item_id, description: l.description, hsn: l.hsn ?? '', unit: l.unit ?? '', qty: l.qty, rate: l.rate, discount_pct: l.discount_pct, price_incl_tax: l.price_incl_tax, gst_rate: l.gst_rate, cess_rate: l.cess_rate }))
      if (id) {
        base.id = src.id
        base.paid = src.paid
        base.payment_mode = src.payment_mode ?? 'Cash'
        base.ref_no = src.ref_no ?? ''
        base.ref_date = src.ref_date ?? ''
      } else if (type.endsWith('return')) {
        base.ref_no = src.number
        base.ref_date = src.date
      }
    }
    const pid = sp.get('party')
    if (!src && pid) {
      const p = getParty(db, Number(pid))
      if (p) { base.party_id = p.id; base.party = snap(p); base.place_of_supply = p.state_code || profile.stateCode }
    }
    return base
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [d, setD] = useState<VoucherDraft>(initial)
  const [numberTouched, setNumberTouched] = useState(!!id || !!sp.get('number'))
  const [picker, setPicker] = useState<'party' | 'item' | null>(null)
  const [openLine, setOpenLine] = useState<number | null>(null)
  const [showMore, setShowMore] = useState(false)
  const set = (x: Partial<VoucherDraft>) => setD((o) => ({ ...o, ...x }))
  const setLine = (i: number, x: Partial<Line>) => setD((o) => ({ ...o, lines: o.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) }))

  const { mode, lines, totals } = computeDraft(profile, d)
  const isPurchaseSide = d.type === 'purchase' || d.type === 'purchase_return'
  const hasPayment = d.type === 'sale' || d.type === 'purchase'
  const gaps = useMemo(() => missingNumbers(db, d.type, fyOf(d.date).label), [db, d.type, d.date])
  const prevBal = d.party_id ? partyBalance(db, d.party_id, d.id) : 0

  const pickParty = (p: Party | null) => {
    if (!p) set({ party_id: null, party: CASH_PARTY, place_of_supply: profile.stateCode })
    else set({ party_id: p.id, party: snap(p), place_of_supply: p.state_code || profile.stateCode })
    setPicker(null)
  }
  const addItem = (itemId: number) => {
    const it = listItems(db).find((x) => x.id === itemId)
    if (!it) return
    const idx = d.lines.findIndex((l) => l.item_id === itemId)
    if (idx >= 0) setLine(idx, { qty: d.lines[idx].qty + 1 })
    else setD((o) => ({ ...o, lines: [...o.lines, {
      item_id: it.id, description: it.name, hsn: it.hsn ?? '', unit: it.unit, qty: 1,
      rate: isPurchaseSide ? it.purchase_price : it.sale_price, discount_pct: 0, price_incl_tax: it.price_incl_tax,
      gst_rate: it.gst_rate, cess_rate: it.cess_rate,
    }] }))
    toast(`${it.name} added`)
  }

  const save = (thenShare = false) => {
    if (d.type !== 'sale' && !d.party_id) return toast(isPurchaseSide ? 'Select the supplier' : 'Select the party')
    if (d.lines.some((l) => !l.description.trim() || l.qty <= 0)) return toast('Every line needs a name and quantity')
    if (profile.gstType === 'regular' && d.type === 'sale' && lines.some((l) => !l.hsn)) {
      if (!confirm('Some items have no HSN/SAC code. GST invoices need HSN. Save anyway?')) return
    }
    try {
      const vid = saveVoucher(db, profile, { ...d, lines: d.lines.filter((l) => l.qty > 0) })
      bump()
      toast(`${VOUCHER_LABEL[d.type]} saved`)
      nav(`/voucher/${vid}${thenShare ? '?share=1' : ''}`, { replace: true })
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <>
      <TopBar title={d.id ? `Edit ${VOUCHER_LABEL[d.type]}` : (d.type === 'sale' && mode === 'none' ? 'Bill of Supply' : VOUCHER_LABEL[d.type])}
        sub={<>No. <b style={{ color: 'var(--accent)' }}>{d.number}</b> · {mode === 'inter' ? 'Inter-state (IGST)' : mode === 'intra' ? 'Intra-state' : 'No GST'}</>} />
      <div className="page" style={{ paddingBottom: 130 }}>
        <div className="card form">
          <div className="grid2">
            <Field label={`${VOUCHER_LABEL[d.type]} no.`} hint={gaps.length ? `${gaps.length} skipped: ${gaps.slice(0, 3).join(', ')}${gaps.length > 3 ? '…' : ''}` : undefined}>
              <input value={d.number} maxLength={d.type === 'sale' ? 16 : 30} onChange={(e) => { setNumberTouched(true); set({ number: e.target.value.toUpperCase() }) }} />
            </Field>
            <Field label="Date"><input type="date" value={d.date} onChange={(e) => {
              const date = e.target.value
              set({ date, ...(numberTouched || d.id ? {} : { number: nextNumber(db, d.type, date).number }) })
            }} /></Field>
          </div>
        </div>

        <button className="card row" style={{ border: 0, textAlign: 'left', cursor: 'pointer', width: '100%' }} onClick={() => setPicker('party')}>
          <div className="grow">
            <div className="small" style={{ fontWeight: 700, color: 'var(--faint)', letterSpacing: 0.4 }}>{isPurchaseSide ? 'SUPPLIER' : 'BILL TO'}</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{d.party.name || 'Select party'}</div>
            <div className="small muted">{[d.party.gstin, stateLabel(d.party.state_code)].filter(Boolean).join(' · ') || (d.party_id ? '' : 'Tap to choose a party')}</div>
          </div>
          {prevBal !== 0 && <span className="small" style={{ color: prevBal > 0 ? 'var(--bad)' : 'var(--ok)', fontWeight: 600 }}>{prevBal > 0 ? 'Due' : 'Advance'} {money(Math.abs(prevBal))}</span>}
          <Icon name="down" />
        </button>

        {d.lines.map((l, i) => {
          const c = lines[i]
          return (
            <div key={i} className="line-card">
              <div className="row between" style={{ alignItems: 'flex-start' }}>
                <button className="grow" style={{ border: 0, background: 'none', textAlign: 'left', padding: 0, cursor: 'pointer' }} onClick={() => setOpenLine(openLine === i ? null : i)}>
                  <div style={{ fontWeight: 700 }}>{l.description}</div>
                  <div className="small muted">{l.hsn ? `HSN ${l.hsn} · ` : ''}₹{fmt(l.rate)}/{l.unit}{mode !== 'none' ? ` · GST ${l.gst_rate}%` : ''}{l.discount_pct ? ` · ${l.discount_pct}% off` : ''}</div>
                </button>
                <div style={{ fontWeight: 800 }}>{money(c.amount)}</div>
              </div>
              <div className="row between" style={{ marginTop: 8 }}>
                <button className="link small" onClick={() => setOpenLine(openLine === i ? null : i)}>{openLine === i ? 'Done' : 'Edit rate, GST'}</button>
                <div className="qty">
                  <button aria-label="Decrease" onClick={() => (l.qty <= 1 ? setD((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== i) })) : setLine(i, { qty: l.qty - 1 }))}>−</button>
                  <NumInput value={l.qty} onChange={(n) => setLine(i, { qty: n })} aria-label="Quantity" />
                  <button aria-label="Increase" onClick={() => setLine(i, { qty: l.qty + 1 })}>+</button>
                </div>
              </div>
              {openLine === i && (
                <div className="form" style={{ marginTop: 10 }}>
                  <Field label="Description"><input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
                  <div className="grid3">
                    <Field label="Rate"><NumInput className="input" value={l.rate} onChange={(n) => setLine(i, { rate: n })} /></Field>
                    <Field label="Disc %"><NumInput className="input" value={l.discount_pct} onChange={(n) => setLine(i, { discount_pct: n })} /></Field>
                    <Field label="GST"><select value={l.gst_rate} onChange={(e) => setLine(i, { gst_rate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
                  </div>
                  <div className="grid2">
                    <Field label="HSN/SAC"><input value={l.hsn} onChange={(e) => setLine(i, { hsn: e.target.value.replace(/\D/g, '') })} /></Field>
                    <Toggle label="Rate incl. GST" checked={!!l.price_incl_tax} onChange={(v) => setLine(i, { price_incl_tax: v ? 1 : 0 })} />
                  </div>
                  <button className="btn danger small" onClick={() => { setD((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== i) })); setOpenLine(null) }}>Remove line</button>
                </div>
              )}
            </div>
          )
        })}

        <button className="btn block" style={{ borderStyle: 'dashed', borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => setPicker('item')}>
          <Icon name="plus" /> Add item
        </button>

        {d.lines.length > 0 && (
          <div className="card small">
            <div className="sum-row"><span>Taxable value</span><span>{money(totals.taxable)}</span></div>
            {totals.cgst > 0 && <div className="sum-row"><span>CGST</span><span>{money(totals.cgst)}</span></div>}
            {totals.sgst > 0 && <div className="sum-row"><span>SGST</span><span>{money(totals.sgst)}</span></div>}
            {totals.igst > 0 && <div className="sum-row"><span>IGST</span><span>{money(totals.igst)}</span></div>}
            {totals.cess > 0 && <div className="sum-row"><span>Cess</span><span>{money(totals.cess)}</span></div>}
            {totals.roundOff !== 0 && <div className="sum-row"><span>Round off</span><span>{money(totals.roundOff)}</span></div>}
            <div className="sum-row total"><span>Total</span><span>{money(totals.total)}</span></div>
          </div>
        )}

        {hasPayment && d.lines.length > 0 && (
          <div className="card form">
            <Field label={isPurchaseSide ? 'Paid now' : 'Received now'}>
              <Seg value={d.payment_mode} onChange={(v) => set({ payment_mode: v, paid: v === 'Credit' ? 0 : (d.paid || totals.total) })}
                options={['Cash', 'UPI', 'Bank', 'Credit'].map((m) => ({ v: m, l: m }))} />
            </Field>
            {d.payment_mode !== 'Credit' && (
              <div className="row">
                <NumInput className="input" value={d.paid} onChange={(n) => set({ paid: n })} aria-label="Amount received" />
                <button className="btn small" onClick={() => set({ paid: totals.total })}>Full</button>
              </div>
            )}
          </div>
        )}

        <button className="link" onClick={() => setShowMore(!showMore)}>{showMore ? 'Hide' : 'Show'} more details (place of supply, transport, notes)</button>
        {showMore && (
          <div className="card form">
            <Field label="Place of supply">
              <select value={d.place_of_supply} onChange={(e) => set({ place_of_supply: e.target.value })}>
                {stateOptions.map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}
              </select>
            </Field>
            <Toggle label="Reverse charge applies" checked={d.reverse_charge} onChange={(v) => set({ reverse_charge: v })} />
            {(isPurchaseSide || d.type.endsWith('return')) && (
              <div className="grid2">
                <Field label={d.type === 'purchase' ? 'Supplier bill no.' : 'Original invoice no.'}><input value={d.ref_no} onChange={(e) => set({ ref_no: e.target.value })} /></Field>
                <Field label="Dated"><input type="date" value={d.ref_date} onChange={(e) => set({ ref_date: e.target.value })} /></Field>
              </div>
            )}
            {Object.keys(d.extra).map((k) => (
              <Field key={k} label={k}><input value={d.extra[k]} onChange={(e) => set({ extra: { ...d.extra, [k]: e.target.value } })} /></Field>
            ))}
            <Field label="Ship to (if different)"><textarea value={d.party.ship_address ?? ''} onChange={(e) => set({ party: { ...d.party, ship_address: e.target.value } })} /></Field>
            <Field label="Notes on the document"><textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          </div>
        )}
      </div>

      <div className="footer-bar">
        <div className="grow"><div className="small muted">Total ({d.lines.length} items)</div><div style={{ fontSize: '1.35em', fontWeight: 800 }}>{money(totals.total)}</div></div>
        <button className="btn" onClick={() => save(false)} disabled={!d.lines.length}>Save</button>
        <button className="btn primary" onClick={() => save(true)} disabled={!d.lines.length}>Save &amp; Share</button>
      </div>

      {picker === 'party' && <PartyPicker purchase={isPurchaseSide} allowCash={d.type === 'sale'} onPick={pickParty} onClose={() => setPicker(null)} />}
      {picker === 'item' && <ItemPicker purchase={isPurchaseSide} onPick={addItem} onClose={() => setPicker(null)} />}
    </>
  )
}

function PartyPicker({ purchase, allowCash, onPick, onClose }: { purchase: boolean; allowCash: boolean; onPick: (p: Party | null) => void; onClose: () => void }) {
  const { db, bump, profile } = useFirm()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [np, setNp] = useState({ name: '', gstin: '', phone: '', state_code: profile.stateCode })
  const rows = listParties(db, q, purchase ? 'supplier' : 'customer')
  if (adding) {
    const add = () => {
      if (!np.name.trim()) return toast('Enter party name')
      if (np.gstin && !checkGstin(np.gstin).ok) return toast('GSTIN is not valid')
      const pid = saveParty(db, {
        name: np.name.trim(), kind: purchase ? 'supplier' : 'customer', reg_type: np.gstin ? 'regular' : 'unregistered', gstin: np.gstin || null,
        legal_name: null, state_code: np.state_code, address: null, city: null, pincode: null, phone: np.phone || null, email: null, pan: null,
        opening_balance: 0, credit_days: 0,
      })
      bump()
      onPick(getParty(db, pid)!)
    }
    return (
      <Sheet title="New party" onClose={onClose}>
        <div className="form">
          <GstinField value={np.gstin} onChange={(v) => setNp({ ...np, gstin: v })} onValid={(st) => setNp((o) => ({ ...o, state_code: st }))} />
          <Field label="Party name *"><input autoFocus value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Phone"><input value={np.phone} inputMode="tel" onChange={(e) => setNp({ ...np, phone: e.target.value })} /></Field>
            <Field label="State"><select value={np.state_code} onChange={(e) => setNp({ ...np, state_code: e.target.value })}>{stateOptions.map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}</select></Field>
          </div>
          <p className="small muted" style={{ margin: 0 }}>Add address and other details later from Parties.</p>
          <div className="grid2"><button className="btn" onClick={() => setAdding(false)}>Back</button><button className="btn primary" onClick={add}>Save and select</button></div>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet title={purchase ? 'Select supplier' : 'Select customer'} onClose={onClose}>
      <label className="search" style={{ marginBottom: 10 }}><Icon name="search" /><input autoFocus placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parties" /></label>
      <div className="list" style={{ border: '1px solid var(--line)' }}>
        {allowCash && <button className="list-row" onClick={() => onPick(null)}><span className="avatar">₹</span><div className="grow"><div className="t">Cash sale (no party)</div><div className="s">B2C walk-in customer</div></div></button>}
        {rows.map((p) => (
          <button key={p.id} className="list-row" onClick={() => onPick(p)}>
            <span className="avatar">{initials(p.name)}</span>
            <div className="grow"><div className="t">{p.name}</div><div className="s">{p.gstin || p.phone || ''}</div></div>
            {p.balance !== 0 && <span className="small" style={{ color: p.balance > 0 ? 'var(--bad)' : 'var(--ok)' }}>{money(Math.abs(p.balance))}</span>}
          </button>
        ))}
      </div>
      <button className="btn block" style={{ marginTop: 12 }} onClick={() => { setNp((o) => ({ ...o, name: q })); setAdding(true) }}><Icon name="plus" /> New party</button>
    </Sheet>
  )
}

function ItemPicker({ purchase, onPick, onClose }: { purchase: boolean; onPick: (id: number) => void; onClose: () => void }) {
  const { db, version, bump, profile } = useFirm()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [ni, setNi] = useState({ name: '', hsn: '', unit: 'PCS', gst_rate: 18, price: 0 })
  const rows = useMemo(() => listItems(db, q), [db, q, version])
  if (adding) {
    const add = () => {
      if (!ni.name.trim()) return toast('Enter item name')
      const iid = saveItem(db, {
        name: ni.name.trim(), kind: profile.businessType === 'services' ? 'service' : 'goods', hsn: ni.hsn || null, unit: ni.unit,
        gst_rate: ni.gst_rate, cess_rate: 0, sale_price: purchase ? 0 : ni.price, purchase_price: purchase ? ni.price : 0, mrp: null,
        price_incl_tax: 0, opening_stock: 0, low_stock: 0, track_stock: profile.trackStock ? 1 : 0,
      })
      bump()
      setAdding(false)
      setNi({ name: '', hsn: '', unit: 'PCS', gst_rate: 18, price: 0 })
      onPick(iid)
    }
    return (
      <Sheet title="New item" onClose={onClose}>
        <div className="form">
          <Field label="Item name *"><input autoFocus value={ni.name} onChange={(e) => setNi({ ...ni, name: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="HSN/SAC"><input value={ni.hsn} inputMode="numeric" onChange={(e) => setNi({ ...ni, hsn: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Unit"><select value={ni.unit} onChange={(e) => setNi({ ...ni, unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
          </div>
          <div className="grid2">
            <Field label={purchase ? 'Purchase price' : 'Sale price'}><NumInput className="input" value={ni.price} onChange={(n) => setNi({ ...ni, price: n })} /></Field>
            <Field label="GST"><select value={ni.gst_rate} onChange={(e) => setNi({ ...ni, gst_rate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
          </div>
          <div className="grid2"><button className="btn" onClick={() => setAdding(false)}>Back</button><button className="btn primary" onClick={add}>Save and add</button></div>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet title="Add items" onClose={onClose}>
      <label className="search" style={{ marginBottom: 10 }}><Icon name="search" /><input autoFocus placeholder="Search item or HSN" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" /></label>
      <div className="list" style={{ border: '1px solid var(--line)' }}>
        {rows.length === 0 && <div className="empty">No items found</div>}
        {rows.map((i) => (
          <button key={i.id} className="list-row" onClick={() => onPick(i.id)}>
            <div className="grow"><div className="t">{i.name}</div><div className="s">{money(purchase ? i.purchase_price : i.sale_price)}/{i.unit} · GST {i.gst_rate}%{i.kind === 'goods' && i.track_stock ? ` · Stock ${i.stock}` : ''}</div></div>
            <span className="icon-btn" style={{ color: 'var(--accent)' }}><Icon name="plus" /></span>
          </button>
        ))}
      </div>
      <div className="grid2" style={{ marginTop: 12 }}>
        <button className="btn" onClick={() => { setNi((o) => ({ ...o, name: q })); setAdding(true) }}><Icon name="plus" /> New item</button>
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Sheet>
  )
}
