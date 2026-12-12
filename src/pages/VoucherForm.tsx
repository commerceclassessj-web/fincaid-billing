import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { BarcodeScanner } from '../components/BarcodeScanner'
import { GstinField } from '../components/GstinField'
import { Icon } from '../components/Icon'
import { Field, NumInput, Seg, Sheet, Toggle, TopBar, initials, toast } from '../components/ui'
import {
  SALE_SIDE, computeDraft, getInvoiceSettings, getParty, getSeriesMap, getVoucher, lastRate, listItems, listParties, listVouchers,
  batchStock, missingNumbers, nextSeq, partyBalance, returnedQty, saveItem, saveParty, saveVoucher, type DraftLine, type VoucherDraft,
} from '../db/repo'
import { UNITS, VOUCHER_LABEL, type Party, type PartySnapshot, type VoucherType } from '../db/types'
import { GST_RATES, checkGstin, fmt, fmtDate, fyOf, money, stateLabel, stateOptions, todayIso } from '../lib/gst'
import { splitFormat } from '../lib/numbering'
import { useFirm } from '../state/app'

const CASH_SALE: PartySnapshot = { name: 'Cash Sale', gstin: '', address: '', state_code: '', phone: '', reg_type: 'unregistered' }
const CASH_PURCHASE: PartySnapshot = { ...CASH_SALE, name: 'Cash Purchase' }
const CHARGE_NAMES = ['Transport / Freight', 'Loading / Unloading', 'Packing', 'Insurance', 'Other charges']

const snap = (p: Party): PartySnapshot => ({
  name: p.name, gstin: p.gstin ?? '', address: [p.address, p.city, p.pincode].filter(Boolean).join(', '),
  state_code: p.state_code ?? '', phone: p.phone ?? '', reg_type: p.reg_type,
})
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const isReturn = (t: VoucherType) => t === 'sale_return' || t === 'purchase_return'

