import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TopBar, toast } from '../components/ui'
import { createBulk, type BulkRow } from '../db/bulkB2c'
import { listItems } from '../db/repo'
import { fmt, fmtDate, todayIso } from '../lib/gst'
import { useFirm } from '../state/app'

const daysOf = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  const n = new Date(y, m, 0).getDate()
  return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)
}

export default function BulkB2c() {
  const { db, profile, bump, version } = useFirm()
  const [ym, setYm] = useState(todayIso().slice(0, 7))
  const [amt, setAmt] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<Record<string, string>>({})
  const [defMode, setDefMode] = useState('Cash')
  const items = useMemo(() => listItems(db), [db, version])
  const [mix, setMix] = useState<Record<number, number>>({})
  const [result, setResult] = useState<ReturnType<typeof createBulk> | null>(null)
  const days = daysOf(ym).filter((d) => d <= todayIso())
  const rows: BulkRow[] = days.map((d) => ({ date: d, amount: Number(amt[d] || 0), mode: mode[d] ?? defMode })).filter((r) => r.amount > 0)
  const total = rows.reduce((a, r) => a + r.amount, 0)
  const chosen = items.filter((i) => mix[i.id] > 0)
  const ready = rows.length > 0 && chosen.length > 0 && chosen.every((i) => i.sale_price > 0)

  const create = () => {
    const r = createBulk(db, profile, rows, chosen.map((item) => ({ item, share: mix[item.id] })))
    bump(); setResult(r)
    toast(`${r.made.length} invoices made${r.failed.length ? `, ${r.failed.length} could not be numbered` : ''}`)
    if (r.made.length) { setAmt({}); setMode({}) }
  }

  return (
    <>
      <TopBar title="Month-end B2C bills" sub={rows.length ? `${rows.length} bills · ₹ ${fmt(total)}` : 'One invoice for each day’s small cash/UPI sales'} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="banner info" style={{ display: 'block' }}>GST expects a bill at the time of sale. A single daily bill is allowed only for B2C sales under ₹200 each where the buyer did not ask for a bill. This screen is a convenience; dates and amounts are your responsibility.</div>
        <div className="card form">
          <label className="field"><span>Month</span><input type="month" aria-label="Month" value={ym} max={todayIso().slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} /></label>
          <div className="small" style={{ fontWeight: 700 }}>Items in these bills, with share of the amount</div>
          <div className="list">
            {items.filter((i) => i.sale_price > 0).slice(0, 60).map((i) => (
              <div key={i.id} className="list-row" style={{ gap: 8 }}>
                <div className="grow"><div className="t">{i.name}</div><div className="s">₹ {fmt(i.sale_price)}/{i.unit} · GST {i.gst_rate}%</div></div>
                <input className="input" style={{ width: 80 }} inputMode="decimal" aria-label={`Share ${i.name}`} placeholder="share %" value={mix[i.id] || ''} onChange={(e) => setMix({ ...mix, [i.id]: Number(e.target.value) || 0 })} />
              </div>
            ))}
          </div>
          <div className="small muted">Quantities are worked out from the item price; the rate is adjusted so each bill totals exactly the amount you enter.</div>
        </div>
        <div className="card form">
          <div className="row between">
            <div className="small" style={{ fontWeight: 700 }}>Sales per day (GST included)</div>
            <div className="chips">{['Cash', 'UPI'].map((m) => <button key={m} className={`chip ${defMode === m ? 'ok' : ''}`} onClick={() => setDefMode(m)}>{m}</button>)}</div>
          </div>
          {days.map((d) => (
            <div key={d} className="row" style={{ gap: 8 }}>
              <span style={{ width: 92 }} className="small">{fmtDate(d)}</span>
              <input className="input grow" inputMode="decimal" aria-label={`Amount ${d}`} value={amt[d] ?? ''} onChange={(e) => setAmt({ ...amt, [d]: e.target.value.replace(/[^\d.]/g, '') })} placeholder="0" />
              <select className="input" style={{ width: 90 }} aria-label={`Mode ${d}`} value={mode[d] ?? defMode} onChange={(e) => setMode({ ...mode, [d]: e.target.value })}><option>Cash</option><option>UPI</option></select>
            </div>
          ))}
        </div>
        {result && (
          <div className="card">
            <h2>Made {result.made.length} invoices</h2>
            {result.made.slice(0, 40).map((m) => <div key={m.number} className="small">{fmtDate(m.date)} · {m.number} · ₹ {fmt(m.total)}</div>)}
            {result.failed.map((f) => <div key={f.date} className="small" style={{ color: 'var(--bad)' }}>{fmtDate(f.date)} ₹ {fmt(f.amount)}: {f.msg}</div>)}
            {result.failed.length > 0 && <div className="small muted">Reserve numbers for those dates in <Link className="link" to="/settings/numbering">numbering</Link> (skip serials while billing) and try again.</div>}
          </div>
        )}
      </div>
      <div className="footer-bar no-print">
        <button className="btn primary grow" disabled={!ready} onClick={create}>Create {rows.length} invoice{rows.length === 1 ? '' : 's'}</button>
      </div>
    </>
  )
}
