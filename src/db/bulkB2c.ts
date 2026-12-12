import { periodKey } from '../lib/numbering'
import { fyOf, round2 } from '../lib/gst'
import type { FirmDb } from './firmDb'
import { getSeries, missingNumbers, nextSeq, saveVoucher, type DraftLine } from './repo'
import type { FirmProfile, Item } from './types'

/* Month-end bulk B2C invoices: one invoice per entered day/receipt, items split by share, into reserved numbers first. */

export interface BulkRow { date: string; amount: number; mode: string }
export interface MixItem { item: Item; share: number }

/** Lines for one invoice of `amount` (GST included), split over the item mix. */
export function linesFor(amount: number, mix: MixItem[]): DraftLine[] {
  const totalShare = mix.reduce((a, m) => a + m.share, 0) || 1
  let left = round2(amount)
  return mix.map((m, i) => {
    const part = i === mix.length - 1 ? left : round2((amount * m.share) / totalShare)
    left = round2(left - part)
    const it = m.item
    const unitIncl = it.price_incl_tax ? it.sale_price : it.sale_price * (1 + (it.gst_rate + it.cess_rate) / 100)
    const whole = !['KGS', 'GMS', 'LTR', 'MTR', 'QTL', 'TON', 'SQF', 'SQM'].includes(it.unit)
    let qty = unitIncl > 0 ? part / unitIncl : 1
    qty = whole ? Math.max(1, Math.round(qty)) : Math.max(0.001, Math.round(qty * 1000) / 1000)
    return {
      kind: 'item' as const, item_id: it.id, description: it.name, hsn: it.hsn ?? '', unit: it.unit, qty,
      rate: Math.round((part / qty) * 10000) / 10000, discount_pct: 0, price_incl_tax: 1, gst_rate: it.gst_rate, cess_rate: it.cess_rate, mrp: it.mrp,
    }
  }).filter((l) => l.rate > 0)
}

export function createBulk(db: FirmDb, profile: FirmProfile, rows: BulkRow[], mix: MixItem[], seriesId?: string) {
  const s = getSeries(db, 'sale', seriesId)
  const made: { date: string; number: string; total: number }[] = []
  const failed: { date: string; amount: number; msg: string }[] = []
  const used = new Set<string>()
  for (const r of [...rows].filter((x) => x.amount > 0).sort((a, b) => a.date.localeCompare(b.date))) {
    const period = periodKey(s, r.date)
    const gaps = missingNumbers(db, 'sale', fyOf(r.date).label).filter((g) => g.series === s.id && g.period === period && !used.has(`${period}|${g.seq}`)).map((g) => g.seq)
    const candidates = [...gaps, nextSeq(db, 'sale', s.id, r.date)]
    let done = false, last = ''
    for (const seq of candidates) {
      try {
        const id = saveVoucher(db, profile, {
          type: 'sale', series: s.id, seq, number: '', date: r.date, due_date: '', party_id: null,
          party: { name: 'Cash Sale', gstin: '', address: '', state_code: profile.stateCode, phone: '', reg_type: 'unregistered' },
          place_of_supply: profile.stateCode, reverse_charge: false, paid: r.amount + 1, payment_mode: r.mode, ref_no: '', ref_date: '',
          notes: 'Consolidated B2C sale', extra: {}, bill_discount: 0, bill_discount_pct: 0, source_id: null, lines: linesFor(r.amount, mix),
        })
        const v = db.get<{ number: string; total: number }>('SELECT number, total FROM vouchers WHERE id = ?', [id])!
        used.add(`${period}|${seq}`); made.push({ date: r.date, ...v }); done = true; break
      } catch (e) { last = (e as Error).message }
    }
    if (!done) failed.push({ date: r.date, amount: r.amount, msg: last })
  }
  return { made, failed }
}
