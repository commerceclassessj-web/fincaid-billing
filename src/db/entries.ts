import { fyOf, round2 } from '../lib/gst'
import { periodKey, renderNumber } from '../lib/numbering'
import { accountName, writePostings, type Entry } from './accounts'
import type { FirmDb } from './firmDb'
import { getSeries, nextSeq } from './repo'
import type { Voucher, VoucherType } from './types'

export const ENTRY_TYPES: VoucherType[] = ['receipt', 'payment', 'journal', 'contra']
export const STOCK_TYPES: VoucherType[] = ['stock_journal', 'stock_audit']
export const isEntryType = (t: string) => ENTRY_TYPES.includes(t as VoucherType)
export const isStockType = (t: string) => STOCK_TYPES.includes(t as VoucherType)

export interface EntryDraft {
  id?: number
  type: VoucherType
  series: string
  date: string
  entries: Entry[]          // Dr positive, Cr negative
  party_id: number | null   // main party (receipt from / payment to), for listing
  payment_mode: string
  ref_no: string            // cheque no, UTR
  notes: string             // narration
  source_id: number | null  // invoice this receipt/payment settles
}

function number(db: FirmDb, type: VoucherType, seriesId: string, date: string, keepId?: number) {
  const s = getSeries(db, type, seriesId)
  if (keepId) {
    const v = db.get<{ seq: number; series: string; period: string; number: string }>('SELECT seq, series, period, number FROM vouchers WHERE id = ?', [keepId])
    if (v && v.series === s.id && v.period === periodKey(s, date)) return { s, seq: v.seq, number: v.number }
  }
  const seq = nextSeq(db, type, s.id, date)
  return { s, seq, number: renderNumber(s, date, seq) }
}

export function saveEntryVoucher(db: FirmDb, d: EntryDraft): number {
  const entries = d.entries.filter((e) => e.acct && e.amount).map((e) => ({ ...e, amount: round2(e.amount) }))
  if (entries.length < 2) throw new Error('Enter both sides of the entry')
  const dr = round2(entries.filter((e) => e.amount > 0).reduce((a, e) => a + e.amount, 0))
  const cr = round2(-entries.filter((e) => e.amount < 0).reduce((a, e) => a + e.amount, 0))
  if (Math.abs(dr - cr) > 0.005) throw new Error(`Debit ${dr} and credit ${cr} must be equal`)
  if (!dr) throw new Error('Enter an amount')
  const fy = fyOf(d.date).label
  const { s, seq, number: num } = number(db, d.type, d.series, d.date, d.id)
  const party = d.party_id ? { name: accountName(db, `P${d.party_id}`) } : null
  const head = [d.type, num, seq, fy, d.date, d.party_id, party ? JSON.stringify(party) : null, dr, d.payment_mode || null, d.ref_no || null, d.notes || null, s.id, periodKey(s, d.date), d.source_id]
  return db.transaction(() => {
    let id = d.id
    if (id) {
      db.run(`UPDATE vouchers SET type=?, number=?, seq=?, fy=?, date=?, party_id=?, party_snapshot=?, total=?, payment_mode=?, ref_no=?, notes=?, series=?, period=?, source_id=?,
        updated_at = datetime('now') WHERE id = ?`, [...head, id])
      db.audit('update', 'voucher', id, { number: num, total: dr })
    } else {
      id = db.run(`INSERT INTO vouchers(type, number, seq, fy, date, party_id, party_snapshot, total, payment_mode, ref_no, notes, series, period, source_id, tax_mode)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'none')`, head)
      db.audit('create', 'voucher', id, { number: num, total: dr })
    }
    writePostings(db, id, d.date, entries)
    return id
  })
}

export interface StockLine { item_id: number; description: string; unit: string; qty: number; rate: number }

/** Stock transfer (consume some items, produce others) or physical stock adjustment. qty is signed: + adds, - removes. */
export function saveStockVoucher(db: FirmDb, d: { id?: number; type: VoucherType; date: string; notes: string; lines: StockLine[] }): number {
  const lines = d.lines.filter((l) => l.item_id && l.qty)
  if (!lines.length) throw new Error(d.type === 'stock_audit' ? 'No difference found between physical and book stock' : 'Add items to transfer')
  if (d.type === 'stock_journal' && (!lines.some((l) => l.qty < 0) || !lines.some((l) => l.qty > 0))) throw new Error('Add at least one item going out and one coming in')
  const fy = fyOf(d.date).label
  const { s, seq, number: num } = number(db, d.type, 'main', d.date, d.id)
  return db.transaction(() => {
    let id = d.id
    if (id) {
      db.run(`UPDATE vouchers SET date=?, fy=?, notes=?, updated_at = datetime('now') WHERE id = ?`, [d.date, fy, d.notes || null, id])
      db.run('DELETE FROM voucher_lines WHERE voucher_id = ?', [id])
    } else {
      id = db.run(`INSERT INTO vouchers(type, number, seq, fy, date, tax_mode, notes, series, period) VALUES(?,?,?,?,?,'none',?,?,?)`,
        [d.type, num, seq, fy, d.date, d.notes || null, s.id, periodKey(s, d.date)])
    }
    for (const l of lines) {
      db.run('INSERT INTO voucher_lines(voucher_id, item_id, description, unit, qty, rate, amount) VALUES(?,?,?,?,?,?,?)',
        [id, l.item_id, l.description, l.unit, l.qty, l.rate, round2(l.qty * l.rate)])
    }
    db.audit(d.id ? 'update' : 'create', 'voucher', id, { number: num })
    return id
  })
}

export function getEntries(db: FirmDb, voucherId: number) {
  return db.all<{ acct: string; amount: number; note: string | null }>('SELECT acct, amount, note FROM postings WHERE voucher_id = ? ORDER BY line_no', [voucherId])
    .map((e) => ({ ...e, name: accountName(db, e.acct) }))
}

/** Unpaid sale or purchase bills of a party, for "against bill" on receipts and payments. */
export function openBills(db: FirmDb, partyId: number, type: 'sale' | 'purchase') {
  return db.all<Voucher & { due: number }>(`SELECT v.*, ROUND(v.total - v.paid - COALESCE((SELECT SUM(r.total) FROM vouchers r WHERE r.source_id = v.id
    AND r.status = 'active' AND r.type IN ('receipt','payment')), 0), 2) AS due FROM vouchers v
    WHERE v.party_id = ? AND v.type = ? AND v.status = 'active' ORDER BY v.date`, [partyId, type]).filter((v) => v.due > 0.005)
}
