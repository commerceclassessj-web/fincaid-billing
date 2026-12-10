import { describe, expect, it } from 'vitest'
import { parsePortalJson, reconcile, type BookDoc } from '../../db/gst2b'

const g1 = '27AAACR5055K1Z7', g2 = '24AAACC1206D1ZM'
const twoB = JSON.stringify({ data: { gstin: '27AAAAA0000A1Z5', rtnprd: '112026', docdata: {
  b2b: [{ ctin: g1, trdnm: 'Ravi Traders', inv: [
    { inum: 'RT/0012', dt: '05-11-2026', val: 11800, pos: '27', rev: 'N', itcavl: 'Y', items: [{ rt: 18, txval: 10000, cgst: 900, sgst: 900, cess: 0 }] },
    { inum: 'RT/0015', dt: '20-11-2026', val: 5900, pos: '27', rev: 'N', itcavl: 'Y', items: [{ rt: 18, txval: 5000, cgst: 450, sgst: 450, cess: 0 }] },
  ] }, { ctin: g2, trdnm: 'Chem Co', inv: [{ inum: '9001', dt: '10-11-2026', val: 1120, pos: '27', rev: 'N', items: [{ rt: 12, txval: 1000, igst: 120 }] }] }],
  cdnr: [{ ctin: g1, nt: [{ ntnum: 'CN-1', dt: '25-11-2026', val: 590, typ: 'C', items: [{ txval: 500, cgst: 45, sgst: 45 }] }] }],
} } })

describe('GSTR-2B reconciliation', () => {
  it('parses 2B and matches by GSTIN + bill number', () => {
    const { period, docs } = parsePortalJson(twoB)
    expect(period).toBe('112026')
    expect(docs).toHaveLength(4)
    expect(docs[0]).toMatchObject({ num: 'RT/0012', date: '2026-11-05', taxable: 10000, tax: 1800 })
    const books: BookDoc[] = [
      { id: 1, gstin: g1, name: 'Ravi', num: 'rt-12', date: '2026-11-05', vdate: '2026-11-06', taxable: 10000, tax: 1800, total: 11800 },
      { id: 2, gstin: g2, name: 'Chem', num: '9001', date: '2026-11-10', vdate: '2026-11-10', taxable: 1000, tax: 180, total: 1180 },
      { id: 3, gstin: g1, name: 'Ravi', num: 'RT/0020', date: '2026-11-28', vdate: '2026-11-28', taxable: 100, tax: 18, total: 118 },
      { id: 4, gstin: g1, name: 'Ravi', num: 'RT/0001', date: '2026-09-01', vdate: '2026-09-01', taxable: 100, tax: 18, total: 118 },
    ]
    const rows = reconcile(docs, books)
    const st = Object.fromEntries(rows.map((r) => [r.portal?.num ?? r.book!.num, r.status]))
    expect(st).toEqual({ 'RT/0012': 'matched', 'RT/0015': 'portal_only', 9001: 'mismatch', 'RT/0020': 'books_only' })
  })
})
