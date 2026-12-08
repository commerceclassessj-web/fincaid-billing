import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { Seg, TopBar, initials } from '../components/ui'
import { listItems } from '../db/repo'
import { money } from '../lib/gst'
import { useFirm } from '../state/app'

export default function Items() {
  const { db, version } = useFirm()
  const [sp, setSp] = useSearchParams()
  const f = sp.get('f') ?? 'all'
  const [q, setQ] = useState('')
  const all = useMemo(() => listItems(db, q), [db, q, version])
  const rows = f === 'low' ? all.filter((i) => i.track_stock && i.kind === 'goods' && i.stock <= i.low_stock) : all
  const value = all.filter((i) => i.kind === 'goods').reduce((a, i) => a + Math.max(0, i.stock) * i.purchase_price, 0)
  return (
    <>
      <TopBar title="Items and stock" sub={`Stock value ${money(value)} at purchase price`} />
      <div className="page">
        <Seg value={f} onChange={(v) => setSp({ f: v })} options={[{ v: 'all', l: 'All items' }, { v: 'low', l: 'Low stock' }]} />
        <label className="search"><Icon name="search" /><input placeholder="Search item or HSN" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></label>
        {rows.length === 0 ? (
          <div className="card empty">No items here.<br /><Link className="link" to="/item/new">Add an item</Link></div>
        ) : (
          <div className="list">
            {rows.map((i) => (
              <Link key={i.id} to={`/item/${i.id}`} className="list-row">
                <span className="avatar">{initials(i.name)}</span>
                <div className="grow"><div className="t">{i.name}</div><div className="s">{i.hsn ? `HSN ${i.hsn} · ` : ''}GST {i.gst_rate}% · {money(i.sale_price)}/{i.unit}</div></div>
                {i.kind === 'goods' && i.track_stock ? (
                  <span className={`chip ${i.stock <= i.low_stock ? 'warn' : 'ok'}`}>{i.stock} {i.unit}</span>
                ) : <span className="chip">Service</span>}
              </Link>
            ))}
          </div>
        )}
        <Link to="/item/new" className="fab" aria-label="Add item"><Icon name="plus" size={26} stroke={2.5} /></Link>
      </div>
    </>
  )
}
