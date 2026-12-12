import type { CSSProperties, ReactNode } from 'react'
import { BRAND } from '../config/brand'
import { amountInWords, fmt, fmtDate, stateLabel } from '../lib/gst'
import { layoutRows, normLayout, type BlockId } from './layout'
import { chargeLines, docTitle, extraFields, hsnSummary, isUnreg, itemLines, showRc, type DocData } from './doc'

const ink = '#0F172A'
const line = '#334155'

function Watermark({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', overflow: 'hidden' }}>
      <div style={{ transform: 'rotate(-30deg)', fontSize: 80, fontWeight: 800, color: 'rgba(100,116,139,0.14)', letterSpacing: 4, whiteSpace: 'nowrap' }}>{text}</div>
    </div>
  )
}

const partyLines = (d: DocData) => {
  const p = d.party
  return [p.address, p.gstin ? `GSTIN: ${p.gstin}` : (p.reg_type === 'unregistered' ? 'Unregistered' : ''), p.state_code ? `State: ${stateLabel(p.state_code)}` : '', p.phone ? `Ph: ${p.phone}` : '']
    .filter(Boolean)
}

function Totals({ d, big }: { d: DocData; big?: boolean }) {
  const v = d.voucher
  const rows: [string, number][] = []
  const ch = chargeLines(d)
  if (v.bill_discount || ch.length) {
    rows.push(['Items total', itemLines(d).reduce((a, l) => a + (l.gross ?? l.taxable), 0)])
    if (v.bill_discount) rows.push([`Less discount${v.bill_discount_pct ? ` ${v.bill_discount_pct}%` : ''}`, -v.bill_discount])
    for (const c of ch) rows.push([c.description + (c.gst_rate && v.tax_mode !== 'none' ? ` (GST ${c.gst_rate}%)` : ''), c.taxable])
  }
  rows.push([v.tax_mode === 'none' ? 'Sub total' : 'Taxable value', v.taxable])
  if (v.cgst) rows.push(['CGST', v.cgst])
  if (v.sgst) rows.push(['SGST', v.sgst])
  if (v.igst) rows.push(['IGST', v.igst])
  if (v.cess) rows.push(['Cess', v.cess])
  if (v.round_off) rows.push(['Round off', v.round_off])
  return (
    <div style={{ lineHeight: 1.9 }}>
      {rows.map(([k, n]) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{k}</span><span>{fmt(n)}</span></div>)}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: big ? 15 : 13, borderTop: `1px solid ${line}`, marginTop: 4, paddingTop: 4 }}>
        <span>Grand total</span><span>₹ {fmt(v.total)}</span>
      </div>
      {d.settings.show.prevBalance && d.prevBalance !== 0 && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Previous balance</span><span>{fmt(d.prevBalance)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}><span>Total due</span><span>₹ {fmt(d.prevBalance + v.total - v.paid)}</span></div>
        </>
      )}
      {v.paid > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{v.type === 'purchase' ? 'Paid' : 'Received'} ({v.payment_mode})</span><span>{fmt(v.paid)}</span></div>}
      {v.paid > 0 && v.paid < v.total && <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}><span>Balance</span><span>{fmt(v.total - v.paid)}</span></div>}
    </div>
  )
}

function BankBlock({ d, compact }: { d: DocData; compact?: boolean }) {
  const b = d.profile.bank
  const s = d.settings.show
  const hasBank = s.bank && (b.bankName || b.account)
  const qr = s.upi && d.upiQr
  if (!hasBank && !qr) return null
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 8 }}>
      {qr && <img src={d.upiQr!} alt="UPI payment QR" style={{ width: compact ? 70 : 84, height: compact ? 70 : 84 }} />}
      <div style={{ lineHeight: 1.55 }}>
        {hasBank && <><b>Bank details</b><br />{b.bankName}{b.branch ? `, ${b.branch}` : ''}<br />A/c {b.account}{b.ifsc ? ` · IFSC ${b.ifsc}` : ''}<br /></>}
        {b.upi && s.upi && <>UPI: {b.upi}</>}
      </div>
    </div>
  )
}

