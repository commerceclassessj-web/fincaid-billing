import QRCode from 'qrcode'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { EinvPanel } from '../components/EinvPanel'
import { Icon } from '../components/Icon'
import { TopBar, toast } from '../components/ui'
import { cancelVoucher, getInvoiceSettings, getVoucher, partyBalance, settledAmount } from '../db/repo'
import { VOUCHER_LABEL, type PartySnapshot, type TemplateId } from '../db/types'
import { dataUrlToBlob, download, isNative, nodeToPdf, nodeToPng, printWithPage, safeName, shareFile } from '../lib/exporter'
import { parseEinv } from '../lib/einvoice'
import { money } from '../lib/gst'
import { useFirm } from '../state/app'
import { DocRenderer } from '../templates/Templates'
import { docTitle, upiLink, type DocData } from '../templates/doc'
import { TEMPLATE_LIST, templateInfo } from '../templates/list'
import { statusChip } from './Sales'

const COPY_LABELS = ['Original for Recipient', 'Duplicate for Transporter', 'Triplicate for Supplier']

export default function VoucherView() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const justSaved = sp.get('share') === '1'
  const { db, profile, version, bump, licence } = useFirm()
  const nav = useNavigate()
  const v = useMemo(() => getVoucher(db, Number(id)), [db, id, version])
  const base = useMemo(() => getInvoiceSettings(db), [db, version])
  const [template, setTemplate] = useState<TemplateId>(base.template)
  const [copyLabel, setCopyLabel] = useState(COPY_LABELS[0])
  const [qr, setQr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const docRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [docH, setDocH] = useState(0)
  const info = templateInfo(template)

  const due = v ? v.total - v.paid : 0
  useEffect(() => {
    if (v && profile.bank.upi && ['sale', 'proforma', 'quotation'].includes(v.type) && due > 0) {
      QRCode.toDataURL(upiLink(profile.bank.upi, profile.name, due, v.number), { margin: 1, width: 240 }).then(setQr).catch(() => setQr(null))
    } else setQr(null)
  }, [v, profile, due])

  const einv = useMemo(() => (v ? parseEinv(v) : {}), [v])
  const [irnQr, setIrnQr] = useState<string | null>(null)
  useEffect(() => {
    if (einv.signedQr) QRCode.toDataURL(einv.signedQr, { margin: 1, width: 300, errorCorrectionLevel: 'L' }).then(setIrnQr).catch(() => setIrnQr(null))
    else setIrnQr(null)
  }, [einv.signedQr])

  useLayoutEffect(() => {
    const fit = () => {
      if (!wrapRef.current || !docRef.current) return
      const avail = wrapRef.current.clientWidth - 24
      const s = Math.min(1, avail / info.widthPx)
      setScale(s)
      setDocH(docRef.current.offsetHeight * s)
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (wrapRef.current) ro.observe(wrapRef.current)
    if (docRef.current) ro.observe(docRef.current)
    return () => ro.disconnect()
  }, [info.widthPx, template, qr, irnQr])

  if (v && ['receipt', 'payment', 'journal', 'contra', 'stock_journal', 'stock_audit'].includes(v.type)) return <Navigate to={`/entry/${v.id}`} replace />
  if (!v) return <><TopBar title="Not found" /><div className="page"><div className="card empty">This document does not exist.</div></div></>

  const party: PartySnapshot = v.party_snapshot ? JSON.parse(v.party_snapshot) : { name: 'Cash Sale', gstin: '', address: '', state_code: '', phone: '', reg_type: 'unregistered' }
  const data: DocData = {
    profile, settings: { ...base, template }, voucher: v, lines: v.lines, party,
    prevBalance: v.party_id ? partyBalance(db, v.party_id, v.id) : 0,
    watermark: v.status === 'cancelled' ? 'CANCELLED' : licence.status === 'licensed' ? null : licence.watermark,
    copyLabel, upiQr: qr,
    einv: einv.irn || einv.ewbNo ? { irn: einv.irn, ackNo: einv.ackNo, ackDt: einv.ackDt, ewbNo: einv.ewbNo, ewbDt: einv.ewbDt, qr: irnQr } : null,
  }
  const fileBase = safeName(`${VOUCHER_LABEL[v.type]}_${v.number}`)
  const shareText = `${VOUCHER_LABEL[v.type]} ${v.number} from ${profile.name}, amount ${money(v.total)}`

  const run = async (kind: 'pdf' | 'png' | 'pdf-dl' | 'png-dl') => {
    if (!docRef.current) return
    setBusy(true)
    try {
      if (kind.startsWith('pdf')) {
        const blob = await nodeToPdf(docRef.current, info.pdf)
        if (kind === 'pdf') { const r = await shareFile(blob, `${fileBase}.pdf`, shareText); if (r === 'downloaded') toast('PDF downloaded') }
        else { download(blob, `${fileBase}.pdf`); toast('PDF downloaded') }
      } else {
        const blob = dataUrlToBlob(await nodeToPng(docRef.current))
        if (kind === 'png') { const r = await shareFile(blob, `${fileBase}.png`, shareText); if (r === 'downloaded') toast('Image downloaded') }
        else { download(blob, `${fileBase}.png`); toast('Image downloaded') }
      }
    } catch (e) {
      toast(`Could not create file: ${(e as Error).message}`)
    } finally { setBusy(false) }
  }

  const whatsapp = () => {
    const phone = (party.phone || '').replace(/\D/g, '')
    const to = phone.length === 10 ? `91${phone}` : phone
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(shareText + (due > 0 ? `. Balance due ${money(due)}.` : ''))}`, '_blank', 'noopener')
  }

  return (
    <>
      <TopBar title={`${docTitle(data)} ${v.number}`} sub={<>{party.name} · {money(v.total)} {statusChip({ ...v, settled: settledAmount(db, v.id) })}</>}
        right={v.status === 'active' ? <Link className="btn small" to={`/voucher/${v.id}/edit`}><Icon name="edit" size={16} /> Edit</Link> : undefined} />
      <div className="page" style={{ paddingBottom: 140 }}>
        {justSaved && <div className="banner info no-print">Saved. Tap Share PDF or Share image below to send it.</div>}
        {(v.type === 'quotation' || v.type === 'proforma' || v.type === 'challan') && v.status === 'active' && (() => {
          const done = db.get<{ id: number; number: string }>("SELECT id, number FROM vouchers WHERE source_id = ? AND type = 'sale' AND status = 'active' LIMIT 1", [v.id])
          return done
            ? <div className="banner info no-print">Converted to invoice <Link className="link" to={`/voucher/${done.id}`}>{done.number}</Link></div>
            : <Link className="btn primary no-print" to={`/voucher/new/sale?from=${v.id}`}><Icon name="file" size={18} /> Convert to tax invoice</Link>
        })()}
        <div className="row no-print" style={{ flexWrap: 'wrap' }}>
          <select className="input" style={{ width: 'auto', minHeight: 40 }} value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)} aria-label="Template">
            {TEMPLATE_LIST.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select className="input" style={{ width: 'auto', minHeight: 40 }} value={copyLabel} onChange={(e) => setCopyLabel(e.target.value)} aria-label="Copy label">
            {COPY_LABELS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="doc-wrap" ref={wrapRef}>
          <div style={{ height: docH || undefined, overflow: 'hidden' }}>
            <div className="doc-scale" style={{ transform: `scale(${scale})`, width: info.widthPx }}>
              <div ref={docRef} style={{ width: 'fit-content' }}><DocRenderer d={data} /></div>
            </div>
          </div>
        </div>
        <div className="grid2 no-print">
          <button className="btn" disabled={busy} onClick={() => run('pdf-dl')}><Icon name="file" size={18} /> Download PDF</button>
          <button className="btn" disabled={busy} onClick={() => run('png-dl')}><Icon name="image" size={18} /> Download image</button>
          <button className="btn" onClick={whatsapp}>WhatsApp message</button>
          <button className="btn" onClick={() => (isNative() ? run('pdf') : printWithPage(info.pdf, info.widthPx))}><Icon name="print" size={18} /> Print</button>
        </div>
        <EinvPanel db={db} profile={profile} v={v} lines={v.lines} party={party} onSaved={bump} />
        <div className="card no-print">
          <h2>More actions</h2>
          <div className="grid2">
            {v.type === 'sale' && <Link className="btn" to={`/voucher/new/sale_return?from=${v.id}`}>Sales return</Link>}
            {v.type === 'purchase' && <Link className="btn" to={`/voucher/new/purchase_return?from=${v.id}`}>Purchase return</Link>}
            <Link className="btn" to={`/voucher/new/${v.type}?from=${v.id}`}>Duplicate</Link>
            {v.status === 'active' && <button className="btn danger" onClick={() => {
              if (confirm(`Cancel ${v.number}? The number stays used and the document is marked Cancelled.`)) { cancelVoucher(db, v.id); bump(); toast('Cancelled') }
            }}>Cancel document</button>}
          </div>
        </div>
      </div>
      <div className="footer-bar no-print">
        <button className="btn grow" onClick={() => nav('/sales')}>Done</button>
        <button className="btn grow" disabled={busy} onClick={() => run('png')}><Icon name="image" size={18} /> Share image</button>
        <button className="btn primary grow" disabled={busy} onClick={() => run('pdf')}><Icon name="share" size={18} /> Share PDF</button>
      </div>
    </>
  )
}
