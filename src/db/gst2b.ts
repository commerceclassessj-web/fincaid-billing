import { round2 } from '../lib/gst'
import type { FirmDb } from './firmDb'

/* GSTR-2A / 2B JSON (portal download) reconciled with purchase bills in the books. */

export interface PortalDoc { gstin: string; name: string; num: string; date: string; kind: 'INV' | 'CN' | 'DN'; taxable: number; tax: number; total: number; itc: string; rcm: boolean }
export interface BookDoc { id: number; gstin: string; name: string; num: string; date: string; vdate: string; taxable: number; tax: number; total: number }
export type MatchStatus = 'matched' | 'mismatch' | 'portal_only' | 'books_only'
export interface MatchRow { status: MatchStatus; portal?: PortalDoc; book?: BookDoc; diff: number }

const iso = (d: string) => { const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(d ?? ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : (d ?? '') }
export const normNo = (s: string) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '')
const n = (x: unknown) => Number(x) || 0

type J = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

/** Reads 2B (data.docdata) or 2A (b2b/cdn at top level) JSON. */
export function parsePortalJson(text: string): { period: string; docs: PortalDoc[] } {
  const j = JSON.parse(text) as J
  const root: J = j.data?.docdata ? j.data.docdata : j.docdata ?? j
  const period: string = j.data?.rtnprd ?? j.rtnprd ?? j.fp ?? ''
  const docs: PortalDoc[] = []
  const taxOf = (items: J[]) => items.reduce((a, it) => {
    const d = it.itm_det ?? it
    return { taxable: a.taxable + n(d.txval), tax: a.tax + n(d.igst ?? d.iamt) + n(d.cgst ?? d.camt) + n(d.sgst ?? d.samt) + n(d.cess ?? d.csamt) }
  }, { taxable: 0, tax: 0 })
  for (const s of root.b2b ?? []) {
    for (const inv of s.inv ?? []) {
      const t = taxOf(inv.items ?? inv.itms ?? [])
      docs.push({ gstin: s.ctin, name: s.trdnm ?? '', num: String(inv.inum), date: iso(inv.dt ?? inv.idt), kind: 'INV', taxable: round2(t.taxable), tax: round2(t.tax), total: n(inv.val), itc: inv.itcavl ?? '', rcm: (inv.rev ?? inv.rchrg) === 'Y' })
    }
  }
  for (const s of root.cdnr ?? root.cdn ?? []) {
    for (const nt of s.nt ?? []) {
      const t = taxOf(nt.items ?? nt.itms ?? [])
      const kind = (nt.typ ?? nt.ntty) === 'D' ? 'DN' : 'CN'
      docs.push({ gstin: s.ctin, name: s.trdnm ?? '', num: String(nt.ntnum ?? nt.nt_num), date: iso(nt.dt ?? nt.nt_dt), kind, taxable: round2(t.taxable), tax: round2(t.tax), total: n(nt.val), itc: nt.itcavl ?? '', rcm: (nt.rev ?? nt.rchrg) === 'Y' })
    }
  }
  return { period, docs }
}

export function bookPurchases(db: FirmDb): BookDoc[] {
  return db.all<{ id: number; snap: string | null; ref_no: string | null; ref_date: string | null; date: string; taxable: number; cgst: number; sgst: number; igst: number; cess: number; total: number }>(
    `SELECT id, party_snapshot AS snap, ref_no, ref_date, date, taxable, cgst, sgst, igst, cess, total FROM vouchers WHERE type = 'purchase' AND status = 'active'`,
  ).map((v) => {
    const p = v.snap ? JSON.parse(v.snap) as { gstin?: string; name?: string } : {}
    return { id: v.id, gstin: (p.gstin ?? '').toUpperCase(), name: p.name ?? '', num: v.ref_no ?? '', date: v.ref_date || v.date, vdate: v.date, taxable: v.taxable, tax: round2(v.cgst + v.sgst + v.igst + v.cess), total: v.total }
  }).filter((b) => b.gstin.length === 15)
}

/** Matches portal invoices to books by supplier GSTIN + bill number. Books-only rows are limited to bills dated inside the portal's date range. */
export function reconcile(portal: PortalDoc[], books: BookDoc[], tolerance = 1): MatchRow[] {
  const rows: MatchRow[] = []
  const used = new Set<number>()
  const key = (g: string, no: string) => `${g}|${normNo(no)}`
  const tail = (no: string) => (/(\d+)\D*$/.exec(no)?.[1] ?? '').replace(/^0+/, '')
  const byKey = new Map(books.map((b) => [key(b.gstin, b.num), b]))
  for (const p of portal.filter((d) => d.kind === 'INV')) {
    // exact bill number first, then same GSTIN + same number part (RT/0012 = 12) with the same taxable value
    const b = byKey.get(key(p.gstin, p.num)) ?? books.find((x) => !used.has(x.id) && x.gstin === p.gstin && tail(x.num) && tail(x.num) === tail(p.num) && Math.abs(x.taxable - p.taxable) <= tolerance)
    if (!b || used.has(b.id)) { rows.push({ status: 'portal_only', portal: p, diff: p.tax }); continue }
    used.add(b.id)
    const diff = round2(p.tax - b.tax)
    const off = Math.abs(diff) > tolerance || Math.abs(p.taxable - b.taxable) > tolerance
    rows.push({ status: off ? 'mismatch' : 'matched', portal: p, book: b, diff })
  }
  const dates = portal.map((d) => d.date).filter(Boolean).sort()
  const from = dates[0] ? dates[0].slice(0, 8) + '01' : '', to = dates.length ? dates[dates.length - 1].slice(0, 8) + '31' : ''
  for (const b of books) {
    if (used.has(b.id)) continue
    if (from && (b.date < from || b.date > to)) continue
    rows.push({ status: 'books_only', book: b, diff: -b.tax })
  }
  return rows
}
