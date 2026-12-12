import { useMemo } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ReportPage, ShareDoc } from '../components/ShareDoc'
import { TopBar, toast } from '../components/ui'
import { getEntries, isStockType } from '../db/entries'
import { cancelVoucher, getVoucher } from '../db/repo'
import { VOUCHER_LABEL } from '../db/types'
import { amountInWords, fmt, fmtDate, money } from '../lib/gst'
import { useFirm } from '../state/app'

export default function EntryView() {
  const { id } = useParams()
  const { db, profile, version, bump } = useFirm()
  const nav = useNavigate()
  const v = useMemo(() => getVoucher(db, Number(id)), [db, id, version])
  const entries = useMemo(() => (v ? getEntries(db, v.id) : []), [db, v])
  if (!v) return <><TopBar title="Not found" /><div className="page"><div className="card empty">This entry does not exist.</div></div></>
  if (!['receipt', 'payment', 'journal', 'contra', 'stock_journal', 'stock_audit'].includes(v.type)) return <Navigate to={`/voucher/${v.id}`} replace />
  const stock = isStockType(v.type)
  const against = v.source_id ? getVoucher(db, v.source_id) : undefined
  const firmSub = [profile.address, profile.city, profile.gstin && `GSTIN ${profile.gstin}`].filter(Boolean).join(' · ')
  const label = VOUCHER_LABEL[v.type]
  const counter = v.type === 'receipt' ? entries.filter((e) => e.amount < 0) : v.type === 'payment' ? entries.filter((e) => e.amount > 0) : []
  const moneyAcct = v.type === 'receipt' ? entries.find((e) => e.amount > 0) : v.type === 'payment' ? entries.find((e) => e.amount < 0) : undefined
  const cancelled = v.status === 'cancelled'

  return (
    <>
      <TopBar title={`${label} ${v.number}`} sub={<>{fmtDate(v.date)}{!stock && <> · {money(v.total)}</>}{cancelled && <span className="chip"> Cancelled</span>}</>}
        right={!cancelled && v.type !== 'stock_audit' ? <Link className="btn small" to={stock ? `/stock/${v.id}/edit` : `/entry/${v.id}/edit`}>Edit</Link> : undefined} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <ShareDoc excel={false} fileName={`${label}_${v.number}`} shareText={`${label} ${v.number} from ${profile.name}${stock ? '' : `, ${money(v.total)}`}`}>
          <ReportPage firm={profile.name} sub={firmSub} title={v.type === 'receipt' ? 'Payment Receipt' : v.type === 'payment' ? 'Payment Voucher' : `${label} Voucher`} period={`No. ${v.number} · Date ${fmtDate(v.date)}`}>
            {cancelled && <div style={{ textAlign: 'center', fontWeight: 800, color: '#B91C1C', marginBottom: 8 }}>CANCELLED</div>}
            {(v.type === 'receipt' || v.type === 'payment') && (
              <div style={{ fontSize: 13, lineHeight: 1.9 }}>
                {v.type === 'receipt' ? 'Received with thanks from' : 'Paid to'} <b>{counter.map((c) => c.name).join(', ')}</b> the sum of <b>₹ {fmt(v.total)}</b><br />
                <span className="muted">({amountInWords(v.total)})</span><br />
                by <b>{v.payment_mode ?? 'Cash'}</b>{v.ref_no ? ` (ref ${v.ref_no})` : ''}{moneyAcct ? ` ${v.type === 'receipt' ? 'into' : 'from'} ${moneyAcct.name}` : ''}
                {against && <><br />against bill <b>{against.number}</b> dated {fmtDate(against.date)}</>}
                {counter.length > 1 && (
                  <table style={{ marginTop: 8 }}><tbody>{counter.map((c) => <tr key={c.acct}><td>{c.name}</td><td className="n">{fmt(Math.abs(c.amount))}</td></tr>)}</tbody></table>
                )}
              </div>
            )}
            {(v.type === 'journal' || v.type === 'contra') && (
              <table>
                <thead><tr><th>Particulars</th><th className="n">Debit</th><th className="n">Credit</th></tr></thead>
                <tbody>
                  {entries.map((e) => <tr key={e.acct}><td>{e.amount > 0 ? e.name : `   To ${e.name}`}</td><td className="n">{e.amount > 0 ? fmt(e.amount) : ''}</td><td className="n">{e.amount < 0 ? fmt(-e.amount) : ''}</td></tr>)}
                  <tr className="tot"><td>Total</td><td className="n">{fmt(v.total)}</td><td className="n">{fmt(v.total)}</td></tr>
                </tbody>
              </table>
            )}
            {stock && (
              <table>
                <thead><tr><th>Item</th><th className="n">{v.type === 'stock_audit' ? 'Adjusted' : 'Qty'}</th><th className="n">Rate</th><th className="n">Value</th></tr></thead>
                <tbody>
                  {v.type === 'stock_journal' && <tr className="grp"><td colSpan={4}>Consumed (out)</td></tr>}
                  {v.lines.filter((l) => v.type === 'stock_audit' || l.qty < 0).map((l) => <tr key={l.id}><td>{l.description}</td><td className="n">{v.type === 'stock_audit' ? (l.qty > 0 ? '+' : '') + l.qty : -l.qty} {l.unit}</td><td className="n">{fmt(l.rate)}</td><td className="n">{fmt(Math.abs(l.amount))}</td></tr>)}
                  {v.type === 'stock_journal' && <tr className="grp"><td colSpan={4}>Produced (in)</td></tr>}
                  {v.type === 'stock_journal' && v.lines.filter((l) => l.qty > 0).map((l) => <tr key={l.id}><td>{l.description}</td><td className="n">{l.qty} {l.unit}</td><td className="n">{fmt(l.rate)}</td><td className="n">{fmt(l.amount)}</td></tr>)}
                </tbody>
              </table>
            )}
            {v.notes && <div style={{ marginTop: 12 }}><b>Narration:</b> {v.notes}</div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 48 }}>
              <span>{v.type === 'receipt' ? '' : 'Receiver’s signature'}</span><span>For {profile.name}<br /><br />Authorised Signatory</span>
            </div>
          </ReportPage>
        </ShareDoc>
        {!cancelled && (
          <div className="card no-print">
            <button className="btn danger" onClick={() => {
              if (confirm(`Cancel ${v.number}? It will be removed from accounts and stock.`)) { cancelVoucher(db, v.id); bump(); toast('Cancelled'); nav(-1) }
            }}>Cancel entry</button>
          </div>
        )}
      </div>
    </>
  )
}
