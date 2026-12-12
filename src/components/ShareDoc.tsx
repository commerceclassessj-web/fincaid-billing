import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { dataUrlToBlob, download, isNative, nodeToPdf, nodeToPng, printWithPage, safeName, shareFile } from '../lib/exporter'
import { saveExcel, type XCell } from '../lib/xlsx'
import { Icon } from './Icon'
import { toast } from './ui'

/**
 * A printable white document (A4 width) shown scaled on screen, with Share PDF / Share image / Download / Print.
 * Used for ledgers, reports and receipts.
 */
export function ShareDoc({ children, fileName, shareText, width = 794, paper = 'a4', footer = true, excel = true }: {
  children: ReactNode; fileName: string; shareText: string; width?: number; paper?: 'a4' | 'a5' | 'roll'; footer?: boolean; excel?: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const doc = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.45)
  const [h, setH] = useState(0)
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => {
    const fit = () => {
      if (!wrap.current || !doc.current) return
      const s = Math.min(1, (wrap.current.clientWidth - 16) / width)
      setScale(s); setH(doc.current.offsetHeight * s)
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (wrap.current) ro.observe(wrap.current)
    if (doc.current) ro.observe(doc.current)
    return () => ro.disconnect()
  }, [width])
  const base = safeName(fileName)
  const run = async (kind: 'pdf' | 'png' | 'pdf-dl') => {
    if (!doc.current) return
    setBusy(true)
    try {
      if (kind === 'png') {
        const blob = dataUrlToBlob(await nodeToPng(doc.current))
        const r = await shareFile(blob, `${base}.png`, shareText); if (r === 'downloaded') toast('Image downloaded')
      } else {
        const blob = await nodeToPdf(doc.current, paper)
        if (kind === 'pdf') { const r = await shareFile(blob, `${base}.pdf`, shareText); if (r === 'downloaded') toast('PDF downloaded') }
        else { download(blob, `${base}.pdf`); toast('PDF downloaded') }
      }
    } catch (e) { toast(`Could not create file: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  /** Excel straight from the tables on the page, so every report exports the same way. */
  const toExcel = async () => {
    if (!doc.current) return
    const tables = [...doc.current.querySelectorAll('table')]
    if (!tables.length) { toast('Nothing to export'); return }
    const rows: XCell[][] = []
    const title = doc.current.innerText.split('\n').filter(Boolean).slice(0, 4).join(' · ')
    for (const t of tables) {
      if (rows.length) rows.push([])
      for (const tr of t.querySelectorAll('tr')) {
        const cells: XCell[] = []
        for (const c of tr.querySelectorAll('th,td')) {
          const txt = (c as HTMLElement).innerText.trim()
          const n = txt.replace(/,/g, '')
          cells.push(/^-?\d+(\.\d+)?$/.test(n) && c.classList.contains('n') ? Number(n) : txt)
          for (let k = 1; k < ((c as HTMLTableCellElement).colSpan || 1); k++) cells.push('')
        }
        rows.push(cells)
      }
    }
    await saveExcel([{ name: fileName.slice(0, 31), title, head: [], rows }], `${base}.xlsx`, shareText)
  }
  return (
    <>
      <div className="doc-wrap" ref={wrap}>
        <div style={{ height: h || undefined, overflow: 'hidden' }}>
          <div className="doc-scale" style={{ transform: `scale(${scale})`, width }}>
            <div ref={doc} style={{ width }}>{children}</div>
          </div>
        </div>
      </div>
      <div className="grid2 no-print">
        <button className="btn" disabled={busy} onClick={() => run('pdf-dl')}><Icon name="file" size={18} /> Download PDF</button>
        <button className="btn" disabled={busy} onClick={() => (isNative() ? run('pdf') : printWithPage(paper, width))}><Icon name="print" size={18} /> Print</button>
        {excel && <button className="btn" disabled={busy} onClick={() => void toExcel()}><Icon name="doc" size={18} /> Excel</button>}
      </div>
      {footer && (
        <div className="footer-bar no-print">
          <button className="btn grow" disabled={busy} onClick={() => run('png')}><Icon name="image" size={18} /> Share image</button>
          <button className="btn primary grow" disabled={busy} onClick={() => run('pdf')}><Icon name="share" size={18} /> Share PDF</button>
        </div>
      )}
    </>
  )
}

/** Plain A4 report page: firm header, title, period, then the body. */
export function ReportPage({ firm, sub, title, period, children }: { firm: string; sub?: string; title: string; period: string; children: ReactNode }) {
  return (
    <div className="rpt">
      <div className="rpt-head">
        <div className="rpt-firm">{firm}</div>
        {sub && <div className="rpt-sub">{sub}</div>}
        <div className="rpt-title">{title}</div>
        <div className="rpt-period">{period}</div>
      </div>
      {children}
    </div>
  )
}
