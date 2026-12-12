import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BarcodeScanner } from '../components/BarcodeScanner'
import { Field, NumInput, Seg, Toggle, TopBar, toast } from '../components/ui'
import { deleteItem, getItem, itemLedger, saveItem } from '../db/repo'
import { UNITS, type Item } from '../db/types'
import { GST_RATES, fmtDate, money } from '../lib/gst'
import { useFirm } from '../state/app'

type Draft = Omit<Item, 'id' | 'active'> & { id?: number }
const empty = (): Draft => ({
  name: '', kind: 'goods', hsn: '', unit: 'PCS', gst_rate: 18, cess_rate: 0, sale_price: 0, purchase_price: 0, mrp: null,
  price_incl_tax: 0, opening_stock: 0, low_stock: 0, track_stock: 1,
})

const MOVE: Record<string, [string, number]> = { sale: ['Sale', -1], purchase: ['Purchase', 1], sale_return: ['Sales return', 1], purchase_return: ['Purchase return', -1] }

export default function ItemForm() {
  const { id } = useParams()
  const { db, bump, version, profile } = useFirm()
  const nav = useNavigate()
  const existing = id && id !== 'new' ? getItem(db, Number(id)) : undefined
  const [editing, setEditing] = useState(!existing)
  const [it, setIt] = useState<Draft>(existing ? { ...existing } : { ...empty(), kind: profile.businessType === 'services' ? 'service' : 'goods', track_stock: profile.trackStock ? 1 : 0 })
  const set = (x: Partial<Draft>) => setIt((o) => ({ ...o, ...x }))
  const [scan, setScan] = useState(false)
  const ft = profile.features ?? {}
  const ledger = useMemo(() => (existing ? itemLedger(db, existing.id) : []), [db, existing?.id, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!it.name.trim()) return toast('Enter item name')
    if (it.hsn && !/^\d{4,8}$/.test(it.hsn)) return toast('HSN/SAC should be 4 to 8 digits')
    if (it.alt_unit && !(Number(it.alt_factor) > 0)) return toast('Enter how many main units make one second unit')
    if (it.barcode && db.get('SELECT id FROM items WHERE barcode = ? AND id != ?', [it.barcode, it.id ?? -1])) return toast('Another item has this barcode')
    const newId = saveItem(db, { ...it, name: it.name.trim(), hsn: it.hsn || null, barcode: it.barcode?.trim() || null, alt_unit: it.alt_unit || null, alt_factor: it.alt_unit ? Number(it.alt_factor) : null })
    bump()
    toast('Item saved')
    if (existing) setEditing(false)
    else nav(`/item/${newId}`, { replace: true })
  }

  if (existing && !editing) {
    return (
      <>
        <TopBar title={existing.name} sub={`HSN ${existing.hsn ?? '-'} · GST ${existing.gst_rate}%`} right={<button className="btn small" onClick={() => setEditing(true)}>Edit</button>} />
        <div className="page">
          <div className="grid3">
            <div className="tile"><div className="lbl">In stock</div><div className="val">{existing.kind === 'goods' ? `${existing.stock} ${existing.unit}` : '-'}</div></div>
            <div className="tile"><div className="lbl">Sale price</div><div className="val">{money(existing.sale_price)}</div></div>
            <div className="tile"><div className="lbl">Purchase</div><div className="val">{money(existing.purchase_price)}</div></div>
          </div>
          <div className="section-title"><h2>Stock movement</h2></div>
          <div className="list">
            <div className="list-row" style={{ cursor: 'default' }}><div className="grow"><div className="t">Opening stock</div></div><span className="chip">{existing.opening_stock}</span></div>
            {ledger.map((l, i) => (
              <Link key={i} to={`/voucher/${l.voucher_id}`} className="list-row">
                <div className="grow"><div className="t">{MOVE[l.type]?.[0]} · {l.number}</div><div className="s">{fmtDate(l.date)} · {l.party ?? 'Cash'} · @ {money(l.rate)}</div></div>
                <span className={`chip ${MOVE[l.type]?.[1] > 0 ? 'ok' : 'bad'}`}>{MOVE[l.type]?.[1] > 0 ? '+' : '−'}{l.qty}</span>
              </Link>
            ))}
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <TopBar title={existing ? 'Edit item' : 'New item'} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="card form">
          <Field label="This is a" hint={it.kind === 'service' ? 'Service: uses SAC code, no stock is kept' : 'Goods: uses HSN code, stock can be tracked'}>
            <Seg value={it.kind} onChange={(v) => set({ kind: v, unit: v === 'service' ? 'OTH' : it.unit === 'OTH' ? 'PCS' : it.unit, track_stock: v === 'service' ? 0 : it.track_stock })} options={[{ v: 'goods', l: 'Goods / product' }, { v: 'service', l: 'Service' }]} />
          </Field>
          <Field label="Item name *"><input value={it.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <div className="grid2">
            {profile.gstType !== 'unregistered' && <Field label={it.kind === 'service' ? 'SAC' : 'HSN'} hint={`Use at least ${profile.hsnDigits} digits`}><input value={it.hsn ?? ''} inputMode="numeric" maxLength={8} onChange={(e) => set({ hsn: e.target.value.replace(/\D/g, '') })} /></Field>}
            <Field label="Unit"><select value={it.unit} onChange={(e) => set({ unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
          </div>
          {profile.gstType !== 'unregistered' && <div className="grid2">
            <Field label="GST rate"><select value={it.gst_rate} onChange={(e) => set({ gst_rate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%{[12, 28].includes(r) ? ' (old slab)' : ''}</option>)}</select></Field>
            <Field label="Cess %"><NumInput className="input" value={it.cess_rate} onChange={(n) => set({ cess_rate: n })} /></Field>
          </div>}
        </div>
        <div className="card form">
          <div className="grid2">
            <Field label="Sale price"><NumInput className="input" value={it.sale_price} onChange={(n) => set({ sale_price: n })} /></Field>
            <Field label="Purchase price"><NumInput className="input" value={it.purchase_price} onChange={(n) => set({ purchase_price: n })} /></Field>
          </div>
          {profile.gstType !== 'unregistered' && <Toggle label="Prices include GST" checked={!!it.price_incl_tax} onChange={(v) => set({ price_incl_tax: v ? 1 : 0 })} />}
          <Field label="MRP / list price (optional)" hint="Can be printed as a column on invoices (Invoice design)"><NumInput className="input" value={it.mrp ?? 0} onChange={(n) => set({ mrp: n || null })} /></Field>
        </div>
        {it.kind === 'goods' && (ft.barcode || ft.altUnit) && (
          <div className="card form">
            {ft.barcode && <Field label="Barcode"><div className="row" style={{ gap: 8 }}><input className="input grow" aria-label="Barcode" value={it.barcode ?? ''} onChange={(e) => set({ barcode: e.target.value.trim() })} /><button type="button" className="btn small" onClick={() => setScan(true)}>Scan</button></div></Field>}
            {ft.altUnit && <div className="grid2">
              <Field label="Second unit"><select aria-label="Second unit" value={it.alt_unit ?? ''} onChange={(e) => set({ alt_unit: e.target.value || null })}><option value="">None</option>{UNITS.filter((u) => u !== it.unit).map((u) => <option key={u}>{u}</option>)}</select></Field>
              {it.alt_unit && <Field label={`1 ${it.alt_unit} = how many ${it.unit}`}><NumInput className="input" aria-label="Units per second unit" value={it.alt_factor ?? 0} onChange={(n) => set({ alt_factor: n })} /></Field>}
            </div>}
          </div>
        )}
        {scan && <BarcodeScanner onCode={(c) => { set({ barcode: c }); setScan(false) }} onClose={() => setScan(false)} />}
        {it.kind === 'goods' && (
          <div className="card form">
            <Toggle label="Track stock" checked={!!it.track_stock} onChange={(v) => set({ track_stock: v ? 1 : 0 })} />
            {!!it.track_stock && (
              <div className="grid2">
                <Field label="Opening stock"><NumInput className="input" value={it.opening_stock} onChange={(n) => set({ opening_stock: n })} /></Field>
                <Field label="Low stock alert at"><NumInput className="input" value={it.low_stock} onChange={(n) => set({ low_stock: n })} /></Field>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="footer-bar">
        {existing && <button className="btn danger" onClick={() => { if (confirm('Delete this item?')) { deleteItem(db, existing.id); bump(); nav('/items', { replace: true }) } }}>Delete</button>}
        <button className="btn grow" onClick={() => (existing ? setEditing(false) : nav(-1))}>Cancel</button>
        <button className="btn primary grow" onClick={save}>Save item</button>
      </div>
    </>
  )
}
