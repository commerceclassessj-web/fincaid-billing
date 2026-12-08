import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/ui'
import { listItems, listParties, listVouchers } from '../db/repo'
import { fmtDate, money } from '../lib/gst'
import { useFirm } from '../state/app'

export default function Search() {
  const { db } = useFirm()
  const [q, setQ] = useState('')
  const r = useMemo(() => (q.trim().length < 2 ? null : {
    parties: listParties(db, q).slice(0, 8),
    items: listItems(db, q).slice(0, 8),
    bills: listVouchers(db, ['sale', 'purchase', 'sale_return', 'purchase_return', 'quotation', 'proforma', 'challan'], q, 10),
  }), [db, q])
  return (
    <>
      <TopBar title="Search" />
      <div className="page">
        <label className="search"><Icon name="search" /><input autoFocus placeholder="Party, item, invoice number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></label>
        {r && (
          <>
            {r.parties.length > 0 && <div className="list">{r.parties.map((p) => <Link key={p.id} className="list-row" to={`/party/${p.id}`}><div className="grow"><div className="t">{p.name}</div><div className="s">Party · {p.gstin || p.phone}</div></div></Link>)}</div>}
            {r.items.length > 0 && <div className="list">{r.items.map((i) => <Link key={i.id} className="list-row" to={`/item/${i.id}`}><div className="grow"><div className="t">{i.name}</div><div className="s">Item · stock {i.stock}</div></div></Link>)}</div>}
            {r.bills.length > 0 && <div className="list">{r.bills.map((v) => <Link key={v.id} className="list-row" to={`/voucher/${v.id}`}><div className="grow"><div className="t">{v.number}</div><div className="s">{v.party_name} · {fmtDate(v.date)}</div></div><b>{money(v.total)}</b></Link>)}</div>}
            {!r.parties.length && !r.items.length && !r.bills.length && <div className="card empty">Nothing found</div>}
          </>
        )}
      </div>
    </>
  )
}