export default function VoucherForm() {
  const { id, type: typeParam } = useParams()
  const [sp] = useSearchParams()
  const { db, profile, bump } = useFirm()
  const nav = useNavigate()
  const settings = getInvoiceSettings(db)
  const unreg = profile.gstType === 'unregistered'

  const initial = useMemo<VoucherDraft>(() => {
    const editing = id ? getVoucher(db, Number(id)) : undefined
    const type = (editing?.type ?? (typeParam as VoucherType)) || 'sale'
    const purchaseSide = type === 'purchase' || type === 'purchase_return'
    const date = editing?.date ?? todayIso()
    const seriesId = editing?.series ?? sp.get('series') ?? getSeriesMap(db)[type][0].id
    const base: VoucherDraft = {
      type, series: seriesId, seq: editing?.seq ?? (Number(sp.get('seq')) || nextSeq(db, type, seriesId, date)), number: editing?.number ?? '',
      date, due_date: editing?.due_date ?? '', party_id: null, party: purchaseSide ? CASH_PURCHASE : CASH_SALE, place_of_supply: profile.stateCode,
      reverse_charge: false, paid: 0, payment_mode: 'Cash', ref_no: '', ref_date: '', notes: '',
      extra: Object.fromEntries(settings.customFields.map((f) => [f, ''])), bill_discount: 0, bill_discount_pct: 0, source_id: null, lines: [],
    }
    const fromId = sp.get('from')
    const src = editing ?? (fromId ? getVoucher(db, Number(fromId)) : undefined)
    if (src) {
      base.party_id = src.party_id
      base.party = src.party_snapshot ? JSON.parse(src.party_snapshot) : base.party
      base.place_of_supply = src.place_of_supply ?? profile.stateCode
      base.notes = src.notes ?? ''
      base.extra = { ...base.extra, ...(src.extra ? JSON.parse(src.extra) : {}) }
      base.bill_discount = src.bill_discount_pct ? 0 : src.bill_discount
      base.bill_discount_pct = src.bill_discount_pct
      base.lines = src.lines.map((l) => ({
        kind: l.kind ?? 'item', item_id: l.item_id, description: l.description, hsn: l.hsn ?? '', unit: l.unit ?? '', qty: l.qty, rate: l.rate,
        discount_pct: l.discount_pct, price_incl_tax: l.price_incl_tax, gst_rate: l.gst_rate, cess_rate: l.cess_rate, mrp: l.mrp ?? null,
        batch_no: l.batch_no ?? null, expiry: l.expiry ?? null, unit_factor: l.unit_factor ?? 1,
        source_line_id: editing ? l.source_line_id : l.id,
      }))
      if (editing) {
        base.id = editing.id
        base.reverse_charge = !!editing.reverse_charge
        base.paid = editing.paid
        base.payment_mode = editing.payment_mode ?? 'Cash'
        base.ref_no = editing.ref_no ?? ''
        base.ref_date = editing.ref_date ?? ''
        base.source_id = editing.source_id
      } else {
        base.source_id = src.id
        if (isReturn(type)) {
          base.ref_no = src.type === 'purchase' ? (src.ref_no || src.number) : src.number
          base.ref_date = src.type === 'purchase' ? (src.ref_date || src.date) : src.date
          const done = returnedQty(db, src.id)
          base.lines = base.lines.filter((l) => l.kind === 'item').map((l) => ({ ...l, qty: 0, max: l.qty - (done.get(l.source_line_id ?? -1) ?? 0) } as DraftLine))
          base.bill_discount = 0; base.bill_discount_pct = 0
        }
      }
    }
    const pid = sp.get('party')
    if (!src && pid) {
      const p = getParty(db, Number(pid))
      if (p) { base.party_id = p.id; base.party = snap(p); base.place_of_supply = p.state_code || profile.stateCode }
    }
    if (!editing && base.party_id && type === 'sale') {
      const p = getParty(db, base.party_id)
      if (p?.credit_days) base.due_date = addDays(date, p.credit_days)
    }
    return base
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [d, setD] = useState<VoucherDraft>(initial)
  const [discPct, setDiscPct] = useState(() => !!initial.bill_discount_pct)
  const [seqTouched, setSeqTouched] = useState(!!id || !!sp.get('seq'))
  const [picker, setPicker] = useState<'party' | 'item' | 'source' | null>(null)
  const [openLine, setOpenLine] = useState<number | null>(null)
  const [showMore, setShowMore] = useState(false)
  const [scan, setScan] = useState(false)
  const [code, setCode] = useState('')
  const ft = profile.features ?? {}
  const set = (x: Partial<VoucherDraft>) => setD((o) => ({ ...o, ...x }))
  const setLine = (i: number, x: Partial<DraftLine>) => setD((o) => ({ ...o, lines: o.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) }))
  const removeLine = (i: number) => setD((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== i) }))

  const purchaseSide = d.type === 'purchase' || d.type === 'purchase_return'
  const hasPayment = d.type === 'sale' || d.type === 'purchase'
  const internalNo = d.type === 'purchase'
  const seriesList = getSeriesMap(db)[d.type]
  const series = seriesList.find((s) => s.id === d.series) ?? seriesList[0]
  const { before, after } = splitFormat(series, d.date)
  const { mode, lines, totals, billDiscount, itemGross } = computeDraft(profile, d)
  const gaps = useMemo(() => (internalNo ? [] : missingNumbers(db, d.type, fyOf(d.date).label).filter((g) => g.series === series.id)), [db, d.type, d.date, series.id, internalNo])
  const balance = d.party_id ? partyBalance(db, d.party_id, d.id) : 0
  const stock = useMemo(() => new Map(listItems(db).map((i) => [i.id, i])), [db])
  const bstock = useMemo(() => (profile.features?.batch ? batchStock(db) : []), [db, profile.features?.batch])
  const batchesOf = (itemId: number) => bstock.filter((b) => b.item_id === itemId && b.qty > 0)
  const items = d.lines.map((l, i) => ({ l, i })).filter((x) => x.l.kind === 'item')
  const charges = d.lines.map((l, i) => ({ l, i })).filter((x) => x.l.kind === 'charge')
  const canPickSource = d.party_id && (isReturn(d.type) || d.type === 'sale')

  const changeDate = (date: string) => set({ date, ...(seqTouched || d.id ? {} : { seq: nextSeq(db, d.type, d.series, date) }) })
  const pickParty = (p: Party | null) => {
    if (!p) set({ party_id: null, party: purchaseSide ? CASH_PURCHASE : CASH_SALE, place_of_supply: profile.stateCode, due_date: '' })
    else set({ party_id: p.id, party: snap(p), place_of_supply: p.state_code || profile.stateCode, due_date: d.type === 'sale' && p.credit_days ? addDays(d.date, p.credit_days) : d.due_date })
    setPicker(null)
  }
  const byBarcode = (c: string) => {
    const it = c && db.get<{ id: number }>('SELECT id FROM items WHERE barcode = ? AND active = 1', [c.trim()])
    if (it) addItem(it.id); else toast(`No item with barcode ${c}`)
    setCode('')
  }
  const changeUnit = (i: number, alt: boolean) => {
    const l = d.lines[i]
    const it = l.item_id ? stock.get(l.item_id) : undefined
    if (!it?.alt_unit || !it.alt_factor) return
    const f = alt ? it.alt_factor : 1
    const old = l.unit_factor || 1
    setLine(i, { unit: alt ? it.alt_unit : it.unit, unit_factor: f, rate: Math.round((l.rate / old) * f * 100) / 100 })
  }
  const addItem = (itemId: number) => {
    const it = stock.get(itemId) ?? listItems(db).find((x) => x.id === itemId)
    if (!it) return
    const idx = d.lines.findIndex((l) => l.kind === 'item' && l.item_id === itemId)
    if (idx >= 0) { setLine(idx, { qty: d.lines[idx].qty + 1 }); return }
    const last = d.party_id ? lastRate(db, d.party_id, it.id, purchaseSide ? ['purchase'] : ['sale']) : undefined
    setD((o) => ({ ...o, lines: [...o.lines, {
      kind: 'item', item_id: it.id, description: it.name, hsn: it.hsn ?? '', unit: it.unit, qty: 1,
      rate: last?.rate ?? (purchaseSide ? it.purchase_price : it.sale_price), discount_pct: 0, price_incl_tax: it.price_incl_tax,
      gst_rate: it.gst_rate, cess_rate: it.cess_rate, mrp: it.mrp, unit_factor: 1,
    }] }))
    toast(last ? `${it.name} added at last rate ₹${fmt(last.rate)} (${fmtDate(last.date)})` : `${it.name} added`)
  }
  const loadSource = (sid: number) => {
    const src = getVoucher(db, sid)
    if (!src) return
    const done = isReturn(d.type) ? returnedQty(db, sid) : new Map<number, number>()
    const ls: DraftLine[] = src.lines.filter((l) => !isReturn(d.type) || l.kind === 'item').map((l) => ({
      kind: l.kind ?? 'item', item_id: l.item_id, description: l.description, hsn: l.hsn ?? '', unit: l.unit ?? '', qty: isReturn(d.type) ? 0 : l.qty,
      rate: l.rate, discount_pct: l.discount_pct, price_incl_tax: l.price_incl_tax, gst_rate: l.gst_rate, cess_rate: l.cess_rate, mrp: l.mrp ?? null,
      batch_no: l.batch_no ?? null, expiry: l.expiry ?? null, unit_factor: l.unit_factor ?? 1,
      source_line_id: l.id, ...(isReturn(d.type) ? { max: l.qty - (done.get(l.id!) ?? 0) } : {}),
    }))
    set({
      lines: ls, source_id: sid, place_of_supply: src.place_of_supply ?? d.place_of_supply,
      ...(isReturn(d.type) ? { ref_no: src.type === 'purchase' ? (src.ref_no || src.number) : src.number, ref_date: src.type === 'purchase' ? (src.ref_date || src.date) : src.date }
        : { bill_discount: src.bill_discount_pct ? 0 : src.bill_discount, bill_discount_pct: src.bill_discount_pct, notes: src.notes ?? d.notes }),
    })
    setPicker(null)
    toast(isReturn(d.type) ? 'Enter the quantity returned for each item' : `Copied from ${src.number}`)
  }

  const save = (thenShare = false) => {
    const live = d.lines.filter((l) => l.kind === 'charge' ? l.rate !== 0 : l.qty > 0)
    if (!live.some((l) => l.kind === 'item')) return toast(isReturn(d.type) ? 'Enter quantity for at least one item' : 'Add at least one item')
    if (live.some((l) => !l.description.trim())) return toast('Every line needs a name')
    const over = live.find((l) => (l as DraftLine & { max?: number }).max !== undefined && l.qty > (l as DraftLine & { max?: number }).max!)
    if (over) return toast(`${over.description}: return quantity is more than sold`)
    if (d.type === 'purchase' && d.party_id && !d.ref_no.trim()) return toast("Enter the supplier's bill number")
    if (!unreg && profile.gstType === 'regular' && d.type === 'sale' && live.some((l) => l.kind === 'item' && !l.hsn)) {
      if (!confirm('Some items have no HSN/SAC code. GST invoices need HSN. Save anyway?')) return
    }
    try {
      const cashFull = !d.party_id && hasPayment && d.paid < totals.total
      const vid = saveVoucher(db, profile, { ...d, lines: live, paid: cashFull ? totals.total : d.paid })
      bump()
      toast(`${VOUCHER_LABEL[d.type]} saved`)
      nav(`/voucher/${vid}${thenShare ? '?share=1' : ''}`, { replace: true })
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const title = d.type === 'sale' && mode === 'none' ? (unreg ? 'Invoice' : 'Bill of Supply') : d.type === 'purchase' && !d.party_id ? 'Cash Purchase' : VOUCHER_LABEL[d.type]
  return (
    <>
      <TopBar title={d.id ? `Edit ${title}` : title}
        sub={unreg ? 'No GST (firm not registered)' : mode === 'inter' ? 'Inter-state (IGST)' : mode === 'intra' ? 'Intra-state (CGST + SGST)' : 'No GST'} />
      <div className="page" style={{ paddingBottom: 130 }}>
        <div className="card form">
          {seriesList.length > 1 && !internalNo && (
            <Seg value={d.series} onChange={(v) => { set({ series: v, seq: nextSeq(db, d.type, v, d.date) }); setSeqTouched(false) }} options={seriesList.map((s) => ({ v: s.id, l: s.name }))} />
          )}
          <div className="grid2">
            {internalNo ? (
              <Field label="Voucher no. (internal)"><input value={`${before}${String(d.seq).padStart(series.padding, '0')}${after}`} readOnly /></Field>
            ) : (
              <Field label={`${title} no.`} hint={gaps.length ? `Skipped: ${gaps.slice(0, 3).map((g) => g.number).join(', ')}${gaps.length > 3 ? '…' : ''}` : 'Only the serial can be changed'}>
                <div className="row" style={{ gap: 0, border: '1.5px solid var(--line-strong)', borderRadius: 12, overflow: 'hidden', background: 'var(--field)' }}>
                  {before && <span className="small" style={{ padding: '0 0 0 10px', color: 'var(--muted)', whiteSpace: 'nowrap' }}>{before}</span>}
                  <NumInput value={d.seq} onChange={(n) => { setSeqTouched(true); set({ seq: n }) }} aria-label="Serial number"
                    style={{ border: 0, minHeight: 44, width: '100%', minWidth: 50, padding: '0 6px', fontWeight: 700, background: 'transparent', outline: 0 }} />
                  {after && <span className="small" style={{ paddingRight: 10, color: 'var(--muted)' }}>{after}</span>}
                </div>
              </Field>
            )}
            <Field label="Date"><input type="date" value={d.date} onChange={(e) => changeDate(e.target.value)} /></Field>
          </div>
          {d.type === 'purchase' && (
            <div className="grid2">
              <Field label="Supplier bill no. *"><input value={d.ref_no} onChange={(e) => set({ ref_no: e.target.value })} placeholder="As printed on their bill" /></Field>
              <Field label="Supplier bill date"><input type="date" value={d.ref_date} onChange={(e) => set({ ref_date: e.target.value })} /></Field>
            </div>
          )}
        </div>

        <button className="card row" style={{ border: 0, textAlign: 'left', cursor: 'pointer', width: '100%' }} onClick={() => setPicker('party')}>
          <div className="grow">
            <div className="small" style={{ fontWeight: 700, color: 'var(--faint)', letterSpacing: 0.4 }}>{purchaseSide ? 'SUPPLIER' : 'BILL TO'}</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{d.party.name}</div>
            <div className="small muted">{[d.party.gstin, stateLabel(d.party.state_code)].filter(Boolean).join(' · ') || 'Tap to choose a party'}</div>
          </div>
          {d.party_id ? (
            <div className="right">
              <div className="small muted">{balance > 0.005 ? 'Receivable' : balance < -0.005 ? 'Payable' : 'Balance'}</div>
              <div style={{ fontWeight: 800, color: balance > 0.005 ? 'var(--ok)' : balance < -0.005 ? 'var(--bad)' : undefined }}>{money(Math.abs(balance))}</div>
            </div>
          ) : <Icon name="down" />}
        </button>

        {canPickSource && (
          <button className="btn" onClick={() => setPicker('source')}>
            <Icon name="doc" size={18} /> {isReturn(d.type) ? (d.source_id ? `Against ${d.ref_no} · change` : 'Select original invoice') : 'Copy from quotation / proforma / challan'}
          </button>
        )}

        {items.map(({ l, i }) => {
          const c = lines[i]
          const it = l.item_id ? stock.get(l.item_id) : undefined
          const max = (l as DraftLine & { max?: number }).max
          const lowStock = d.type === 'sale' && it && it.kind === 'goods' && it.track_stock && l.qty > it.stock
          return (
            <div key={i} className="line-card">
              <div className="row between" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div style={{ fontWeight: 700 }}>{l.description}</div>
                  <div className="small muted">
                    {!unreg && l.hsn ? `HSN ${l.hsn} · ` : ''}{l.unit}{mode !== 'none' ? ` · GST ${l.gst_rate}%` : ''}{l.mrp ? ` · MRP ₹${fmt(l.mrp)}` : ''}
                    {max !== undefined ? ` · Sold ${max + (l.qty || 0) - (l.qty || 0)} left to return` : ''}
                  </div>
                </div>
                <div style={{ fontWeight: 800 }}>{money(c.amount)}</div>
              </div>
              <div className="row" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
                <label className="field" style={{ width: 110 }}><span>Rate{l.price_incl_tax ? ' (incl. GST)' : ''}</span><NumInput className="input" value={l.rate} onChange={(n) => setLine(i, { rate: n })} style={{ minHeight: 38 }} /></label>
                <label className="field" style={{ width: 70 }}><span>Disc %</span><NumInput className="input" value={l.discount_pct} onChange={(n) => setLine(i, { discount_pct: n })} style={{ minHeight: 38 }} /></label>
                <div className="field grow" style={{ alignItems: 'flex-end' }}><span>Qty</span>
                  <div className="qty">
                    <button aria-label="Decrease" onClick={() => (l.qty <= (max !== undefined ? 0 : 1) ? (max !== undefined ? undefined : removeLine(i)) : setLine(i, { qty: l.qty - 1 }))}>−</button>
                    <NumInput value={l.qty} onChange={(n) => setLine(i, { qty: n })} aria-label="Quantity" />
                    <button aria-label="Increase" onClick={() => setLine(i, { qty: l.qty + 1 })}>+</button>
                  </div>
                </div>
              </div>
              {(ft.batch || ft.altUnit) && it && it.kind === 'goods' && (ft.batch || it.alt_unit) && (
                <div className="row" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
                  {ft.altUnit && it.alt_unit && it.alt_factor ? <label className="field" style={{ width: 120 }}><span>Unit</span><select className="input" aria-label={`Unit ${l.description}`} style={{ minHeight: 38 }} value={(l.unit_factor ?? 1) > 1 ? 'alt' : 'base'} onChange={(e) => changeUnit(i, e.target.value === 'alt')}><option value="base">{it.unit}</option><option value="alt">{it.alt_unit} ({it.alt_factor} {it.unit})</option></select></label> : null}
                  {ft.batch && <label className="field" style={{ width: 120 }}><span>Batch</span><input className="input" aria-label={`Batch ${l.description}`} style={{ minHeight: 38 }} value={l.batch_no ?? ''} onChange={(e) => setLine(i, { batch_no: e.target.value.toUpperCase() })} list={`batches-${l.item_id}`} /></label>}
                  {ft.batch && <label className="field" style={{ width: 130 }}><span>Expiry</span><input className="input" type="month" aria-label={`Expiry ${l.description}`} style={{ minHeight: 38 }} value={l.expiry ?? ''} onChange={(e) => setLine(i, { expiry: e.target.value })} /></label>}
                  {ft.batch && <datalist id={`batches-${l.item_id}`}>{batchesOf(l.item_id!).map((b) => <option key={b.batch_no} value={b.batch_no}>{`${b.qty} left${b.expiry ? `, exp ${b.expiry}` : ''}`}</option>)}</datalist>}
                </div>
              )}
              {lowStock && <div className="chip warn" style={{ marginTop: 6 }}>Only {it!.stock} {it!.unit} in stock</div>}
              {max !== undefined && l.qty > max && <div className="chip bad" style={{ marginTop: 6 }}>More than sold ({max})</div>}
              <button className="link small" onClick={() => setOpenLine(openLine === i ? null : i)}>{openLine === i ? 'Hide' : 'More: name, GST, HSN, MRP'}</button>
              {openLine === i && (
                <div className="form" style={{ marginTop: 4 }}>
                  <Field label="Description"><input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
                  {!unreg && (
                    <div className="grid3">
                      <Field label="GST"><select value={l.gst_rate} onChange={(e) => setLine(i, { gst_rate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
                      <Field label="HSN/SAC"><input value={l.hsn} onChange={(e) => setLine(i, { hsn: e.target.value.replace(/\D/g, '') })} /></Field>
                      <Field label="MRP"><NumInput className="input" value={l.mrp ?? 0} onChange={(n) => setLine(i, { mrp: n || null })} /></Field>
                    </div>
                  )}
                  {unreg && <Field label="MRP"><NumInput className="input" value={l.mrp ?? 0} onChange={(n) => setLine(i, { mrp: n || null })} /></Field>}
                  {!unreg && <Toggle label="Rate includes GST" checked={!!l.price_incl_tax} onChange={(v) => setLine(i, { price_incl_tax: v ? 1 : 0 })} />}
                  <button className="btn danger small" onClick={() => { removeLine(i); setOpenLine(null) }}>Remove line</button>
                </div>
              )}
            </div>
          )
        })}

        {ft.barcode && (!isReturn(d.type) || !d.source_id) && (
          <div className="row" style={{ gap: 8 }}>
            <input className="input grow" aria-label="Scan or type barcode" placeholder="Scan or type barcode, then Enter" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); byBarcode(code) } }} />
            <button className="btn" onClick={() => setScan(true)}>Camera</button>
          </div>
        )}
        {scan && <BarcodeScanner onCode={(c) => { setScan(false); byBarcode(c) }} onClose={() => setScan(false)} />}
        {!isReturn(d.type) || !d.source_id ? (
          <button className="btn block" style={{ borderStyle: 'dashed', borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => setPicker('item')}>
            <Icon name="plus" /> Add item
          </button>
        ) : null}

        {items.length > 0 && !isReturn(d.type) && (
          <div className="card form">
            <h2 style={{ margin: 0 }}>Discount and other charges</h2>
            <div className="row" style={{ gap: 8 }}>
              <span className="grow">Bill discount</span>
              <NumInput className="input" style={{ width: 100 }} value={discPct ? d.bill_discount_pct : d.bill_discount}
                onChange={(n) => set(discPct ? { bill_discount_pct: n, bill_discount: 0 } : { bill_discount: n, bill_discount_pct: 0 })} aria-label="Bill discount" />
              <div style={{ width: 96 }}><Seg value={discPct ? '%' : '₹'} onChange={(v) => {
                const cur = d.bill_discount_pct || d.bill_discount
                setDiscPct(v === '%')
                set(v === '%' ? { bill_discount_pct: cur, bill_discount: 0 } : { bill_discount: cur, bill_discount_pct: 0 })
              }} options={[{ v: '₹', l: '₹' }, { v: '%', l: '%' }]} /></div>
            </div>
            {billDiscount > 0 && <div className="small muted">Discount {money(billDiscount)} is shared over the items, so GST is charged on the discounted value.</div>}
            {charges.map(({ l, i }) => (
              <div key={i} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <input className="input grow" style={{ minWidth: 140 }} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} aria-label="Charge name" list="charge-names" />
                <NumInput className="input" style={{ width: 100 }} value={l.rate} onChange={(n) => setLine(i, { rate: n })} aria-label="Charge amount" />
                {!unreg && <select className="input" style={{ width: 96 }} value={l.gst_rate} onChange={(e) => setLine(i, { gst_rate: Number(e.target.value) })} aria-label="GST on charge">
                  <option value={0}>No GST</option>{GST_RATES.filter((r) => r).map((r) => <option key={r} value={r}>{r}%</option>)}</select>}
                <button className="icon-btn" aria-label="Remove charge" onClick={() => removeLine(i)}><Icon name="x" size={16} /></button>
              </div>
            ))}
            <datalist id="charge-names">{CHARGE_NAMES.map((c) => <option key={c} value={c} />)}</datalist>
            <button className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setD((o) => ({ ...o, lines: [...o.lines, {
              kind: 'charge', item_id: null, description: 'Transport / Freight', hsn: '9965', unit: '', qty: 1, rate: 0, discount_pct: 0, price_incl_tax: 0, gst_rate: unreg ? 0 : 18, cess_rate: 0, mrp: null,
            }] }))}>+ Add charge (transport, loading, packing…)</button>
          </div>
        )}

        {items.length > 0 && (
          <div className="card small">
            <div className="sum-row"><span>Items value</span><span>{money(itemGross)}</span></div>
            {billDiscount > 0 && <div className="sum-row"><span>Less: bill discount</span><span>− {money(billDiscount)}</span></div>}
            {charges.filter((c) => c.l.rate).map(({ l, i }) => <div key={i} className="sum-row"><span>{l.description}</span><span>{money(lines[i].taxable)}</span></div>)}
            {mode !== 'none' && <div className="sum-row"><span>Taxable value</span><span>{money(totals.taxable)}</span></div>}
            {totals.cgst > 0 && <div className="sum-row"><span>CGST</span><span>{money(totals.cgst)}</span></div>}
            {totals.sgst > 0 && <div className="sum-row"><span>SGST</span><span>{money(totals.sgst)}</span></div>}
            {totals.igst > 0 && <div className="sum-row"><span>IGST</span><span>{money(totals.igst)}</span></div>}
            {totals.cess > 0 && <div className="sum-row"><span>Cess</span><span>{money(totals.cess)}</span></div>}
            {totals.roundOff !== 0 && <div className="sum-row"><span>Round off</span><span>{money(totals.roundOff)}</span></div>}
            <div className="sum-row total"><span>Total</span><span>{money(totals.total)}</span></div>
          </div>
        )}

        {hasPayment && items.length > 0 && (
          <div className="card form">
            <Field label={purchaseSide ? 'Paid now' : 'Received now'}>
              <Seg value={d.payment_mode} onChange={(v) => set({ payment_mode: v, paid: v === 'Credit' ? 0 : (d.paid || totals.total) })}
                options={(d.party_id ? ['Cash', 'UPI', 'Bank', 'Credit'] : ['Cash', 'UPI', 'Bank']).map((m) => ({ v: m, l: m }))} />
            </Field>
            {d.payment_mode !== 'Credit' && (
              <div className="row">
                <NumInput className="input" value={d.paid} onChange={(n) => set({ paid: n })} aria-label="Amount paid" />
                <button className="btn small" onClick={() => set({ paid: totals.total })}>Full</button>
              </div>
            )}
            {!d.party_id && d.paid < totals.total && <div className="small muted">No party chosen, so the full amount is saved as {purchaseSide ? 'paid' : 'received'}.</div>}
            {d.type === 'sale' && d.party_id && (
              <Field label="Due date"><input type="date" value={d.due_date} onChange={(e) => set({ due_date: e.target.value })} /></Field>
            )}
          </div>
        )}

        <button className="link" onClick={() => setShowMore(!showMore)}>{showMore ? 'Hide' : 'Show'} more details (place of supply, transport, notes)</button>
        {showMore && (
          <div className="card form">
            {!unreg && (
              <Field label="Place of supply">
                <select value={d.place_of_supply} onChange={(e) => set({ place_of_supply: e.target.value })}>
                  {stateOptions.map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}
                </select>
              </Field>
            )}
            {!unreg && (purchaseSide || profile.showReverseCharge) && <Toggle label="Reverse charge applies" checked={d.reverse_charge} onChange={(v) => set({ reverse_charge: v })} />}
            {isReturn(d.type) && (
              <div className="grid2">
                <Field label="Original invoice no."><input value={d.ref_no} onChange={(e) => set({ ref_no: e.target.value })} /></Field>
                <Field label="Dated"><input type="date" value={d.ref_date} onChange={(e) => set({ ref_date: e.target.value })} /></Field>
              </div>
            )}
            {Object.keys(d.extra).map((k) => (
              <Field key={k} label={k}><input value={d.extra[k]} onChange={(e) => set({ extra: { ...d.extra, [k]: e.target.value } })} /></Field>
            ))}
            {!purchaseSide && <Field label="Ship to (if different)"><textarea value={d.party.ship_address ?? ''} onChange={(e) => set({ party: { ...d.party, ship_address: e.target.value } })} /></Field>}
            <Field label="Notes on the document"><textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          </div>
        )}
      </div>

      <div className="footer-bar">
        <div className="grow"><div className="small muted">Total ({items.filter((x) => x.l.qty > 0).length} items)</div><div style={{ fontSize: '1.35em', fontWeight: 800 }}>{money(totals.total)}</div></div>
        <button className="btn" onClick={() => save(false)}>Save</button>
        <button className="btn primary" onClick={() => save(true)}>Save &amp; Share</button>
      </div>

      {picker === 'party' && <PartyPicker purchase={purchaseSide} allowCash={!isReturn(d.type)} onPick={pickParty} onClose={() => setPicker(null)} />}
      {picker === 'item' && <ItemPicker purchase={purchaseSide} onPick={addItem} onClose={() => setPicker(null)} />}
      {picker === 'source' && d.party_id && <SourcePicker partyId={d.party_id} type={d.type} onPick={loadSource} onClose={() => setPicker(null)} />}
    </>
  )
}

