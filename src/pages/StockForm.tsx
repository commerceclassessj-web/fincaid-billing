import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { Field, NumInput, Sheet, TopBar, toast } from '../components/ui'
import { saveStockVoucher, type StockLine } from '../db/entries'
import { getVoucher, listItems } from '../db/repo'
import type { Item, VoucherType } from '../db/types'
import { fmt, round2, todayIso } from '../lib/gst'
import { useFirm } from '../state/app'

type StockItem = Item & { stock: number }

function ItemSheet({ items, onPick, onClose }: { items: StockItem[]; onPick: (i: StockItem) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const list = items.filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <Sheet title="Choose item" onClose={onClose}>
      <label className="search" style={{ marginBottom: 10 }}><Icon name="search" /><input autoFocus placeholder="Search item" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" /></label>
      <div className="list" style={{ maxHeight: '55vh', overflow: 'auto' }}>
        {list.map((i) => <button key={i.id} className="list-row" onClick={() => onPick(i)}><div className="grow"><div className="t">{i.name}</div><div className="s">In stock {i.stock} {i.unit}</div></div></button>)}
      </div>
    </Sheet>
  )
}

export default function StockForm() {
  const { type: typeParam, id } = useParams()
  const { db, bump } = useFirm()
  const nav = useNavigate()
  const editing = id ? getVoucher(db, Number(id)) : undefined
  const type = (editing?.type ?? typeParam ?? 'stock_journal') as VoucherType
  const items = useMemo(() => listItems(db).filter((i) => i.kind === 'goods'), [db])
  const [date, setDate] = useState(editing?.date ?? todayIso())
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [out, setOut] = useState<StockLine[]>(editing ? editing.lines.filter((l) => l.qty < 0).map((l) => ({ item_id: l.item_id!, description: l.description, unit: l.unit, qty: -l.qty, rate: l.rate })) : [])
  const [inn, setInn] = useState<StockLine[]>(editing ? editing.lines.filter((l) => l.qty > 0).map((l) => ({ item_id: l.item_id!, description: l.description, unit: l.unit, qty: l.qty, rate: l.rate })) : [])
  const [pick, setPick] = useState<'out' | 'in' | null>(null)
  // physical stock: item id -> counted qty (only items the user typed)
  const [count, setCount] = useState<Record<number, number>>({})
  const [q, setQ] = useState('')
  const [onlyDiff, setOnlyDiff] = useState(false)

  const addTo = (side: 'out' | 'in', i: StockItem) => {
    const l = { item_id: i.id, description: i.name, unit: i.unit, qty: 1, rate: i.purchase_price }
    if (side === 'out') setOut([...out, l]); else setInn([...inn, l])
    setPick(null)
  }

  const save = () => {
    try {
      let lines: StockLine[]
      if (type === 'stock_audit') {
        lines = items.filter((i) => count[i.id] !== undefined && round2(count[i.id] - i.stock) !== 0)
          .map((i) => ({ item_id: i.id, description: i.name, unit: i.unit, qty: round2(count[i.id] - i.stock), rate: i.purchase_price }))
      } else {
        lines = [...out.map((l) => ({ ...l, qty: -Math.abs(l.qty) })), ...inn.map((l) => ({ ...l, qty: Math.abs(l.qty) }))]
      }
      const vid = saveStockVoucher(db, { id: editing?.id, type, date, notes, lines })
      bump()
      toast(type === 'stock_audit' ? 'Stock adjusted to physical count' : 'Stock transfer saved')
      nav(`/entry/${vid}`, { replace: true })
    } catch (e) { toast((e as Error).message) }
  }

  const lineEditor = (list: StockLine[], set: (l: StockLine[]) => void) => list.map((l, i) => (
    <div key={i} className="row" style={{ gap: 8 }}>
      <div className="grow"><div className="t">{l.description}</div><div className="small muted">{l.unit}</div></div>
      <NumInput className="input" style={{ width: 90 }} value={l.qty} onChange={(n) => set(list.map((x, k) => (k === i ? { ...x, qty: n } : x)))} aria-label={`Qty ${l.description}`} />
      <button className="icon-btn" aria-label="Remove" onClick={() => set(list.filter((_, k) => k !== i))}><Icon name="x" /></button>
    </div>
  ))

  if (type === 'stock_audit') {
    const shown = items.filter((i) => (!q || i.name.toLowerCase().includes(q.toLowerCase())) && (!onlyDiff || (count[i.id] !== undefined && count[i.id] !== i.stock)))
    const diffs = items.filter((i) => count[i.id] !== undefined && round2(count[i.id] - i.stock) !== 0)
    const value = round2(diffs.reduce((a, i) => a + (count[i.id] - i.stock) * i.purchase_price, 0))
    return (
      <>
        <TopBar title="Physical stock count" sub="Type the counted quantity. Only differences are adjusted." />
        <div className="page" style={{ paddingBottom: 120 }}>
          <div className="card form">
            <div className="grid2">
              <Field label="Count date"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
              <Field label="Show"><select value={onlyDiff ? 'd' : 'a'} onChange={(e) => setOnlyDiff(e.target.value === 'd')}><option value="a">All items</option><option value="d">Only differences</option></select></Field>
            </div>
            <label className="search"><Icon name="search" /><input placeholder="Search item" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" /></label>
          </div>
          <div className="card" style={{ padding: 0 }}>
            <div className="row small muted" style={{ padding: '8px 12px', fontWeight: 700 }}><span className="grow">Item</span><span style={{ width: 70, textAlign: 'right' }}>Book</span><span style={{ width: 96, textAlign: 'right' }}>Physical</span></div>
            {shown.map((i) => {
              const d = count[i.id] !== undefined ? round2(count[i.id] - i.stock) : 0
              return (
                <div key={i.id} className="row" style={{ padding: '8px 12px', borderTop: '1px solid var(--line)', gap: 8 }}>
                  <div className="grow"><div className="t">{i.name}</div>{d !== 0 && <div className="small" style={{ color: d < 0 ? 'var(--bad)' : 'var(--ok)' }}>{d > 0 ? '+' : ''}{d} {i.unit}</div>}</div>
                  <span style={{ width: 70, textAlign: 'right' }}>{i.stock}</span>
                  <input className="input" style={{ width: 96, textAlign: 'right' }} inputMode="decimal" placeholder={String(i.stock)} aria-label={`Physical ${i.name}`}
                    value={count[i.id] ?? ''} onChange={(e) => {
                      const v = e.target.value
                      setCount((c) => { const n = { ...c }; if (v === '') delete n[i.id]; else n[i.id] = Number(v); return n })
                    }} />
                </div>
              )
            })}
            {shown.length === 0 && <div className="empty small">No items</div>}
          </div>
          <Field label="Note"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Year-end stock count" /></Field>
        </div>
        <div className="footer-bar">
          <div className="grow"><div className="small muted">{diffs.length} items differ</div><b>Value {value >= 0 ? '+' : '−'}₹{fmt(Math.abs(value))}</b></div>
          <button className="btn primary grow" onClick={save}>Adjust stock</button>
        </div>
      </>
    )
  }

  return (
    <>
      <TopBar title={editing ? 'Edit stock transfer' : 'Stock transfer'} sub="Move stock from one item to another: repacking, conversion, damage" />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="card form"><Field label="Date"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
        <div className="card form">
          <h2 style={{ margin: 0 }}>Items going out (consumed)</h2>
          {lineEditor(out, setOut)}
          <button className="btn" onClick={() => setPick('out')}><Icon name="plus" size={18} /> Add item going out</button>
        </div>
        <div className="card form">
          <h2 style={{ margin: 0 }}>Items coming in (produced)</h2>
          {lineEditor(inn, setInn)}
          <button className="btn" onClick={() => setPick('in')}><Icon name="plus" size={18} /> Add item coming in</button>
        </div>
        <div className="card form"><Field label="Note"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. 1 bag rice 25 kg repacked into 25 packets of 1 kg" /></Field></div>
      </div>
      <div className="footer-bar"><button className="btn grow" onClick={() => nav(-1)}>Cancel</button><button className="btn primary grow" onClick={save}>Save</button></div>
      {pick && <ItemSheet items={items} onClose={() => setPick(null)} onPick={(i) => addTo(pick, i)} />}
    </>
  )
}
