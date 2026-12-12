import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PeriodBar } from '../components/PeriodBar'
import { ReportPage, ShareDoc } from '../components/ShareDoc'
import { TopBar } from '../components/ui'
import { balanceSheet, dayBook, groupOf, profitAndLoss, trialBalance, type BsGroup, type PlLine } from '../db/accounts'
import { batchStock, listItems } from '../db/repo'
import { VOUCHER_LABEL } from '../db/types'
import { fmt, fmtDate, round2 } from '../lib/gst'
import { defaultPeriod, type Period } from '../lib/period'
import { useFirm } from '../state/app'

const ROWS: { to: string; icon: string; label: string; sub: string; full?: boolean }[] = [
  { to: '/reports/gst', icon: 'percent', label: 'GST reports', sub: 'GSTR-1, GSTR-3B, HSN summary, Excel and JSON' },
  { to: '/reports/gst2b', icon: 'check', label: 'GSTR-2B match', sub: 'Supplier invoices on the portal vs your purchases' },
  { to: '/reports/registers', icon: 'bill', label: 'Sales and purchase register', sub: 'Bill-wise list with tax, Excel export' },
  { to: '/reports/stock', icon: 'box', label: 'Stock summary', sub: 'Quantity and value of every item' },
  { to: '/reports/outstanding', icon: 'users', label: 'Outstanding', sub: 'Receivable and payable by party' },
  { to: '/reports/daybook', icon: 'doc', label: 'Day book', sub: 'Every entry in a period', full: true },
  { to: '/reports/tb', icon: 'glance', label: 'Trial balance', sub: 'All ledger balances, Dr and Cr', full: true },
  { to: '/reports/pl', icon: 'wallet', label: 'Profit & loss', sub: 'Trading and P&L account', full: true },
  { to: '/reports/bs', icon: 'key', label: 'Balance sheet', sub: 'Assets and liabilities', full: true },
  { to: '/ledgers', icon: 'receipt', label: 'Ledgers', sub: 'Cash, bank, expenses and every other account', full: true },
]

export default function Reports() {
  const { profile } = useFirm()
  const full = profile.mode === 'full'
  return (
    <>
      <TopBar title="Reports" sub={full ? 'GST, accounts and stock' : 'Switch on full accounting in Firm profile for trial balance, P&L and balance sheet'} />
      <div className="page">
        <div className="list">
          {ROWS.filter((r) => full || !r.full).map((r) => (
            <Link key={r.to} to={r.to} className="list-row">
              <span className="avatar"><Icon name={r.icon} /></span>
              <div className="grow"><div className="t">{r.label}</div><div className="s">{r.sub}</div></div>
            </Link>
          ))}
        </div>
      </div>
    </>
  )
}

const useHead = () => {
  const { profile } = useFirm()
  return { firm: profile.name, sub: [profile.address, profile.city, profile.gstin && `GSTIN ${profile.gstin}`].filter(Boolean).join(' · ') }
}
const range = (p: Period) => `${fmtDate(p.from)} to ${fmtDate(p.to)}`

