import { round2 } from '../lib/gst'
import type { FirmDb } from './firmDb'
import type { FirmProfile, PartySnapshot, Voucher, VoucherLine } from './types'

/* GSTR-1 / GSTR-3B built from the books, in the GST offline tool's JSON shape. */

type V = Voucher & { lines: VoucherLine[]; party: PartySnapshot }

const UQC = new Set(['BAG', 'BAL', 'BDL', 'BKL', 'BOU', 'BOX', 'BTL', 'BUN', 'CAN', 'CBM', 'CCM', 'CMS', 'CTN', 'DOZ', 'DRM', 'GGK', 'GMS', 'GRS', 'GYD', 'KGS', 'KLR', 'KME', 'LTR', 'MLT', 'MTR', 'MTS', 'NOS', 'OTH', 'PAC', 'PCS', 'PRS', 'QTL', 'ROL', 'SET', 'SQF', 'SQM', 'SQY', 'TBS', 'TGM', 'THD', 'TON', 'TUB', 'UGS', 'UNT', 'YDS'])
const UNIT_ALIAS: Record<string, string> = { PKT: 'PAC', TIN: 'CAN' }
export const uqcOf = (unit: string, hsn: string) => (hsn.startsWith('99') ? 'NA' : UQC.has(unit) ? unit : UNIT_ALIAS[unit] ?? 'OTH')

