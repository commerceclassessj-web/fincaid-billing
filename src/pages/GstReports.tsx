import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PeriodBar } from '../components/PeriodBar'
import { ReportPage, ShareDoc } from '../components/ShareDoc'
import { toast, TopBar } from '../components/ui'
import { bookPurchases, parsePortalJson, reconcile, type MatchStatus, type PortalDoc } from '../db/gst2b'
import { gstr1, gstr3b, outstanding, register, type SectionSum } from '../db/gstReports'
import { STATES, fmt, fmtDate, round2, todayIso } from '../lib/gst'
import { defaultPeriod, type Period } from '../lib/period'
import { saveExcel, saveJson, type XCell } from '../lib/xlsx'
import { useFirm } from '../state/app'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const monthRange = (ym: string): Period => {
  const [y, m] = ym.split('-').map(Number)
  return { from: `${ym}-01`, to: iso(new Date(y, m, 0)) }
}
const quarterRange = (ym: string): Period => {
  const [y, m] = ym.split('-').map(Number)
  const q0 = m - ((m - 1) % 3)
  return { from: `${y}-${String(q0).padStart(2, '0')}-01`, to: iso(new Date(y, q0 + 2, 0)) }
}
const lastMonth = () => { const d = new Date(); d.setDate(0); return iso(d).slice(0, 7) }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const label = (p: Period) => p.from.slice(0, 7) === p.to.slice(0, 7) ? `${MON[+p.from.slice(5, 7) - 1]} ${p.from.slice(0, 4)}` : `${MON[+p.from.slice(5, 7) - 1]}–${MON[+p.to.slice(5, 7) - 1]} ${p.to.slice(0, 4)}`
const pos = (c: string) => `${c}-${STATES[c] ?? ''}`
const gdate = (d: string) => fmtDate(d)

const SECTIONS: [string, string][] = [['B2B', '4A B2B invoices'], ['B2CL', '5 B2C large (inter-state)'], ['B2CS', '7 B2C small'], ['CDNR', '9B Credit notes (registered)'], ['CDNUR', '9B Credit notes (unregistered)']]

