import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Seg } from '../components/ui'
import { glance, listItems } from '../db/repo'
import { fyOf, money, todayIso } from '../lib/gst'
import { useFirm } from '../state/app'

type Period = 'today' | 'week' | 'month' | 'fy'
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function range(p: Period): [string, string] {
  const t = new Date()
  const to = iso(t)
  if (p === 'today') return [to, to]
  if (p === 'week') { const f = new Date(t); f.setDate(t.getDate() - 6); return [iso(f), to] }
  if (p === 'month') return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), to]
  return [`${fyOf(to).start}-04-01`, to]
}

export default function Glance() {
  const { db, profile, version } = useFirm()
  const [period, setPeriod] = useState<Period>('today')
  const data = useMemo(() => { const [f, t] = range(period); return glance(db, f, t) }, [db, period, version])
  const days = useMemo(() => {
    const out: { d: string; v: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(); dt.setDate(dt.getDate() - i)
      const s = iso(dt)
      out.push({ d: dt.toLocaleDateString('en-IN', { weekday: 'short' }), v: glance(db, s, s).sales })
    }
    return out
  }, [db, version])
  const max = Math.max(1, ...days.map((x) => x.v))
  const low = useMemo(() => listItems(db).filter((i) => i.track_stock && i.kind === 'goods' && i.stock <= i.low_stock).slice(0, 5), [db, version])
  const label = { today: 'Sales today', week: 'Sales, last 7 days', month: 'Sales this month', fy: 'Sales this FY' }[period]

  return (
    <div className="page">
      <div className="row between">
        <div><h1 style={{ fontSize: '1.5em', fontWeight: 800 }}>Glance</h1><div className="small muted">{profile.name} · {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div></div>
      </div>
      <Seg value={period} onChange={setPeriod} options={[{ v: 'today', l: 'Today' }, { v: 'week', l: 'Week' }, { v: 'month', l: 'Month' }, { v: 'fy', l: 'FY' }]} />
      <div className="card" style={{ background: 'var(--accent)', color: '#fff' }}>
        <div className="small" style={{ opacity: 0.9 }}>{label}</div>
        <div style={{ fontSize: '2em', fontWeight: 800, marginTop: 4 }}>{money(data.sales)}</div>
        <div className="row small" style={{ gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
          <span>{data.n} invoices</span><span>GST {money(data.gst)}</span><span>Cash {money(data.cash)}</span>
        </div>
      </div>
      <div className="grid2 wide4">
        <Link to="/parties?f=receive" className="tile"><div className="lbl"><span className="dot" style={{ background: '#16A34A' }} />To receive</div><div className="val" style={{ color: data.receivable ? 'var(--ok)' : undefined }}>{money(data.receivable)}</div></Link>
        <Link to="/parties?f=pay" className="tile"><div className="lbl"><span className="dot" style={{ background: '#DC2626' }} />To pay</div><div className="val" style={{ color: data.payable ? 'var(--bad)' : undefined }}>{money(data.payable)}</div></Link>
        <Link to="/sales?t=purchase" className="tile"><div className="lbl"><span className="dot" style={{ background: '#6366F1' }} />Purchases</div><div className="val">{money(data.purchases)}</div></Link>
        <Link to="/items?f=low" className="tile"><div className="lbl"><span className="dot" style={{ background: '#EA580C' }} />Low stock</div><div className="val" style={{ color: data.lowStock ? 'var(--warn)' : undefined }}>{data.lowStock} items</div></Link>
      </div>
      <div className="card">
        <h2>Sales, last 7 days</h2>
        <div className="row" style={{ alignItems: 'flex-end', height: 110, gap: 10 }}>
          {days.map((x, i) => (
            <div key={i} className="grow" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }} title={money(x.v)}>
              <div style={{ width: '100%', height: `${Math.max(3, (x.v / max) * 85)}%`, borderRadius: '6px 6px 2px 2px', background: i === 6 ? 'var(--accent)' : 'var(--line-strong)' }} />
              <span className="small muted">{x.d}</span>
            </div>
          ))}
        </div>
      </div>
      {low.length > 0 && (
        <div className="card">
          <h2>Low stock</h2>
          {low.map((i) => <Link key={i.id} to={`/item/${i.id}`} className="row between" style={{ minHeight: 40 }}><span>{i.name}</span><span className="chip warn">{i.stock} {i.unit}</span></Link>)}
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>Cash and bank balances and GST payable tiles arrive with the accounting module. As of {todayIso().split('-').reverse().join('-')}.</p>
    </div>
  )
}