/** Batch and expiry under an item name, when used. */
function BatchNote({ l, inline }: { l: { batch_no?: string | null; expiry?: string | null }; inline?: boolean }) {
  if (!l.batch_no && !l.expiry) return null
  const exp = l.expiry ? `Exp ${l.expiry.slice(5, 7)}/${l.expiry.slice(2, 4)}` : ''
  const t = [l.batch_no && `Batch ${l.batch_no}`, exp].filter(Boolean).join(' · ')
  return inline ? <> ({t})</> : <div style={{ fontSize: '0.85em', color: '#64748B' }}>{t}</div>
}

/** IRN, acknowledgement, signed QR and e-way bill number, printed when the bill has them. */
function EinvStrip({ d, small }: { d: DocData; small?: boolean }) {
  const e = d.einv
  if (!e || (!e.irn && !e.ewbNo)) return null
  const q = small ? 110 : 96
  return (
    <div style={{ display: 'flex', flexDirection: small ? 'column' : 'row', alignItems: small ? 'center' : 'flex-start', gap: 10, fontSize: small ? 10 : 10, lineHeight: 1.5, marginBottom: 8, wordBreak: 'break-all', textAlign: small ? 'center' : 'left' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        {e.irn && <div><b>IRN:</b> {e.irn}</div>}
        {e.ackNo && <div><b>Ack No:</b> {e.ackNo}{e.ackDt ? <> · <b>Ack Date:</b> {e.ackDt}</> : null}</div>}
        {e.ewbNo && <div><b>E-way Bill No:</b> {e.ewbNo}{e.ewbDt ? ` dt ${e.ewbDt}` : ''}</div>}
      </div>
      {e.qr && <img src={e.qr} alt="e-invoice QR" style={{ width: q, height: q }} />}
    </div>
  )
}

/* ---------------- Classic (A4) and Compact (A5) ---------------- */

export function ClassicDoc({ d, a5 = false }: { d: DocData; a5?: boolean }) {
  const { profile: p, voucher: v, settings: st } = d
  const W = a5 ? 559 : 794
  const fs = a5 ? 9.5 : 11
  const cell: CSSProperties = { border: `1px solid ${line}`, padding: a5 ? '3px 4px' : '5px 6px', verticalAlign: 'top', fontSize: fs }
  const th: CSSProperties = { ...cell, background: '#F1F5F9', fontWeight: 700, textAlign: 'left' }
  const num: CSSProperties = { ...cell, textAlign: 'right' }
  const unreg = isUnreg(d)
  const items = itemLines(d)
  const showHsn = st.show.hsn && !unreg
  const showDisc = st.show.discount && items.some((l) => l.discount_pct)
  const showMrp = st.show.mrp && items.some((l) => l.mrp)
  const intra = v.tax_mode === 'intra'
  const noTax = v.tax_mode === 'none'
  const split = !noTax && !v.bill_discount   // per-line tax columns only when no bill-level discount
  const extras = extraFields(v)
  const pad = '6px 10px'
  const hsnRows = !noTax && !a5 ? hsnSummary(d.lines) : []

  const block = (id: BlockId): ReactNode => {
    switch (id) {
      case 'title': return (
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 10px', fontSize: fs - 1 }}>
          <span>{p.gstin ? <>GSTIN: <b>{p.gstin}</b></> : ''}</span>
          <b style={{ fontSize: fs + 2, letterSpacing: 1 }}>{docTitle(d).toUpperCase()}</b>
          <span>{st.show.copyLabel ? d.copyLabel : ''}</span>
        </div>)
      case 'firm': return (
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: a5 ? 8 : 12 }}>
          {st.show.logo && p.logo ? <img src={p.logo} alt="" style={{ width: a5 ? 48 : 64, height: a5 ? 48 : 64, objectFit: 'contain' }} /> : <div style={{ width: a5 ? 0 : 64 }} />}
          <div style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: a5 ? 16 : 22, fontWeight: 800 }}>{p.name.toUpperCase()}</div>
            <div style={{ marginTop: 2, whiteSpace: 'pre-line' }}>{[p.address, p.city, p.pincode].filter(Boolean).join(', ')}{p.stateCode ? `, ${stateLabel(p.stateCode)}` : ''}</div>
            <div>{[p.phone && `Ph: ${p.phone}`, p.email, p.pan && `PAN ${p.pan}`].filter(Boolean).join(' · ')}</div>
          </div>
          <div style={{ width: a5 ? 0 : 64 }} />
        </div>)
      case 'docinfo': return (
        <div style={{ padding: pad, lineHeight: 1.6 }}>
          {docTitle(d)} No: <b>{v.number}</b><br />Date: <b>{fmtDate(v.date)}</b>
          {v.due_date && <><br />Due date: <b>{fmtDate(v.due_date)}</b></>}
          {showRc(d) && <><br />Reverse charge: {v.reverse_charge ? 'Yes' : 'No'}</>}
          {v.ref_no && <><br />{v.type === 'purchase' ? 'Supplier bill' : 'Against'}: {v.ref_no}{v.ref_date ? ` dt ${fmtDate(v.ref_date)}` : ''}</>}
        </div>)
      case 'supply':
        if (unreg && !extras.length) return null
        return (
          <div style={{ padding: pad, lineHeight: 1.6 }}>
            {!unreg && <>Place of supply: <b>{stateLabel(v.place_of_supply)}</b></>}
            {extras.map(([k, x]) => <div key={k}>{k}: {x}</div>)}
          </div>)
      case 'billto': return (
        <div style={{ padding: pad, lineHeight: 1.5 }}>
          <b style={{ fontSize: fs - 1, color: '#475569' }}>{v.type === 'purchase' ? 'SUPPLIER' : 'BILL TO'}</b><br />
          <b style={{ fontSize: fs + 1 }}>{d.party.name}</b>
          {partyLines(d).map((x, i) => <div key={i} style={{ whiteSpace: 'pre-line' }}>{x}</div>)}
        </div>)
      case 'shipto': return (
        <div style={{ padding: pad, lineHeight: 1.5 }}>
          <b style={{ fontSize: fs - 1, color: '#475569' }}>SHIP TO</b><br />
          {d.party.ship_address ? <><b>{d.party.ship_name || d.party.name}</b><div style={{ whiteSpace: 'pre-line' }}>{d.party.ship_address}</div></> : 'Same as billing address'}
        </div>)
      case 'items': return (
        <table style={{ width: 'calc(100% + 2px)', borderCollapse: 'collapse', margin: '-1px -1px -1px -1px' }}>
          <thead>
            <tr>
              <th style={th}>#</th><th style={{ ...th, width: '32%' }}>Description</th>
              {showHsn && <th style={th}>HSN/SAC</th>}
              {showMrp && <th style={num}>MRP</th>}
              <th style={num}>Qty</th><th style={num}>Rate</th>
              {showDisc && <th style={num}>Disc%</th>}
              {split && <th style={num}>Taxable</th>}
              {!noTax && <th style={num}>GST%</th>}
              {split && (intra ? <><th style={num}>CGST</th><th style={num}>SGST</th></> : <th style={num}>IGST</th>)}
              <th style={num}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((l, i) => (
              <tr key={i}>
                <td style={cell}>{i + 1}</td><td style={cell}>{l.description}<BatchNote l={l} /></td>
                {showHsn && <td style={cell}>{l.hsn}</td>}
                {showMrp && <td style={num}>{l.mrp ? fmt(l.mrp) : ''}</td>}
                <td style={num}>{l.qty} {l.unit}</td><td style={num}>{fmt(l.rate)}</td>
                {showDisc && <td style={num}>{l.discount_pct || ''}</td>}
                {split && <td style={num}>{fmt(l.taxable)}</td>}
                {!noTax && <td style={num}>{l.gst_rate}%</td>}
                {split && (intra ? <><td style={num}>{fmt(l.cgst)}</td><td style={num}>{fmt(l.sgst)}</td></> : <td style={num}>{fmt(l.igst)}</td>)}
                <td style={num}>{fmt(split ? l.amount : (l.gross ?? l.taxable))}</td>
              </tr>
            ))}
            <tr><td style={{ ...cell, height: Math.max(20, (a5 ? 160 : 260) - items.length * 24) }} colSpan={20} /></tr>
          </tbody>
        </table>)
      case 'hsn':
        if (!hsnRows.length) return null
        return (
          <table style={{ width: 'calc(100% + 2px)', borderCollapse: 'collapse', margin: '-1px -1px -1px -1px' }}>
            <thead><tr><th style={th}>HSN/SAC</th><th style={num}>Taxable</th><th style={num}>Rate</th>{intra ? <><th style={num}>CGST</th><th style={num}>SGST</th></> : <th style={num}>IGST</th>}<th style={num}>Total tax</th></tr></thead>
            <tbody>
              {hsnRows.map((h) => (
                <tr key={h.hsn + h.rate}><td style={cell}>{h.hsn}</td><td style={num}>{fmt(h.taxable)}</td><td style={num}>{h.rate}%</td>
                  {intra ? <><td style={num}>{fmt(h.cgst)}</td><td style={num}>{fmt(h.sgst)}</td></> : <td style={num}>{fmt(h.igst)}</td>}
                  <td style={num}>{fmt(h.cgst + h.sgst + h.igst)}</td></tr>
              ))}
            </tbody>
          </table>)
      case 'words': return (
        <div style={{ padding: pad, lineHeight: 1.6 }}>
          <b>Amount in words:</b> {amountInWords(v.total)}
          {noTax && v.type === 'sale' && d.profile.gstType === 'composition' && <div style={{ fontSize: fs - 1, marginTop: 4 }}>Composition taxable person, not eligible to collect tax on supplies.</div>}
          {(v.type === 'sale' || v.type === 'proforma' || v.type === 'quotation') && <BankBlock d={d} compact={a5} />}
        </div>)
      case 'totals': return <div style={{ padding: pad }}><Totals d={d} big /></div>
      case 'terms':
        if (!(st.show.terms && p.terms) && !v.notes) return null
        return (
          <div style={{ padding: pad, fontSize: fs - 1, whiteSpace: 'pre-line', lineHeight: 1.5 }}>
            {st.show.terms && p.terms && <><b style={{ fontSize: fs }}>Terms and conditions</b><br />{p.terms}</>}
            {v.notes && <div style={{ marginTop: 4 }}><b>Note:</b> {v.notes}</div>}
          </div>)
      case 'sign': return (
        <div style={{ padding: pad, textAlign: 'right', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: a5 ? 64 : 90, height: '100%', boxSizing: 'border-box' }}>
          <b>For {p.name.toUpperCase()}</b>
          {st.show.signature && p.signature && <img src={p.signature} alt="" style={{ height: 40, objectFit: 'contain', alignSelf: 'flex-end' }} />}
          <span>Authorised Signatory</span>
        </div>)
    }
  }

  const rows = layoutRows(normLayout(st.layout)).map((r) => r.filter((b) => block(b.id) !== null)).filter((r) => r.length)
  return (
    <div style={{ width: W, minHeight: a5 ? 794 : 1123, padding: a5 ? 20 : 36, background: '#fff', color: ink, fontFamily: 'Inter, system-ui, sans-serif', fontSize: fs, position: 'relative', boxSizing: 'border-box' }}>
      <EinvStrip d={d} />
      <div style={{ border: `1.5px solid ${line}` }}>
        {rows.map((r, i) => {
          const last = i === rows.length - 1
          const wide = r.length === 2 && ['totals', 'sign'].includes(r[1].id) ? '3fr 2fr' : r.length === 2 && ['totals', 'sign'].includes(r[0].id) ? '2fr 3fr' : '1fr 1fr'
          return (
            <div key={r.map((b) => b.id).join()} style={{ display: r.length === 2 ? 'grid' : 'block', gridTemplateColumns: wide, borderBottom: last ? undefined : `1px solid ${line}` }}>
              {r.map((b, k) => <div key={b.id} style={{ borderRight: r.length === 2 && k === 0 ? `1px solid ${line}` : undefined, minWidth: 0 }}>{block(b.id)}</div>)}
            </div>
          )
        })}
      </div>
      <div style={{ textAlign: 'center', fontSize: 9, color: '#64748B', marginTop: 8 }}>This is a computer-generated document · {BRAND.footerLine}</div>
      <Watermark text={d.watermark} />
    </div>
  )
}

