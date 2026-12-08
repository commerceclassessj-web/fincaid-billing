import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { Seg, initials } from '../components/ui'
import { listParties } from '../db/repo'
import { money } from '../lib/gst'
import { useFirm } from '../state/app'

export default function Parties() {
  const { db, version } = useFirm()
  const [sp, setSp] = useSearchParams()
  const f = sp.get('f') ?? 'all'
  const [q, setQ] = useState('')
  const all = useMemo(() => listParties(db, q), [db, q, version])
  const rows = all.filter((p) => f === 'all' || (f === 'receive' ? p.balance > 0.005 : f === 'pay' ? p.balance < -0.005 : true))
  return (
    <div className="page">
      <div className="row between">
        <h1 style={{ fontSize: '1.5em', fontWeight: 800 }}>Parties</h1>
        <Link to="/items" className="btn small"><Icon name="box" size={16} /> Items</Link>
      </div>
      <Seg value={f} onChange={(v) => setSp({ f: v })} options={[{ v: 'all', l: 'All' }, { v: 'receive', l: 'To receive' }, { v: 'pay', l: 'To pay' }]} />
      <label className="search"><Icon name="search" /><input placeholder="Search name, GSTIN or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></label>
      {rows.length === 0 ? (
        <div className="card empty">No parties here yet.<br /><Link className="link" to="/party/new">Add a party</Link></div>
      ) : (
        <div className="list">
          {rows.map((p) => (
            <Link key={p.id} to={`/party/${p.id}`} className="list-row">
              <span className="avatar">{initials(p.name)}</span>
              <div className="grow"><div className="t">{p.name}</div><div className="s">{p.gstin || p.phone || p.kind}</div></div>
              <div className="right">
                <div className="t" style={{ color: p.balance > 0 ? 'var(--ok)' : p.balance < 0 ? 'var(--bad)' : undefined }}>{money(Math.abs(p.balance))}</div>
                <div className="s">{p.balance > 0.005 ? 'to receive' : p.balance < -0.005 ? 'to pay' : 'settled'}</div>
              </div>
            </Link>
          ))}
        </div>
      )}
      <Link to="/party/new" className="fab" aria-label="Add party"><Icon name="plus" size={26} stroke={2.5} /></Link>
    </div>
  )
}