export const B2CL_LIMIT = (date: string) => (date <= '2024-07-31' ? 250000 : 100000)
const gdate = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`
const r = round2

export function loadOutward(db: FirmDb, from: string, to: string, types: string[] = ['sale', 'sale_return']): V[] {
  const vs = db.all<Voucher>(`SELECT * FROM vouchers WHERE type IN (${types.map(() => '?').join(',')}) AND status = 'active' AND date BETWEEN ? AND ? ORDER BY date, id`, [...types, from, to])
  return vs.map((v) => ({
    ...v,
    lines: db.all<VoucherLine>('SELECT * FROM voucher_lines WHERE voucher_id = ? ORDER BY id', [v.id]),
    party: v.party_snapshot ? JSON.parse(v.party_snapshot) : { name: 'Cash', gstin: '', address: '', state_code: '', phone: '', reg_type: 'unregistered' },
  }))
}

interface Tax { txval: number; iamt: number; camt: number; samt: number; csamt: number }
const zero = (): Tax => ({ txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 })
const add = (a: Tax, l: { taxable: number; igst: number; cgst: number; sgst: number; cess: number }, k = 1) => {
  a.txval = r(a.txval + k * l.taxable); a.iamt = r(a.iamt + k * l.igst); a.camt = r(a.camt + k * l.cgst); a.samt = r(a.samt + k * l.sgst); a.csamt = r(a.csamt + k * l.cess)
}
const clean = (t: Tax, inter: boolean) => (inter ? { txval: t.txval, iamt: t.iamt, csamt: t.csamt } : { txval: t.txval, camt: t.camt, samt: t.samt, csamt: t.csamt })

function rateItems(v: V) {
  const by = new Map<number, Tax>()
  for (const l of v.lines) {
    if (!l.gst_rate) continue
    const t = by.get(l.gst_rate) ?? zero()
    add(t, l)
    by.set(l.gst_rate, t)
  }
  const inter = v.tax_mode === 'inter'
  return [...by.entries()].map(([rt, t], i) => ({ num: i + 1, itm_det: { rt, ...clean(t, inter) } }))
}

const isB2B = (v: V) => !!v.party.gstin && v.party.gstin.length === 15
const nilAmt = (v: V) => r(v.lines.filter((l) => !l.gst_rate).reduce((a, l) => a + l.taxable, 0))

export interface HsnRow { num: number; hsn_sc: string; desc: string; uqc: string; qty: number; rt: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }
export interface SectionSum { count: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }

export function gstr1(db: FirmDb, profile: FirmProfile, from: string, to: string) {
  const vs = loadOutward(db, from, to).filter((v) => v.tax_mode !== 'none' || nilAmt(v))
  const gstin = profile.gstin
  const home = gstin.slice(0, 2)
  const sum: Record<string, SectionSum> = {}
  const tally = (k: string, v: V, sign = 1) => {
    const s = sum[k] ?? { count: 0, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 }
    s.count++
    for (const l of v.lines) if (l.gst_rate) { s.txval = r(s.txval + sign * l.taxable); s.iamt = r(s.iamt + sign * l.igst); s.camt = r(s.camt + sign * l.cgst); s.samt = r(s.samt + sign * l.sgst); s.csamt = r(s.csamt + sign * l.cess) }
    sum[k] = s
  }

  const b2b = new Map<string, unknown[]>()
  const b2cl = new Map<string, unknown[]>()
  const b2cs = new Map<string, Tax & { pos: string; rt: number }>()
  const cdnr = new Map<string, unknown[]>()
  const cdnur: unknown[] = []
  const nil: Record<string, number> = { INTRB2B: 0, INTRB2C: 0, INTRAB2B: 0, INTRAB2C: 0 }
  const names: Record<string, string> = {}
  const missingHsn: string[] = []
  const hsn = { b2b: new Map<string, Record<string, number | string>>(), b2c: new Map<string, Record<string, number | string>>() }

  for (const v of vs) {
    const pos = (v.place_of_supply || home).slice(0, 2)
    const inter = v.tax_mode === 'inter'
    const items = rateItems(v)
    const reg = isB2B(v)
    const note = v.type === 'sale_return'
    const n = nilAmt(v)
    if (reg) names[v.party.gstin] = v.party.name
    if (v.lines.some((l) => !l.hsn)) missingHsn.push(v.number)
    if (n) {
      const k = `${inter ? 'INTR' : 'INTRA'}${reg ? 'B2B' : 'B2C'}`
      nil[k] = r(nil[k] + (note ? -n : n))
    }
    // HSN summary (credit notes reduce)
    for (const l of v.lines) {
      const code = l.hsn || ''
      const uqc = uqcOf(l.unit || 'OTH', code)
      const key = `${code}|${uqc}|${l.gst_rate}`
      const m = reg ? hsn.b2b : hsn.b2c
      const e = m.get(key) ?? { hsn_sc: code, desc: (l.description || '').slice(0, 30), uqc, qty: 0, rt: l.gst_rate, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 }
      const k = note ? -1 : 1
      e.qty = uqc === 'NA' ? 0 : r((e.qty as number) + k * l.qty)
      e.txval = r((e.txval as number) + k * l.taxable); e.iamt = r((e.iamt as number) + k * l.igst); e.camt = r((e.camt as number) + k * l.cgst)
      e.samt = r((e.samt as number) + k * l.sgst); e.csamt = r((e.csamt as number) + k * l.cess)
      m.set(key, e)
    }
    if (!items.length) continue
    const rchrg = v.reverse_charge ? 'Y' : 'N'
    if (!note) {
      if (reg) {
        const list = b2b.get(v.party.gstin) ?? []
        list.push({ inum: v.number, idt: gdate(v.date), val: r(v.total), pos, rchrg, inv_typ: 'R', itms: items })
        b2b.set(v.party.gstin, list); tally('B2B', v)
      } else if (inter && v.total > B2CL_LIMIT(v.date)) {
        const list = b2cl.get(pos) ?? []
        list.push({ inum: v.number, idt: gdate(v.date), val: r(v.total), itms: items })
        b2cl.set(pos, list); tally('B2CL', v)
      } else {
        for (const l of v.lines) {
          if (!l.gst_rate) continue
          const k = `${pos}|${l.gst_rate}`
          const e = b2cs.get(k) ?? { pos, rt: l.gst_rate, ...zero() }
          add(e, l); b2cs.set(k, e)
        }
        tally('B2CS', v)
      }
    } else {
      const base = { ntty: 'C', nt_num: v.number, nt_dt: gdate(v.date), val: r(v.total), pos, itms: items }
      if (reg) {
        const list = cdnr.get(v.party.gstin) ?? []
        list.push({ ...base, rchrg, inv_typ: 'R' })
        cdnr.set(v.party.gstin, list); tally('CDNR', v, -1)
      } else if (inter && v.total > B2CL_LIMIT(v.date)) {
        cdnur.push({ typ: 'B2CL', ...base }); tally('CDNUR', v, -1)
      } else {
        for (const l of v.lines) {
          if (!l.gst_rate) continue
          const k = `${pos}|${l.gst_rate}`
          const e = b2cs.get(k) ?? { pos, rt: l.gst_rate, ...zero() }
          add(e, l, -1); b2cs.set(k, e)
        }
        tally('B2CS', v, -1)
      }
    }
  }

  // Table 13: documents issued, per series and period
  const docs = db.all<{ type: string; series: string; period: string; lo: string; hi: string; total: number; cancel: number }>(`
    SELECT type, series, period, MIN(number) AS lo, MAX(number) AS hi, COUNT(*) AS total, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancel
    FROM vouchers WHERE type IN ('sale','sale_return','purchase_return') AND date BETWEEN ? AND ? GROUP BY type, series, period ORDER BY type, series, period`, [from, to])
  const docNum: Record<string, number> = { sale: 1, purchase_return: 4, sale_return: 5 }
  const docGroups = new Map<number, unknown[]>()
  for (const d of docs) {
    const n = docNum[d.type]
    const list = docGroups.get(n) ?? []
    list.push({ num: list.length + 1, from: d.lo, to: d.hi, totnum: d.total, cancel: d.cancel, net_issue: d.total - d.cancel })
    docGroups.set(n, list)
  }

  const hsnSplit = from >= '2025-05-01'
  const hsnRows = (m: Map<string, Record<string, number | string>>) => [...m.values()].map((e, i) => ({ num: i + 1, ...e }) as HsnRow)
  const json: Record<string, unknown> = { gstin, fp: `${to.slice(5, 7)}${to.slice(0, 4)}`, version: 'GST3.1.2', hash: 'hash' }
  if (b2b.size) json.b2b = [...b2b.entries()].map(([ctin, inv]) => ({ ctin, inv }))
  if (b2cl.size) json.b2cl = [...b2cl.entries()].map(([pos, inv]) => ({ pos, inv }))
  if (b2cs.size) json.b2cs = [...b2cs.values()].map((e) => ({ sply_ty: e.pos === home ? 'INTRA' : 'INTER', pos: e.pos, typ: 'OE', rt: e.rt, ...clean(e, e.pos !== home) }))
  if (cdnr.size) json.cdnr = [...cdnr.entries()].map(([ctin, nt]) => ({ ctin, nt }))
  if (cdnur.length) json.cdnur = cdnur
  if (Object.values(nil).some((x) => x)) json.nil = { inv: Object.entries(nil).filter(([, x]) => x).map(([sply_ty, nil_amt]) => ({ sply_ty, expt_amt: 0, nil_amt, ngsup_amt: 0 })) }
  if (hsn.b2b.size || hsn.b2c.size) {
    json.hsn = hsnSplit
      ? { ...(hsn.b2b.size ? { hsn_b2b: hsnRows(hsn.b2b) } : {}), ...(hsn.b2c.size ? { hsn_b2c: hsnRows(hsn.b2c) } : {}) }
      : { data: hsnRows(new Map([...hsn.b2b, ...hsn.b2c])) }
  }
  if (docGroups.size) json.doc_issue = { doc_det: [...docGroups.entries()].map(([doc_num, docs]) => ({ doc_num, docs })) }

  return { json, sum, names, missingHsn, hsnB2b: hsnRows(hsn.b2b), hsnB2c: hsnRows(hsn.b2c), nil, docs, count: vs.length }
}

/** GSTR-3B figures from sales, returns and purchases. */
export function gstr3b(db: FirmDb, from: string, to: string) {
  const out = zero(); const nilOut = zero(); const rcmIn = zero(); const itc = zero(); const itcRcm = zero()
  const interUnreg = new Map<string, { txval: number; iamt: number }>()
  for (const v of loadOutward(db, from, to)) {
    const k = v.type === 'sale_return' ? -1 : 1
    for (const l of v.lines) {
      if (v.tax_mode === 'none' || !l.gst_rate) add(nilOut, { ...l, igst: 0, cgst: 0, sgst: 0, cess: 0 }, k)
      else add(out, l, k)
    }
    if (v.tax_mode === 'inter' && !isB2B(v)) {
      const pos = (v.place_of_supply ?? '').slice(0, 2)
      const e = interUnreg.get(pos) ?? { txval: 0, iamt: 0 }
      for (const l of v.lines) { e.txval = r(e.txval + k * l.taxable); e.iamt = r(e.iamt + k * l.igst) }
      interUnreg.set(pos, e)
    }
  }
  for (const v of loadOutward(db, from, to, ['purchase', 'purchase_return'])) {
    const k = v.type === 'purchase_return' ? -1 : 1
    for (const l of v.lines) {
      if (!l.gst_rate) continue
      if (v.reverse_charge) { add(rcmIn, l, k); add(itcRcm, l, k) } else add(itc, l, k)
    }
  }
  return { out, nilOut, rcmIn, itc, itcRcm, interUnreg: [...interUnreg.entries()].map(([pos, e]) => ({ pos, ...e })) }
}

/** Bill-wise register for Excel. */
export function register(db: FirmDb, from: string, to: string, kind: 'sales' | 'purchase') {
  const types = kind === 'sales' ? ['sale', 'sale_return'] : ['purchase', 'purchase_return']
  return loadOutward(db, from, to, types).map((v) => {
    const k = v.type.endsWith('return') ? -1 : 1
    return {
      date: v.date, type: v.type, number: v.number, ref: v.ref_no ?? '', party: v.party.name, gstin: v.party.gstin ?? '', pos: v.place_of_supply ?? '',
      taxable: k * v.taxable, cgst: k * v.cgst, sgst: k * v.sgst, igst: k * v.igst, cess: k * v.cess, round: k * v.round_off, total: k * v.total,
    }
  })
}

/** Party-wise receivable and payable, with oldest unpaid bill date. */
export function outstanding(db: FirmDb) {
  return db.all<{ id: number; name: string; phone: string | null; balance: number; oldest: string | null }>(`
    SELECT p.id, p.name, p.phone, ROUND(p.opening_balance + COALESCE((SELECT SUM(amount) FROM postings WHERE acct = 'P' || p.id), 0), 2) AS balance,
      (SELECT MIN(v.date) FROM vouchers v WHERE v.party_id = p.id AND v.status = 'active' AND v.type IN ('sale','purchase')) AS oldest
    FROM parties p WHERE p.active = 1`).filter((p) => Math.abs(p.balance) >= 0.01).sort((a, b) => b.balance - a.balance)
}