function SourcePicker({ partyId, type, onPick, onClose }: { partyId: number; type: VoucherType; onPick: (id: number) => void; onClose: () => void }) {
  const { db } = useFirm()
  const types: VoucherType[] = type === 'sale_return' ? ['sale'] : type === 'purchase_return' ? ['purchase'] : ['quotation', 'proforma', 'challan']
  const rows = listVouchers(db, types, '', 100, partyId).filter((v) => v.status === 'active')
  return (
    <Sheet title={isReturn(type) ? 'Select original invoice' : 'Copy from'} onClose={onClose}>
      {rows.length === 0 ? <div className="empty">No {types.map((t) => VOUCHER_LABEL[t].toLowerCase()).join(' / ')} for this party</div> : (
        <div className="list" style={{ border: '1px solid var(--line)' }}>
          {rows.map((v) => (
            <button key={v.id} className="list-row" onClick={() => onPick(v.id)}>
              <div className="grow"><div className="t">{v.type === 'purchase' && v.ref_no ? `${v.ref_no} (${v.number})` : v.number}</div><div className="s">{fmtDate(v.date)} · {VOUCHER_LABEL[v.type]}</div></div>
              <b>{money(v.total)}</b>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  )
}

function PartyPicker({ purchase, allowCash, onPick, onClose }: { purchase: boolean; allowCash: boolean; onPick: (p: Party | null) => void; onClose: () => void }) {
  const { db, bump, profile } = useFirm()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [np, setNp] = useState({ name: '', gstin: '', phone: '', state_code: profile.stateCode, address: '', legal_name: '', city: '', pincode: '' })
  const rows = listParties(db, q, purchase ? 'supplier' : 'customer')
  if (adding) {
    const add = () => {
      if (!np.name.trim()) return toast('Enter party name')
      if (np.gstin && !checkGstin(np.gstin).ok) return toast('GSTIN is not valid')
      const pid = saveParty(db, {
        name: np.name.trim(), kind: purchase ? 'supplier' : 'customer', reg_type: np.gstin ? 'regular' : 'unregistered', gstin: np.gstin || null,
        legal_name: np.legal_name || null, state_code: np.state_code, address: np.address || null, city: np.city || null, pincode: np.pincode || null, phone: np.phone || null, email: null, pan: null,
        opening_balance: 0, credit_days: 0,
      })
      bump()
      onPick(getParty(db, pid)!)
    }
    return (
      <Sheet title="New party" onClose={onClose}>
        <div className="form">
          <GstinField value={np.gstin} onChange={(v) => setNp({ ...np, gstin: v })} onValid={(st) => setNp((o) => ({ ...o, state_code: st }))}
            onFetched={(g) => setNp((o) => ({ ...o, name: g.tradeName, legal_name: g.legalName, state_code: g.stateCode, address: g.address, city: g.city, pincode: g.pincode }))} />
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
        {allowCash && <button className="list-row" onClick={() => onPick(null)}><span className="avatar">₹</span><div className="grow"><div className="t">{purchase ? 'Cash purchase (no supplier)' : 'Cash sale (no party)'}</div><div className="s">{purchase ? 'Paid in cash, no supplier account' : 'B2C walk-in customer'}</div></div></button>}
        {rows.map((p) => (
          <button key={p.id} className="list-row" onClick={() => onPick(p)}>
            <span className="avatar">{initials(p.name)}</span>
            <div className="grow"><div className="t">{p.name}</div><div className="s">{p.gstin || p.phone || ''}</div></div>
            <div className="right">
              <div className="small" style={{ fontWeight: 700, color: p.balance > 0.005 ? 'var(--ok)' : p.balance < -0.005 ? 'var(--bad)' : 'var(--muted)' }}>{money(Math.abs(p.balance))}</div>
              <div className="small muted">{p.balance > 0.005 ? 'receivable' : p.balance < -0.005 ? 'payable' : 'settled'}</div>
            </div>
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
  const unreg = profile.gstType === 'unregistered'
  const [ni, setNi] = useState({ name: '', hsn: '', unit: 'PCS', gst_rate: unreg ? 0 : 18, price: 0, kind: profile.businessType === 'services' ? 'service' as const : 'goods' as const })
  const rows = useMemo(() => listItems(db, q), [db, q, version])
  if (adding) {
    const add = () => {
      if (!ni.name.trim()) return toast('Enter item name')
      const iid = saveItem(db, {
        name: ni.name.trim(), kind: ni.kind, hsn: ni.hsn || null, unit: ni.kind === 'service' ? 'OTH' : ni.unit,
        gst_rate: ni.gst_rate, cess_rate: 0, sale_price: purchase ? 0 : ni.price, purchase_price: purchase ? ni.price : 0, mrp: null,
        price_incl_tax: 0, opening_stock: 0, low_stock: 0, track_stock: profile.trackStock && ni.kind === 'goods' ? 1 : 0,
      })
      bump()
      setAdding(false)
      setNi({ ...ni, name: '', hsn: '', price: 0 })
      onPick(iid)
    }
    return (
      <Sheet title="New item" onClose={onClose}>
        <div className="form">
          <Seg value={ni.kind} onChange={(v) => setNi({ ...ni, kind: v })} options={[{ v: 'goods', l: 'Goods' }, { v: 'service', l: 'Service' }]} />
          <Field label="Item name *"><input autoFocus value={ni.name} onChange={(e) => setNi({ ...ni, name: e.target.value })} /></Field>
          <div className="grid2">
            {!unreg && <Field label={ni.kind === 'service' ? 'SAC' : 'HSN'}><input value={ni.hsn} inputMode="numeric" onChange={(e) => setNi({ ...ni, hsn: e.target.value.replace(/\D/g, '') })} /></Field>}
            {ni.kind === 'goods' && <Field label="Unit"><select value={ni.unit} onChange={(e) => setNi({ ...ni, unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>}
          </div>
          <div className="grid2">
            <Field label={purchase ? 'Purchase price' : 'Sale price'}><NumInput className="input" value={ni.price} onChange={(n) => setNi({ ...ni, price: n })} /></Field>
            {!unreg && <Field label="GST"><select value={ni.gst_rate} onChange={(e) => setNi({ ...ni, gst_rate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>}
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
            <div className="grow"><div className="t">{i.name}</div><div className="s">{money(purchase ? i.purchase_price : i.sale_price)}/{i.unit}{!unreg ? ` · GST ${i.gst_rate}%` : ''}{i.kind === 'goods' && i.track_stock ? ` · Stock ${i.stock}` : i.kind === 'service' ? ' · Service' : ''}</div></div>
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

export { SALE_SIDE }
