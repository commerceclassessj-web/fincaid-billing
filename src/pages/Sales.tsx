import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { Seg } from '../components/ui'
import { listVouchers } from '../db/repo'
import type { VoucherType } from '../db/types'
import { fmtDate, money } from '../lib/gst'
import { useFirm } from '../state/app'

const TABS: { v: string; l: string; types: VoucherType[]; newType: VoucherType }[] = [
  { v: 'sale', l: 'Sales', types: ['sale'], newType: 'sale' },
  { v: 'purchase', l: 'Purchases', types: ['purchase'], newType: 'purchase' },
  { v: 'returns', l: 'Returns', types: ['sale_return', 'purchase_return'], newType: 'sale_return' },
  { v: 'other', l: 'Quotes & Challans', types: ['quotation', 'proforma', 'challan'], newType: 'quotation' },
]

export function statusChip(v: { status: string; total: number; paid: number; type: string }) {
  if (v.status === 'cancelled') return <span className="chip">Cancelled</span>
  if (!['sale', 'purchase'].includes(v.type)) return null
  if (v.paid >= v.total) return <span className="chip ok">Paid</span>
  if (v.paid > 0) return <span className="chip warn">Partly paid</span>
  return <span className="chip bad">Unpaid</span>
}

export default function Sales() {
  const { db, version } = useFirm()
  const [sp, setSp] = useSearchParams()
  const tab = TABS.find((t) => t.v === sp.get('t')) ?? TABS[0]
  const [q, setQ] = useState('')
  const rows = useMemo(() => listVouchers(db, tab.types, q), [db, tab, q, version])
  const total = rows.filter((r) => r.status === 'active').reduce((a, r) => a + r.total, 0)
  return (
    <div className="page">
      <h1 style={{ fontSize: '1.5em', fontWeight: 800 }}>Bills</h1>
      <Seg value={tab.v} onChange={(v) => setSp({ t: v })} options={TABS.map((t) => ({ v: t.v, l: t.l }))} />
      <label className="search"><Icon name="search" /><input placeholder="Search number or party" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></label>
      <div className="row between small muted"><span>{rows.length} documents</span><span>Total {money(total)}</span></div>
      {rows.length === 0 ? (
        <div className="card empty">No documents yet.<br /><Link className="link" to={`/voucher/new/${tab.newType}`}>Create the first one</Link></div>
      ) : (
        <div className="list">
          {rows.map((r) => (
            <Link key={r.id} to={`/voucher/${r.id}`} className="list-row" style={{ opacity: r.status === 'cancelled' ? 0.55 : 1 }}>
              <div className="grow">
                <div className="t">{r.party_name || 'Cash sale'}</div>
                <div className="s">{r.number} · {fmtDate(r.date)}{r.type !== tab.types[0] ? ` · ${r.type.replace('_', ' ')}` : ''}</div>
              </div>
              <div className="right">
                <div className="t">{money(r.total)}</div>
                {statusChip(r)}
              </div>
            </Link>
          ))}
        </div>
      )}
      <Link to={`/voucher/new/${tab.newType}`} className="fab" aria-label="New"><Icon name="plus" size={26} stroke={2.5} /></Link>
    </div>
  )
}