/* ---------------- Modern and Minimal (A4) ---------------- */

export function ModernDoc({ d, mono = false }: { d: DocData; mono?: boolean }) {
  const { profile: p, voucher: v, settings: st } = d
  const accent = mono ? '#0F172A' : st.color
  const unreg = isUnreg(d)
  const items = itemLines(d)
  const showHsn = st.show.hsn && !unreg
  const showMrp = st.show.mrp && items.some((l) => l.mrp)
  const intra = v.tax_mode === 'intra'
  const noTax = v.tax_mode === 'none'
  const extras = extraFields(v)
  const td: CSSProperties = { padding: '9px 8px', borderBottom: '1px solid #E2E8F0', fontSize: 12, verticalAlign: 'top' }
  const th: CSSProperties = { padding: '9px 8px', fontSize: 10, letterSpacing: 0.5, textAlign: 'left', color: mono ? '#0F172A' : '#fff', borderBottom: mono ? '2px solid #0F172A' : undefined }
  const label = (t: string): ReactNode => <div style={{ fontSize: 10, fontWeight: 700, color: '#64748B', letterSpacing: 0.6 }}>{t}</div>
  return (
    <div style={{ width: 794, minHeight: 1123, background: '#fff', color: ink, fontFamily: 'Inter, system-ui, sans-serif', position: 'relative', boxSizing: 'border-box', paddingBottom: 140 }}>
      <div style={{ background: mono ? '#fff' : accent, color: mono ? ink : '#fff', padding: '30px 44px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: mono ? '2px solid #0F172A' : undefined }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          {st.show.logo && p.logo && <img src={p.logo} alt="" style={{ width: 56, height: 56, objectFit: 'contain', background: '#fff', borderRadius: 12 }} />}
          <div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{p.name}</div>
            <div style={{ fontSize: 12, opacity: 0.9 }}>{[p.gstin && `GSTIN ${p.gstin}`, p.city, p.phone].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: 1 }}>{docTitle(d).toUpperCase()}</div>
          {st.show.copyLabel && <div style={{ fontSize: 12, opacity: 0.9 }}>{d.copyLabel}</div>}
        </div>
      </div>
      {d.einv && <div style={{ padding: '16px 44px 0' }}><EinvStrip d={d} /></div>}
      <div style={{ padding: '24px 44px 0', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 24, fontSize: 12, lineHeight: 1.6 }}>
        <div>{label(v.type === 'purchase' ? 'SUPPLIER' : 'BILLED TO')}<b style={{ fontSize: 14 }}>{d.party.name}</b>{partyLines(d).map((x, i) => <div key={i} style={{ whiteSpace: 'pre-line' }}>{x}</div>)}</div>
        <div>{label('DOCUMENT')}No. <b>{v.number}</b><br />Date {fmtDate(v.date)}{v.due_date && <><br />Due {fmtDate(v.due_date)}</>}{v.ref_no && <><br />{v.type === 'purchase' ? 'Supplier bill' : 'Ref'} {v.ref_no}{v.ref_date ? ` dt ${fmtDate(v.ref_date)}` : ''}</>}</div>
        <div>{label(unreg ? 'DETAILS' : 'SUPPLY')}{!unreg && <>Place: {stateLabel(v.place_of_supply)}</>}{showRc(d) && <><br />Reverse charge: {v.reverse_charge ? 'Yes' : 'No'}</>}{extras.map(([k, x]) => <div key={k}>{k}: {x}</div>)}</div>
      </div>
      <table style={{ margin: '22px 44px 0', width: 'calc(100% - 88px)', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ background: mono ? '#fff' : accent }}>
            <th style={th}>#</th><th style={th}>ITEM</th>{showHsn && <th style={th}>HSN</th>}{showMrp && <th style={th}>MRP</th>}<th style={th}>QTY</th><th style={th}>RATE</th>
            {!noTax && <th style={th}>GST</th>}<th style={{ ...th, textAlign: 'right' }}>AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          {items.map((l, i) => (
            <tr key={i}>
              <td style={td}>{i + 1}</td><td style={td}><b>{l.description}</b><BatchNote l={l} />{l.discount_pct ? <div style={{ fontSize: 10, color: '#64748B' }}>Discount {l.discount_pct}%</div> : null}</td>
              {showHsn && <td style={td}>{l.hsn}</td>}{showMrp && <td style={td}>{l.mrp ? fmt(l.mrp) : ''}</td>}<td style={td}>{l.qty} {l.unit}</td><td style={td}>{fmt(l.rate)}</td>
              {!noTax && <td style={td}>{l.gst_rate}%</td>}<td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{fmt(v.bill_discount ? (l.gross ?? l.taxable) : l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ margin: '22px 44px 0', display: 'flex', justifyContent: 'space-between', gap: 32, fontSize: 12 }}>
        <div style={{ flex: 1, lineHeight: 1.6 }}>
          {(v.type === 'sale' || v.type === 'proforma' || v.type === 'quotation') && <div style={{ background: '#F8FAFC', borderRadius: 12, padding: 12 }}><BankBlock d={d} /></div>}
          <div style={{ marginTop: 10, color: '#475569' }}>{amountInWords(v.total)}</div>
          {noTax && v.type === 'sale' && d.profile.gstType === 'composition' && <div style={{ fontSize: 11, marginTop: 4 }}>Composition taxable person, not eligible to collect tax on supplies.</div>}
          {!noTax && <div style={{ fontSize: 11, color: '#64748B', marginTop: 4 }}>{intra ? `CGST ${fmt(v.cgst)} + SGST ${fmt(v.sgst)}` : `IGST ${fmt(v.igst)}`}</div>}
        </div>
        <div style={{ width: 260 }}><Totals d={d} big /></div>
      </div>
      <div style={{ position: 'absolute', left: 44, right: 44, bottom: 36, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', fontSize: 11, color: '#475569', lineHeight: 1.5, gap: 24 }}>
        <div style={{ whiteSpace: 'pre-line' }}>{st.show.terms && p.terms && <><b style={{ color: ink }}>Terms</b><br />{p.terms}</>}{v.notes && <div><b>Note:</b> {v.notes}</div>}</div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          {st.show.signature && p.signature ? <img src={p.signature} alt="" style={{ height: 40, objectFit: 'contain' }} /> : <div style={{ height: 40 }} />}
          <div><b style={{ color: ink }}>For {p.name}</b><br />Authorised Signatory</div>
          <div style={{ fontSize: 9, marginTop: 6 }}>{BRAND.footerLine}</div>
        </div>
      </div>
      <Watermark text={d.watermark} />
    </div>
  )
}

/* ---------------- Thermal (80 mm / 58 mm) ---------------- */

export function ThermalDoc({ d, width }: { d: DocData; width: 302 | 219 }) {
  const { profile: p, voucher: v } = d
  const small = width < 300
  const dash = <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
  const row = (k: string, x: string, bold = false) => <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: bold ? 700 : 400 }}><span>{k}</span><span>{x}</span></div>
  return (
    <div style={{ width, padding: small ? '12px 8px' : '16px 12px', background: '#fff', color: '#000', fontFamily: "'Courier New', ui-monospace, monospace", fontSize: small ? 10.5 : 12, lineHeight: 1.4, boxSizing: 'border-box', position: 'relative' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: small ? 13 : 15, fontWeight: 700 }}>{p.name.toUpperCase()}</div>
        {p.address && <div>{[p.address, p.city].filter(Boolean).join(', ')}</div>}
        {p.gstin && <div>GSTIN {p.gstin}</div>}
        {p.phone && <div>Ph {p.phone}</div>}
        <div style={{ fontWeight: 700, marginTop: 4 }}>{docTitle(d).toUpperCase()}</div>
      </div>
      {d.einv && <>{dash}<EinvStrip d={d} small /></>}
      {dash}
      {row(`No: ${v.number}`, fmtDate(v.date))}
      <div>To: {d.party.name}</div>
      {d.party.gstin && <div>GSTIN {d.party.gstin}</div>}
      {dash}
      <div style={{ display: 'flex', fontWeight: 700 }}><span style={{ flex: 1 }}>Item</span><span style={{ width: 40, textAlign: 'right' }}>Qty</span><span style={{ width: small ? 62 : 76, textAlign: 'right' }}>Amt</span></div>
      {itemLines(d).map((l, i) => (
        <div key={i} style={{ marginTop: 3 }}>
          <div>{l.description}<BatchNote l={l} inline /></div>
          <div style={{ display: 'flex' }}><span style={{ flex: 1 }}>{fmt(l.rate)}{v.tax_mode !== 'none' ? ` @${l.gst_rate}%` : ''}</span><span style={{ width: 40, textAlign: 'right' }}>{l.qty}</span><span style={{ width: small ? 62 : 76, textAlign: 'right' }}>{fmt(v.bill_discount ? (l.gross ?? l.taxable) : l.amount)}</span></div>
        </div>
      ))}
      {dash}
      {v.bill_discount > 0 && row('Discount', '-' + fmt(v.bill_discount))}
      {chargeLines(d).map((c, i) => <div key={'c' + i}>{row(c.description, fmt(c.taxable))}</div>)}
      {row(v.tax_mode === 'none' ? 'Sub total' : 'Taxable', fmt(v.taxable))}
      {v.cgst > 0 && row('CGST', fmt(v.cgst))}
      {v.sgst > 0 && row('SGST', fmt(v.sgst))}
      {v.igst > 0 && row('IGST', fmt(v.igst))}
      {v.round_off !== 0 && row('Round off', fmt(v.round_off))}
      <div style={{ fontSize: small ? 13 : 15 }}>{row('TOTAL', fmt(v.total), true)}</div>
      {v.paid > 0 && row(`Paid (${v.payment_mode})`, fmt(v.paid))}
      {dash}
      {v.tax_mode !== 'none' && <div style={{ fontSize: small ? 9.5 : 11 }}>{hsnSummary(d.lines).map((h) => `${h.hsn || '-'} @${h.rate}%: ${fmt(h.taxable)}`).join(' · ')}</div>}
      {v.tax_mode === 'none' && d.profile.gstType === 'composition' && v.type === 'sale' && <div style={{ fontSize: 10 }}>Composition taxable person, not eligible to collect tax on supplies.</div>}
      {d.settings.show.upi && d.upiQr && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}><img src={d.upiQr} alt="UPI payment QR" style={{ width: 96, height: 96 }} /></div>}
      <div style={{ textAlign: 'center', marginTop: 6 }}>Thank you! Visit again</div>
      {d.watermark && <div style={{ textAlign: 'center', fontSize: 10, marginTop: 4 }}>*** {d.watermark} ***</div>}
    </div>
  )
}

export function DocRenderer({ d }: { d: DocData }) {
  switch (d.settings.template) {
    case 'modern': return <ModernDoc d={d} />
    case 'minimal': return <ModernDoc d={d} mono />
    case 'compact': return <ClassicDoc d={d} a5 />
    case 'thermal3': return <ThermalDoc d={d} width={302} />
    case 'thermal2': return <ThermalDoc d={d} width={219} />
    default: return <ClassicDoc d={d} />
  }
}