export function TrialBalanceReport() {
  const { db, version } = useFirm()
  const h = useHead()
  const [p, setP] = useState<Period>(defaultPeriod())
  const tb = useMemo(() => trialBalance(db, p.from, p.to), [db, p, version])
  const groups = new Map<string, typeof tb.rows>()
  for (const r of tb.rows) groups.set(r.group, [...(groups.get(r.group) ?? []), r])
  const gname = (c: string) => (c === 'stock' ? 'Stock' : groupOf(c).name)
  return (
    <>
      <TopBar title="Trial balance" sub={range(p)} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <PeriodBar value={p} onChange={setP} />
        {Math.abs(tb.dr - tb.cr) > 0.01 && <div className="banner bad">Totals differ by {fmt(Math.abs(tb.dr - tb.cr))}</div>}
        <ShareDoc fileName={`Trial_Balance_${p.to}`} shareText={`Trial balance of ${h.firm}, ${range(p)}`}>
          <ReportPage firm={h.firm} sub={h.sub} title="Trial Balance" period={range(p)}>
            <table>
              <thead><tr><th>Particulars</th><th className="n">Debit</th><th className="n">Credit</th></tr></thead>
              <tbody>
                {[...groups.entries()].map(([g, rows]) => (
                  <GroupRows key={g} name={gname(g)} rows={rows} />
                ))}
                <tr className="tot"><td>Grand total</td><td className="n">{fmt(tb.dr)}</td><td className="n">{fmt(tb.cr)}</td></tr>
              </tbody>
            </table>
            <div className="muted" style={{ marginTop: 6, fontSize: 10 }}>Closing stock on {fmtDate(p.to)}: ₹ {fmt(tb.closingStock)} (valued at purchase price)</div>
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}
function GroupRows({ name, rows }: { name: string; rows: { key: string; name: string; dr: number; cr: number }[] }) {
  const dr = round2(rows.reduce((a, r) => a + r.dr, 0))
  const cr = round2(rows.reduce((a, r) => a + r.cr, 0))
  const net = round2(dr - cr)
  return (
    <>
      <tr className="grp"><td>{name}</td><td className="n">{net > 0 ? fmt(net) : ''}</td><td className="n">{net < 0 ? fmt(-net) : ''}</td></tr>
      {rows.map((r) => <tr key={r.key} className="sub"><td>{r.name}</td><td className="n">{r.dr ? fmt(r.dr) : ''}</td><td className="n">{r.cr ? fmt(r.cr) : ''}</td></tr>)}
    </>
  )
}

/** Two-column T-account layout used by P&L and balance sheet. */
function TAccount({ left, right, lTitle, rTitle }: { left: [string, number, PlLine[]?][]; right: [string, number, PlLine[]?][]; lTitle: string; rTitle: string }) {
  const tl = round2(left.reduce((a, x) => a + x[1], 0))
  const tr = round2(right.reduce((a, x) => a + x[1], 0))
  const side = (items: [string, number, PlLine[]?][], total: number, title: string) => (
    <table>
      <thead><tr><th>{title}</th><th className="n">Amount</th></tr></thead>
      <tbody>
        {items.map(([n, v, lines], i) => (
          <Fragment key={i}>
            <tr className={lines?.length ? 'grp' : ''}><td>{n}</td><td className="n">{fmt(v)}</td></tr>
            {lines?.map((l, k) => <tr key={k} className="sub"><td>{l.name}</td><td className="n muted">{fmt(l.amount)}</td></tr>)}
          </Fragment>
        ))}
        <tr className="tot"><td>Total</td><td className="n">{fmt(total)}</td></tr>
      </tbody>
    </table>
  )
  return <div className="two"><div>{side(left, tl, lTitle)}</div><div>{side(right, tr, rTitle)}</div></div>
}

export function ProfitLossReport() {
  const { db, version } = useFirm()
  const h = useHead()
  const [p, setP] = useState<Period>(defaultPeriod())
  const r = useMemo(() => profitAndLoss(db, p.from, p.to), [db, p, version])
  const gp = r.grossProfit
  const left1: [string, number, PlLine[]?][] = [['Opening stock', r.openingStock], ['Purchases', r.sum(r.purchases), r.purchases], ['Direct expenses', r.sum(r.directExp), r.directExp]]
  const right1: [string, number, PlLine[]?][] = [['Sales', r.sum(r.sales), r.sales], ['Direct incomes', r.sum(r.directInc), r.directInc], ['Closing stock', r.closingStock]]
  if (gp >= 0) left1.push(['Gross profit c/o', gp]); else right1.push(['Gross loss c/o', -gp])
  const left2: [string, number, PlLine[]?][] = [['Indirect expenses', r.sum(r.indirectExp), r.indirectExp]]
  const right2: [string, number, PlLine[]?][] = [['Indirect incomes', r.sum(r.indirectInc), r.indirectInc]]
  if (gp >= 0) right2.unshift(['Gross profit b/f', gp]); else left2.unshift(['Gross loss b/f', -gp])
  if (r.netProfit >= 0) left2.push(['Net profit', r.netProfit]); else right2.push(['Net loss', -r.netProfit])
  const clean = (x: [string, number, PlLine[]?][]) => x.filter(([n, v]) => v || ['Purchases', 'Sales'].includes(n))
  return (
    <>
      <TopBar title="Profit & loss" sub={`${r.netProfit >= 0 ? 'Net profit' : 'Net loss'} ₹ ${fmt(Math.abs(r.netProfit))}`} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <PeriodBar value={p} onChange={setP} />
        <ShareDoc fileName={`Profit_Loss_${p.from}_${p.to}`} shareText={`Profit & loss of ${h.firm}, ${range(p)}`}>
          <ReportPage firm={h.firm} sub={h.sub} title="Trading and Profit & Loss Account" period={range(p)}>
            <TAccount left={clean(left1)} right={clean(right1)} lTitle="Dr" rTitle="Cr" />
            <div style={{ height: 10 }} />
            <TAccount left={clean(left2)} right={clean(right2)} lTitle="Dr" rTitle="Cr" />
            <div className="muted" style={{ marginTop: 6, fontSize: 10 }}>Stock valued at each item's purchase price.</div>
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}

export function BalanceSheetReport() {
  const { db, version } = useFirm()
  const h = useHead()
  const [p, setP] = useState<Period>(defaultPeriod())
  const r = useMemo(() => balanceSheet(db, p.from, p.to), [db, p, version])
  const conv = (gs: BsGroup[]): [string, number, PlLine[]?][] => gs.map((g) => [g.name, g.total, g.lines.length > 1 || (g.lines.length === 1 && g.lines[0].name !== g.name) ? g.lines : undefined])
  return (
    <>
      <TopBar title="Balance sheet" sub={`As on ${fmtDate(p.to)}`} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <PeriodBar value={p} onChange={setP} single />
        {Math.abs(r.totalA - r.totalL) > 0.01 && <div className="banner bad">Sides differ by {fmt(Math.abs(r.totalA - r.totalL))}</div>}
        <ShareDoc fileName={`Balance_Sheet_${p.to}`} shareText={`Balance sheet of ${h.firm} as on ${fmtDate(p.to)}`}>
          <ReportPage firm={h.firm} sub={h.sub} title="Balance Sheet" period={`As on ${fmtDate(p.to)}`}>
            <TAccount left={conv(r.liabilities)} right={conv(r.assets)} lTitle="Liabilities" rTitle="Assets" />
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}

export function DayBookReport() {
  const { db, version } = useFirm()
  const h = useHead()
  const [p, setP] = useState<Period>(defaultPeriod())
  const rows = useMemo(() => dayBook(db, p.from, p.to), [db, p, version])
  return (
    <>
      <TopBar title="Day book" sub={range(p)} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <PeriodBar value={p} onChange={setP} />
        <ShareDoc fileName={`Day_Book_${p.from}_${p.to}`} shareText={`Day book of ${h.firm}, ${range(p)}`}>
          <ReportPage firm={h.firm} sub={h.sub} title="Day Book" period={range(p)}>
            <table>
              <thead><tr><th>Date</th><th>Type</th><th>No.</th><th>Party / narration</th><th className="n">Amount</th></tr></thead>
              <tbody>
                {rows.map((r) => <tr key={r.id}><td>{fmtDate(r.date)}</td><td>{VOUCHER_LABEL[r.type]}</td><td>{r.number}</td><td>{r.party ?? ''}{r.status === 'cancelled' ? ' (cancelled)' : ''}</td><td className="n">{r.total ? fmt(r.total) : ''}</td></tr>)}
              </tbody>
            </table>
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}

export function StockSummaryReport() {
  const { db, version, profile } = useFirm()
  const batches = useMemo(() => (profile.features?.batch ? batchStock(db).filter((b) => Math.abs(b.qty) > 0.0005) : []), [db, version, profile.features?.batch])
  const month = new Date().toISOString().slice(0, 7)
  const soon = (() => { const d = new Date(); d.setMonth(d.getMonth() + 3); return d.toISOString().slice(0, 7) })()
  const h = useHead()
  const items = useMemo(() => listItems(db).filter((i) => i.kind === 'goods'), [db, version])
  const total = round2(items.reduce((a, i) => a + Math.max(0, i.stock) * i.purchase_price, 0))
  return (
    <>
      <TopBar title="Stock summary" sub={`Value ₹ ${fmt(total)}`} right={<Link className="btn small" to="/stock/new/stock_audit">Count stock</Link>} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <ShareDoc fileName="Stock_Summary" shareText={`Stock summary of ${h.firm}`}>
          <ReportPage firm={h.firm} sub={h.sub} title="Stock Summary" period={`As on ${fmtDate(new Date().toISOString().slice(0, 10))}`}>
            <table>
              <thead><tr><th>Item</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">Value</th></tr></thead>
              <tbody>
                {items.map((i) => <tr key={i.id}><td>{i.name}{i.stock <= i.low_stock && i.track_stock ? ' ⚠' : ''}</td><td className="n">{i.stock} {i.unit}</td><td className="n">{fmt(i.purchase_price)}</td><td className="n">{fmt(Math.max(0, i.stock) * i.purchase_price)}</td></tr>)}
                <tr className="tot"><td colSpan={3}>Total</td><td className="n">{fmt(total)}</td></tr>
              </tbody>
            </table>
            {batches.length > 0 && (<>
              <div style={{ fontWeight: 600, margin: '12px 0 4px' }}>Batch-wise stock</div>
              <table>
                <thead><tr><th>Item</th><th>Batch</th><th>Expiry</th><th className="n">Qty</th></tr></thead>
                <tbody>{batches.map((b) => <tr key={`${b.item_id}|${b.batch_no}`}><td>{b.name}</td><td>{b.batch_no}</td><td>{b.expiry ? `${b.expiry.slice(5, 7)}/${b.expiry.slice(0, 4)}${b.expiry < month ? ' (expired)' : b.expiry <= soon ? ' (soon)' : ''}` : ''}</td><td className="n">{b.qty} {b.unit}</td></tr>)}</tbody>
              </table>
            </>)}
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}