export default function GstReports() {
  const { db, profile, version } = useFirm()
  const [freq, setFreq] = useState<'M' | 'Q'>('M')
  const [ym, setYm] = useState(lastMonth())
  const [tab, setTab] = useState<'r1' | 'r3b' | 'hsn' | 'docs'>('r1')
  const p = freq === 'M' ? monthRange(ym) : quarterRange(ym)
  const r1 = useMemo(() => (profile.gstType === 'regular' ? gstr1(db, profile, p.from, p.to) : null), [db, profile, p.from, p.to, version])
  const r3 = useMemo(() => gstr3b(db, p.from, p.to), [db, p.from, p.to, version])
  const head = { firm: profile.name, sub: [profile.address, profile.city, profile.gstin && `GSTIN ${profile.gstin}`].filter(Boolean).join(' · ') }
  const fileTag = `${profile.gstin || 'GST'}_${p.to.slice(5, 7)}${p.to.slice(0, 4)}`

  if (profile.gstType === 'unregistered') {
    return (<><TopBar title="GST reports" /><div className="page"><div className="banner info">This firm is set as not registered under GST, so no GST returns apply. Sales and purchase registers are still available.</div><Link className="btn" to="/reports/registers">Open registers</Link></div></>)
  }

  const picker = (
    <div className="card form no-print" style={{ gap: 8 }}>
      <div className="chips">
        <button type="button" className={`chip ${freq === 'M' ? 'ok' : ''}`} onClick={() => setFreq('M')}>Monthly</button>
        <button type="button" className={`chip ${freq === 'Q' ? 'ok' : ''}`} onClick={() => setFreq('Q')}>Quarterly (QRMP)</button>
      </div>
      <label className="field"><span>{freq === 'M' ? 'Return month' : 'Any month of the quarter'}</span><input type="month" aria-label="Return month" value={ym} max={todayIso().slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} /></label>
    </div>
  )

  if (profile.gstType === 'composition') {
    const turnover = round2(r3.out.txval + r3.nilOut.txval)
    return (
      <>
        <TopBar title="GST reports" sub={`Composition · ${label(p)}`} />
        <div className="page" style={{ paddingBottom: 140 }}>
          {picker}
          <ShareDoc excel={false} fileName={`CMP08_${fileTag}`} shareText={`CMP-08 working of ${profile.name}, ${label(p)}`}>
            <ReportPage firm={head.firm} sub={head.sub} title="CMP-08 working" period={label(p)}>
              <table>
                <tbody>
                  <tr><td>Outward supplies (sales less returns)</td><td className="n">{fmt(turnover)}</td></tr>
                  <tr><td>Tax at 1% (traders and manufacturers)</td><td className="n">{fmt(round2(turnover * 0.01))}</td></tr>
                  <tr><td>Inward supplies under reverse charge</td><td className="n">{fmt(r3.rcmIn.txval)}</td></tr>
                  <tr><td>Tax on reverse charge purchases</td><td className="n">{fmt(round2(r3.rcmIn.iamt + r3.rcmIn.camt + r3.rcmIn.samt + r3.rcmIn.csamt))}</td></tr>
                </tbody>
              </table>
              <div className="muted" style={{ marginTop: 6, fontSize: 10 }}>Restaurants pay 5% and service providers 6%; check your rate before filing.</div>
            </ReportPage>
          </ShareDoc>
        </div>
      </>
    )
  }

  const json = r1!.json
  const sums = r1!.sum
  const totalRow = (s?: SectionSum) => s ? [s.count, s.txval, s.iamt, s.camt, s.samt, s.csamt] : [0, 0, 0, 0, 0, 0]

  async function r1Excel() {
    const j = json as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    const det = (it: any) => [it.itm_det.rt, it.itm_det.txval, it.itm_det.iamt ?? 0, it.itm_det.camt ?? 0, it.itm_det.samt ?? 0, it.itm_det.csamt ?? 0] // eslint-disable-line @typescript-eslint/no-explicit-any
    const tax = ['Rate', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Cess']
    const b2b: XCell[][] = []
    for (const c of j.b2b ?? []) for (const i of c.inv) for (const it of i.itms) b2b.push([c.ctin, r1!.names[c.ctin] ?? '', i.inum, i.idt, i.val, pos(i.pos), i.rchrg, ...det(it)])
    const b2cl: XCell[][] = []
    for (const c of j.b2cl ?? []) for (const i of c.inv) for (const it of i.itms) b2cl.push([i.inum, i.idt, i.val, pos(c.pos), ...det(it)])
    const b2cs: XCell[][] = (j.b2cs ?? []).map((e: any) => ['OE', pos(e.pos), e.rt, e.txval, e.iamt ?? 0, e.camt ?? 0, e.samt ?? 0, e.csamt ?? 0]) // eslint-disable-line @typescript-eslint/no-explicit-any
    const cdnr: XCell[][] = []
    for (const c of j.cdnr ?? []) for (const n of c.nt) for (const it of n.itms) cdnr.push([c.ctin, r1!.names[c.ctin] ?? '', n.nt_num, n.nt_dt, 'C', pos(n.pos), n.val, ...det(it)])
    const cdnur: XCell[][] = []
    for (const n of j.cdnur ?? []) for (const it of n.itms) cdnur.push([n.typ, n.nt_num, n.nt_dt, 'C', pos(n.pos), n.val, ...det(it)])
    const hsnHead = ['HSN', 'Description', 'UQC', 'Total quantity', 'Rate', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Cess']
    const hsnRow = (h: any) => [h.hsn_sc, h.desc, h.uqc, h.qty, h.rt, h.txval, h.iamt, h.camt, h.samt, h.csamt] // eslint-disable-line @typescript-eslint/no-explicit-any
    const docName: Record<string, string> = { sale: 'Invoices for outward supply', sale_return: 'Credit notes', purchase_return: 'Debit notes' }
    await saveExcel([
      { name: 'Summary', head: ['Section', 'Documents', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Cess'], rows: SECTIONS.map(([k, l]) => [l, ...totalRow(sums[k])]), title: `GSTR-1 ${label(p)} · ${profile.name} · ${profile.gstin}` },
      { name: 'b2b', head: ['GSTIN of recipient', 'Receiver name', 'Invoice number', 'Invoice date', 'Invoice value', 'Place of supply', 'Reverse charge', ...tax], rows: b2b },
      { name: 'b2cl', head: ['Invoice number', 'Invoice date', 'Invoice value', 'Place of supply', ...tax], rows: b2cl },
      { name: 'b2cs', head: ['Type', 'Place of supply', 'Rate', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Cess'], rows: b2cs },
      { name: 'cdnr', head: ['GSTIN of recipient', 'Receiver name', 'Note number', 'Note date', 'Note type', 'Place of supply', 'Note value', ...tax], rows: cdnr },
      { name: 'cdnur', head: ['UR type', 'Note number', 'Note date', 'Note type', 'Place of supply', 'Note value', ...tax], rows: cdnur },
      { name: 'hsn(b2b)', head: hsnHead, rows: r1!.hsnB2b.map(hsnRow) },
      { name: 'hsn(b2c)', head: hsnHead, rows: r1!.hsnB2c.map(hsnRow) },
      { name: 'docs', head: ['Nature of document', 'Series', 'From', 'To', 'Total', 'Cancelled'], rows: r1!.docs.map((d) => [docName[d.type] ?? d.type, d.series, d.lo, d.hi, d.total, d.cancel]) },
    ], `GSTR1_${fileTag}.xlsx`, `GSTR-1 ${label(p)}`)
  }

  async function r3Excel() {
    const t = (x: { txval: number; iamt: number; camt: number; samt: number; csamt: number }) => [x.txval, x.iamt, x.camt, x.samt, x.csamt]
    await saveExcel([{
      name: 'GSTR-3B', title: `GSTR-3B working ${label(p)} · ${profile.name} · ${profile.gstin}`,
      head: ['Table', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Cess'],
      rows: [
        ['3.1(a) Outward taxable supplies', ...t(r3.out)],
        ['3.1(c) Nil rated / exempt', r3.nilOut.txval, null, null, null, null],
        ['3.1(d) Inward supplies on reverse charge', ...t(r3.rcmIn)],
        ['4A(3) ITC on reverse charge', null, r3.itcRcm.iamt, r3.itcRcm.camt, r3.itcRcm.samt, r3.itcRcm.csamt],
        ['4A(5) All other ITC', null, r3.itc.iamt, r3.itc.camt, r3.itc.samt, r3.itc.csamt],
        ...r3.interUnreg.map((e) => [`3.2 Inter-state to unregistered, ${pos(e.pos)}`, e.txval, e.iamt, null, null, null] as XCell[]),
      ],
    }], `GSTR3B_${fileTag}.xlsx`, `GSTR-3B ${label(p)}`)
  }

  const net = (k: 'iamt' | 'camt' | 'samt' | 'csamt') => round2(r3.out[k] + r3.rcmIn[k] - r3.itc[k] - r3.itcRcm[k])

  return (
    <>
      <TopBar title="GST reports" sub={`${label(p)} · ${r1!.count} sale bills and notes`} />
      <div className="page" style={{ paddingBottom: 140 }}>
        {picker}
        <div className="chips no-print">
          {([['r1', 'GSTR-1'], ['r3b', 'GSTR-3B'], ['hsn', 'HSN summary'], ['docs', 'Documents issued']] as const).map(([k, l]) => (
            <button key={k} type="button" className={`chip ${tab === k ? 'ok' : ''}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>

        {tab === 'r1' && (<>
          {r1!.missingHsn.length > 0 && <div className="banner warn">HSN/SAC missing on {r1!.missingHsn.length} bill(s): {r1!.missingHsn.slice(0, 5).join(', ')}{r1!.missingHsn.length > 5 ? '…' : ''}. Add HSN in the item before filing.</div>}
          <div className="grid2 no-print">
            <button className="btn primary" onClick={() => saveJson(json, `GSTR1_${fileTag}.json`).then(() => toast('GSTR-1 JSON ready'))}>JSON for GST portal</button>
            <button className="btn" onClick={() => void r1Excel()}>Excel (all tables)</button>
          </div>
          <div className="muted no-print" style={{ fontSize: '0.82em' }}>On gst.gov.in open Returns → GSTR-1 → Prepare offline → Upload, and pick this JSON. Check the summary on the portal before you file.</div>
          <ShareDoc excel={false} fileName={`GSTR1_${fileTag}`} shareText={`GSTR-1 summary of ${profile.name}, ${label(p)}`}>
            <ReportPage firm={head.firm} sub={head.sub} title="GSTR-1 summary" period={label(p)}>
              <table>
                <thead><tr><th>Section</th><th className="n">Docs</th><th className="n">Taxable</th><th className="n">IGST</th><th className="n">CGST</th><th className="n">SGST</th><th className="n">Cess</th></tr></thead>
                <tbody>
                  {SECTIONS.map(([k, l]) => { const s = totalRow(sums[k]); return <tr key={k}><td>{l}</td><td className="n">{s[0]}</td>{s.slice(1).map((x, i) => <td key={i} className="n">{fmt(x)}</td>)}</tr> })}
                  <tr><td>8 Nil rated / exempt</td><td /><td className="n">{fmt(Object.values(r1!.nil).reduce((a, b) => a + b, 0))}</td><td colSpan={4} /></tr>
                </tbody>
              </table>
            </ReportPage>
          </ShareDoc>
        </>)}

        {tab === 'r3b' && (<>
          <button className="btn no-print" onClick={() => void r3Excel()}>Excel</button>
          <ShareDoc excel={false} fileName={`GSTR3B_${fileTag}`} shareText={`GSTR-3B working of ${profile.name}, ${label(p)}`}>
            <ReportPage firm={head.firm} sub={head.sub} title="GSTR-3B working" period={label(p)}>
              <table>
                <thead><tr><th>Table</th><th className="n">Taxable</th><th className="n">IGST</th><th className="n">CGST</th><th className="n">SGST</th><th className="n">Cess</th></tr></thead>
                <tbody>
                  <Row l="3.1(a) Outward taxable supplies" t={r3.out} />
                  <tr><td>3.1(c) Nil rated / exempt</td><td className="n">{fmt(r3.nilOut.txval)}</td><td colSpan={4} /></tr>
                  <Row l="3.1(d) Inward on reverse charge" t={r3.rcmIn} />
                  <Row l="4A(3) ITC, reverse charge" t={{ ...r3.itcRcm, txval: NaN }} />
                  <Row l="4A(5) All other ITC" t={{ ...r3.itc, txval: NaN }} />
                  <tr className="tot"><td>Net tax payable (before set-off rules)</td><td /><td className="n">{fmt(net('iamt'))}</td><td className="n">{fmt(net('camt'))}</td><td className="n">{fmt(net('samt'))}</td><td className="n">{fmt(net('csamt'))}</td></tr>
                </tbody>
              </table>
              {r3.interUnreg.length > 0 && (<>
                <div style={{ fontWeight: 600, margin: '10px 0 4px' }}>3.2 Inter-state supplies to unregistered persons</div>
                <table><thead><tr><th>Place of supply</th><th className="n">Taxable</th><th className="n">IGST</th></tr></thead>
                  <tbody>{r3.interUnreg.map((e) => <tr key={e.pos}><td>{pos(e.pos)}</td><td className="n">{fmt(e.txval)}</td><td className="n">{fmt(e.iamt)}</td></tr>)}</tbody></table>
              </>)}
              <div className="muted" style={{ marginTop: 6, fontSize: 10 }}>ITC shown from purchase bills in the books. Match it with GSTR-2B before you claim it.</div>
            </ReportPage>
          </ShareDoc>
        </>)}

        {tab === 'hsn' && (
          <ShareDoc excel={false} fileName={`HSN_${fileTag}`} shareText={`HSN summary of ${profile.name}, ${label(p)}`}>
            <ReportPage firm={head.firm} sub={head.sub} title="HSN summary (Table 12)" period={label(p)}>
              {([['B2B', r1!.hsnB2b], ['B2C', r1!.hsnB2c]] as const).map(([k, rows]) => rows.length > 0 && (
                <div key={k}>
                  <div style={{ fontWeight: 600, margin: '8px 0 4px' }}>{k} supplies</div>
                  <table><thead><tr><th>HSN</th><th>UQC</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">Taxable</th><th className="n">Tax</th></tr></thead>
                    <tbody>{rows.map((h) => <tr key={String(h.num)}><td>{String(h.hsn_sc) || '—'}</td><td>{String(h.uqc)}</td><td className="n">{String(h.qty)}</td><td className="n">{String(h.rt)}%</td><td className="n">{fmt(Number(h.txval))}</td><td className="n">{fmt(Number(h.iamt) + Number(h.camt) + Number(h.samt) + Number(h.csamt))}</td></tr>)}</tbody></table>
                </div>
              ))}
            </ReportPage>
          </ShareDoc>
        )}

        {tab === 'docs' && (
          <ShareDoc excel={false} fileName={`Docs_${fileTag}`} shareText={`Documents issued, ${label(p)}`}>
            <ReportPage firm={head.firm} sub={head.sub} title="Documents issued (Table 13)" period={label(p)}>
              <table><thead><tr><th>Document</th><th>From</th><th>To</th><th className="n">Total</th><th className="n">Cancelled</th></tr></thead>
                <tbody>{r1!.docs.map((d, i) => <tr key={i}><td>{d.type === 'sale' ? 'Invoices' : d.type === 'sale_return' ? 'Credit notes' : 'Debit notes'}</td><td>{d.lo}</td><td>{d.hi}</td><td className="n">{d.total}</td><td className="n">{d.cancel}</td></tr>)}</tbody></table>
            </ReportPage>
          </ShareDoc>
        )}
      </div>
    </>
  )
}

function Row({ l, t }: { l: string; t: { txval: number; iamt: number; camt: number; samt: number; csamt: number } }) {
  return <tr><td>{l}</td><td className="n">{Number.isNaN(t.txval) ? '' : fmt(t.txval)}</td><td className="n">{fmt(t.iamt)}</td><td className="n">{fmt(t.camt)}</td><td className="n">{fmt(t.samt)}</td><td className="n">{fmt(t.csamt)}</td></tr>
}

const TYPE_L: Record<string, string> = { sale: 'Sale', sale_return: 'Credit note', purchase: 'Purchase', purchase_return: 'Debit note' }

export function RegistersReport() {
  const { db, profile, version } = useFirm()
  const [kind, setKind] = useState<'sales' | 'purchase'>('sales')
  const [p, setP] = useState<Period>(defaultPeriod())
  const rows = useMemo(() => register(db, p.from, p.to, kind), [db, p, kind, version])
  const tot = rows.reduce((a, r) => ({ taxable: a.taxable + r.taxable, tax: a.tax + r.cgst + r.sgst + r.igst + r.cess, total: a.total + r.total }), { taxable: 0, tax: 0, total: 0 })
  const title = kind === 'sales' ? 'Sales register' : 'Purchase register'
  const range = `${fmtDate(p.from)} to ${fmtDate(p.to)}`
  const xls = () => saveExcel([{
    name: title, title: `${title} · ${profile.name} · ${range}`,
    head: ['Date', 'Type', 'Number', 'Supplier bill no', 'Party', 'GSTIN', 'Place of supply', 'Taxable', 'CGST', 'SGST', 'IGST', 'Cess', 'Round off', 'Total'],
    rows: rows.map((r) => [gdate(r.date), TYPE_L[r.type] ?? r.type, r.number, r.ref, r.party, r.gstin, r.pos ? pos(r.pos.slice(0, 2)) : '', r.taxable, r.cgst, r.sgst, r.igst, r.cess, r.round, r.total]),
  }], `${title.replace(' ', '_')}_${p.from}_${p.to}.xlsx`)
  return (
    <>
      <TopBar title={title} sub={`${rows.length} bills · ₹ ${fmt(tot.total)}`} right={<button className="btn small" onClick={() => void xls()}>Excel</button>} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <div className="chips no-print">
          <button type="button" className={`chip ${kind === 'sales' ? 'ok' : ''}`} onClick={() => setKind('sales')}>Sales</button>
          <button type="button" className={`chip ${kind === 'purchase' ? 'ok' : ''}`} onClick={() => setKind('purchase')}>Purchase</button>
        </div>
        <PeriodBar value={p} onChange={setP} />
        <ShareDoc excel={false} fileName={`${title.replace(' ', '_')}_${p.to}`} shareText={`${title} of ${profile.name}, ${range}`}>
          <ReportPage firm={profile.name} sub={profile.gstin ? `GSTIN ${profile.gstin}` : ''} title={title} period={range}>
            <table>
              <thead><tr><th>Date</th><th>No.</th><th>Party</th><th className="n">Taxable</th><th className="n">Tax</th><th className="n">Total</th></tr></thead>
              <tbody>
                {rows.map((r, i) => <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.number}{r.type.endsWith('return') ? ' (R)' : ''}</td><td>{r.party}</td><td className="n">{fmt(r.taxable)}</td><td className="n">{fmt(round2(r.cgst + r.sgst + r.igst + r.cess))}</td><td className="n">{fmt(r.total)}</td></tr>)}
                <tr className="tot"><td colSpan={3}>Total</td><td className="n">{fmt(tot.taxable)}</td><td className="n">{fmt(tot.tax)}</td><td className="n">{fmt(tot.total)}</td></tr>
              </tbody>
            </table>
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}

export function OutstandingReport() {
  const { db, profile, version } = useFirm()
  const rows = useMemo(() => outstanding(db), [db, version])
  const recv = rows.filter((r) => r.balance > 0)
  const pay = rows.filter((r) => r.balance < 0)
  const sum = (a: typeof rows) => round2(a.reduce((s, r) => s + r.balance, 0))
  const asOn = fmtDate(todayIso())
  const xls = () => saveExcel([
    { name: 'Receivable', head: ['Party', 'Phone', 'Amount', 'Oldest bill'], rows: recv.map((r) => [r.name, r.phone ?? '', r.balance, r.oldest ? fmtDate(r.oldest) : '']) },
    { name: 'Payable', head: ['Party', 'Phone', 'Amount', 'Oldest bill'], rows: pay.map((r) => [r.name, r.phone ?? '', -r.balance, r.oldest ? fmtDate(r.oldest) : '']) },
  ], `Outstanding_${todayIso()}.xlsx`)
  const block = (title: string, list: typeof rows, k: number) => (
    <>
      <div style={{ fontWeight: 600, margin: '8px 0 4px' }}>{title}</div>
      <table><thead><tr><th>Party</th><th>Oldest bill</th><th className="n">Amount</th></tr></thead>
        <tbody>
          {list.map((r) => <tr key={r.id}><td><Link to={`/ledger/P${r.id}`}>{r.name}</Link></td><td>{r.oldest ? fmtDate(r.oldest) : ''}</td><td className="n">{fmt(k * r.balance)}</td></tr>)}
          <tr className="tot"><td colSpan={2}>Total</td><td className="n">{fmt(k * sum(list))}</td></tr>
        </tbody></table>
    </>
  )
  return (
    <>
      <TopBar title="Outstanding" sub={`To receive ₹ ${fmt(sum(recv))} · To pay ₹ ${fmt(-sum(pay))}`} right={<button className="btn small" onClick={() => void xls()}>Excel</button>} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <ShareDoc excel={false} fileName={`Outstanding_${todayIso()}`} shareText={`Outstanding of ${profile.name} as on ${asOn}`}>
          <ReportPage firm={profile.name} sub={profile.gstin ? `GSTIN ${profile.gstin}` : ''} title="Outstanding" period={`As on ${asOn}`}>
            {block('Receivable (debtors)', recv, 1)}
            {block('Payable (creditors)', pay, -1)}
          </ReportPage>
        </ShareDoc>
      </div>
    </>
  )
}

const ST_LABEL: Record<MatchStatus, string> = { matched: 'Matched', mismatch: 'Amount differs', portal_only: 'Not in my books', books_only: 'Not in 2B (supplier has not filed)' }

export function Gstr2bReport() {
  const { db, profile, version } = useFirm()
  const [file, setFile] = useState<{ name: string; period: string; docs: PortalDoc[] } | null>(null)
  const [show, setShow] = useState<MatchStatus | 'all'>('all')
  const rows = useMemo(() => (file ? reconcile(file.docs, bookPurchases(db)) : []), [file, db, version])
  const count = (s: MatchStatus) => rows.filter((r) => r.status === s).length
  const sumTax = (s: MatchStatus, side: 'portal' | 'book') => round2(rows.filter((r) => r.status === s).reduce((a, r) => a + (r[side]?.tax ?? 0), 0))
  const pick = async (f: File) => {
    try {
      const j = parsePortalJson(await f.text())
      if (!j.docs.length) { toast('No B2B invoices found in this file'); return }
      setFile({ name: f.name, ...j })
    } catch { toast('This is not a GSTR-2A/2B JSON file') }
  }
  const per = file?.period && file.period.length === 6 ? `${MON[+file.period.slice(0, 2) - 1]} ${file.period.slice(2)}` : ''
  const list = rows.filter((r) => show === 'all' || r.status === show)
  const xls = () => saveExcel([{
    name: 'Reconciliation', title: `GSTR-2B vs purchase books${per ? `, ${per}` : ''} · ${profile.name}`,
    head: ['Status', 'Supplier GSTIN', 'Supplier', 'Bill no (2B)', 'Bill date (2B)', 'Taxable (2B)', 'Tax (2B)', 'ITC available', 'Bill no (books)', 'Bill date (books)', 'Taxable (books)', 'Tax (books)', 'Tax difference'],
    rows: rows.map((r) => [ST_LABEL[r.status], r.portal?.gstin ?? r.book?.gstin ?? '', r.portal?.name || r.book?.name || '', r.portal?.num ?? '', r.portal ? fmtDate(r.portal.date) : '', r.portal?.taxable ?? null, r.portal?.tax ?? null, r.portal?.itc ?? '', r.book?.num ?? '', r.book ? fmtDate(r.book.date) : '', r.book?.taxable ?? null, r.book?.tax ?? null, r.diff]),
  }], `GSTR2B_recon_${file?.period || todayIso()}.xlsx`)
  return (
    <>
      <TopBar title="GSTR-2B match" sub={file ? `${file.docs.length} portal documents${per ? ` · ${per}` : ''}` : 'Match supplier invoices with your purchases'} right={file ? <button className="btn small" onClick={() => void xls()}>Excel</button> : undefined} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <div className="card form">
          <div className="small muted">On gst.gov.in open Returns → GSTR-2B (or 2A) → Download JSON. Pick that file here; nothing is uploaded anywhere.</div>
          <label className="btn primary">{file ? 'Pick another file' : 'Pick GSTR-2B / 2A JSON'}<input type="file" accept=".json,.zip,application/json" hidden aria-label="2B file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = '' }} /></label>
        </div>
        {file && (<>
          <div className="grid2">
            {(['matched', 'mismatch', 'portal_only', 'books_only'] as MatchStatus[]).map((s) => (
              <button key={s} className={`card ${show === s ? 'sel' : ''}`} style={{ textAlign: 'left', border: show === s ? '2px solid var(--accent)' : undefined }} onClick={() => setShow(show === s ? 'all' : s)}>
                <div className="small muted">{ST_LABEL[s]}</div>
                <div style={{ fontSize: '1.4em', fontWeight: 800 }}>{count(s)}</div>
                <div className="small">Tax ₹ {fmt(s === 'books_only' ? sumTax(s, 'book') : sumTax(s, 'portal'))}</div>
              </button>
            ))}
          </div>
          <div className="list">
            {list.map((r, i) => (
              <div key={i} className="list-row">
                <div className="grow">
                  <div className="t">{r.portal?.name || r.book?.name || r.portal?.gstin} · {r.portal?.num ?? r.book?.num}</div>
                  <div className="s">{ST_LABEL[r.status]} · {fmtDate((r.portal ?? r.book)!.date)}{r.portal ? ` · 2B tax ${fmt(r.portal.tax)}` : ''}{r.book ? ` · books tax ${fmt(r.book.tax)}` : ''}{r.portal?.itc === 'N' ? ' · ITC not available' : ''}</div>
                </div>
                {r.book && <Link className="link small" to={`/voucher/${r.book.id}`}>Open</Link>}
                {r.status === 'portal_only' && <Link className="link small" to="/voucher/new/purchase">Add</Link>}
              </div>
            ))}
          </div>
        </>)}
      </div>
    </>
  )
}
