import type { SqlValue } from 'sql.js'
import { fyOf } from '../lib/gst'
import { calcLine, sumLines, taxModeFor } from '../lib/tax'
import { defaultInvoiceSettings, defaultNumbering, defaultProfile } from './defaults'
import type { FirmDb } from './firmDb'
import type {
  FirmProfile, InvoiceSettings, Item, Numbering, Party, PartySnapshot, Voucher, VoucherLine, VoucherType,
} from './types'

/* ---------- firm settings ---------- */

export const getProfile = (db: FirmDb) => ({ ...defaultProfile(), ...db.getSetting<Partial<FirmProfile>>('profile', {}) })
export const saveProfile = (db: FirmDb, p: FirmProfile) => db.setSetting('profile', p)

export const getInvoiceSettings = (db: FirmDb): InvoiceSettings => {
  const d = defaultInvoiceSettings()
  const s = db.getSetting<Partial<InvoiceSettings>>('invoice', {})
  return { ...d, ...s, show: { ...d.show, ...(s.show ?? {}) } }
}
export const saveInvoiceSettings = (db: FirmDb, s: InvoiceSettings) => db.setSetting('invoice', s)

export const getNumbering = (db: FirmDb): Numbering => ({ ...defaultNumbering(), ...db.getSetting<Partial<Numbering>>('numbering', {}) })
export const saveNumbering = (db: FirmDb, n: Numbering) => db.setSetting('numbering', n)

/* ---------- parties ---------- */

export function listParties(db: FirmDb, q = '', kind?: 'customer' | 'supplier'): (Party & { balance: number })[] {
  const where: string[] = ['p.active = 1']
  const params: SqlValue[] = []
  if (q) { where.push('(p.name LIKE ? OR p.gstin LIKE ? OR p.phone LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`) }
  if (kind) { where.push(`p.kind IN (?, 'both')`); params.push(kind) }
  return db.all(`
    SELECT p.*, p.opening_balance + COALESCE((
      SELECT SUM(CASE v.type
        WHEN 'sale' THEN v.total - v.paid
        WHEN 'purchase_return' THEN v.total - v.paid
        WHEN 'purchase' THEN -(v.total - v.paid)
        WHEN 'sale_return' THEN -(v.total - v.paid)
        ELSE 0 END)
      FROM vouchers v WHERE v.party_id = p.id AND v.status = 'active'), 0) AS balance
    FROM parties p WHERE ${where.join(' AND ')} ORDER BY p.name COLLATE NOCASE`, params)
}

export const getParty = (db: FirmDb, id: number) => db.get<Party>('SELECT * FROM parties WHERE id = ?', [id])

export function partyBalance(db: FirmDb, id: number, excludeVoucherId?: number): number {
  const r = db.get<{ b: number }>(`
    SELECT p.opening_balance + COALESCE((SELECT SUM(CASE v.type
        WHEN 'sale' THEN v.total - v.paid WHEN 'purchase_return' THEN v.total - v.paid
        WHEN 'purchase' THEN -(v.total - v.paid) WHEN 'sale_return' THEN -(v.total - v.paid) ELSE 0 END)
      FROM vouchers v WHERE v.party_id = p.id AND v.status = 'active' AND v.id != ?), 0) AS b
    FROM parties p WHERE p.id = ?`, [excludeVoucherId ?? -1, id])
  return r?.b ?? 0
}

const PARTY_COLS = ['name', 'kind', 'reg_type', 'gstin', 'legal_name', 'state_code', 'address', 'city', 'pincode', 'phone', 'email', 'pan', 'opening_balance', 'credit_days'] as const

export function saveParty(db: FirmDb, p: Omit<Party, 'id' | 'active'> & { id?: number }): number {
  const vals = PARTY_COLS.map((c) => (p[c] ?? null) as SqlValue)
  if (p.id) {
    db.run(`UPDATE parties SET ${PARTY_COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...vals, p.id])
    db.audit('update', 'party', p.id)
    return p.id
  }
  const id = db.run(`INSERT INTO parties(${PARTY_COLS.join(', ')}) VALUES(${PARTY_COLS.map(() => '?').join(', ')})`, vals)
  db.audit('create', 'party', id)
  return id
}

export function deleteParty(db: FirmDb, id: number) {
  const used = db.get('SELECT 1 FROM vouchers WHERE party_id = ? LIMIT 1', [id])
  if (used) db.run('UPDATE parties SET active = 0 WHERE id = ?', [id])
  else db.run('DELETE FROM parties WHERE id = ?', [id])
  db.audit('delete', 'party', id)
}

/* ---------- items and stock ---------- */

// Stock moves: sales and purchase returns reduce stock; purchases and sales returns add it.
const STOCK_SQL = `i.opening_stock + COALESCE((SELECT SUM(CASE v.type
    WHEN 'purchase' THEN l.qty WHEN 'sale_return' THEN l.qty
    WHEN 'sale' THEN -l.qty WHEN 'purchase_return' THEN -l.qty
    WHEN 'challan' THEN 0 ELSE 0 END)
  FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
  WHERE l.item_id = i.id AND v.status = 'active'), 0)`

export function listItems(db: FirmDb, q = ''): (Item & { stock: number })[] {
  const params: SqlValue[] = []
  let where = 'i.active = 1'
  if (q) { where += ' AND (i.name LIKE ? OR i.hsn LIKE ?)'; params.push(`%${q}%`, `%${q}%`) }
  return db.all(`SELECT i.*, ${STOCK_SQL} AS stock FROM items i WHERE ${where} ORDER BY i.name COLLATE NOCASE`, params)
}

export const getItem = (db: FirmDb, id: number) => db.get<Item & { stock: number }>(`SELECT i.*, ${STOCK_SQL} AS stock FROM items i WHERE i.id = ?`, [id])

export function itemLedger(db: FirmDb, itemId: number) {
  return db.all<{ date: string; type: VoucherType; number: string; party: string | null; qty: number; rate: number; voucher_id: number }>(`
    SELECT v.date, v.type, v.number, json_extract(v.party_snapshot, '$.name') AS party, l.qty, l.rate, v.id AS voucher_id
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE l.item_id = ? AND v.status = 'active' AND v.type IN ('sale','purchase','sale_return','purchase_return')
    ORDER BY v.date DESC, v.id DESC`, [itemId])
}

const ITEM_COLS = ['name', 'kind', 'hsn', 'unit', 'gst_rate', 'cess_rate', 'sale_price', 'purchase_price', 'mrp', 'price_incl_tax', 'opening_stock', 'low_stock', 'track_stock'] as const

export function saveItem(db: FirmDb, it: Omit<Item, 'id' | 'active'> & { id?: number }): number {
  const vals = ITEM_COLS.map((c) => (it[c] ?? null) as SqlValue)
  if (it.id) {
    db.run(`UPDATE items SET ${ITEM_COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...vals, it.id])
    db.audit('update', 'item', it.id)
    return it.id
  }
  const id = db.run(`INSERT INTO items(${ITEM_COLS.join(', ')}) VALUES(${ITEM_COLS.map(() => '?').join(', ')})`, vals)
  db.audit('create', 'item', id)
  return id
}

export function deleteItem(db: FirmDb, id: number) {
  const used = db.get('SELECT 1 FROM voucher_lines WHERE item_id = ? LIMIT 1', [id])
  if (used) db.run('UPDATE items SET active = 0 WHERE id = ?', [id])
  else db.run('DELETE FROM items WHERE id = ?', [id])
  db.audit('delete', 'item', id)
}

/* ---------- numbering ---------- */

export function formatNumber(rule: { prefix: string; padding: number }, fyLabel: string, seq: number) {
  return rule.prefix.replace('{FY}', fyLabel) + String(seq).padStart(rule.padding, '0')
}

export function nextNumber(db: FirmDb, type: VoucherType, date: string): { number: string; seq: number } {
  const fy = fyOf(date).label
  const r = db.get<{ m: number | null }>('SELECT MAX(seq) AS m FROM vouchers WHERE type = ? AND fy = ?', [type, fy])
  const seq = (r?.m ?? 0) + 1
  return { number: formatNumber(getNumbering(db)[type], fy, seq), seq }
}

/** Reads the numeric tail of a typed invoice number, so skipped numbers can be listed. */
export function seqFromNumber(rule: { prefix: string }, fyLabel: string, number: string): number | null {
  const prefix = rule.prefix.replace('{FY}', fyLabel)
  if (!number.startsWith(prefix)) return null
  const tail = number.slice(prefix.length)
  return /^\d+$/.test(tail) ? Number(tail) : null
}

/** Numbers skipped in the series (reserved for later entry). */
export function missingNumbers(db: FirmDb, type: VoucherType, fy: string): string[] {
  const rule = getNumbering(db)[type]
  const seqs = db.all<{ seq: number }>('SELECT seq FROM vouchers WHERE type = ? AND fy = ? AND seq IS NOT NULL ORDER BY seq', [type, fy]).map((r) => r.seq)
  const have = new Set(seqs)
  const out: string[] = []
  const max = seqs.length ? seqs[seqs.length - 1] : 0
  for (let s = 1; s < max; s++) if (!have.has(s)) out.push(formatNumber(rule, fy, s))
  return out
}

/* ---------- vouchers ---------- */

export interface VoucherDraft {
  id?: number
  type: VoucherType
  number: string
  date: string
  party_id: number | null
  party: PartySnapshot
  place_of_supply: string
  reverse_charge: boolean
  paid: number
  payment_mode: string
  ref_no: string
  ref_date: string
  notes: string
  extra: Record<string, string>
  lines: Omit<VoucherLine, 'taxable' | 'cgst' | 'sgst' | 'igst' | 'cess' | 'amount'>[]
}

export function computeDraft(profile: FirmProfile, d: Pick<VoucherDraft, 'type' | 'place_of_supply' | 'lines'>) {
  const noTax = profile.gstType === 'composition' && d.type !== 'purchase' && d.type !== 'purchase_return'
  const mode = taxModeFor(profile.stateCode, d.place_of_supply || profile.stateCode, noTax)
  const lines = d.lines.map((l) => ({
    ...l,
    ...calcLine({ qty: l.qty, rate: l.rate, discountPct: l.discount_pct, gstRate: l.gst_rate, cessRate: l.cess_rate, priceInclTax: !!l.price_incl_tax }, mode),
  }))
  return { mode, lines, totals: sumLines(lines) }
}

export function saveVoucher(db: FirmDb, profile: FirmProfile, d: VoucherDraft): number {
  const number = d.number.trim()
  if (!number) throw new Error('Invoice number is required')
  if (number.length > 16 && d.type === 'sale') throw new Error('GST allows at most 16 characters in an invoice number')
  if (!d.lines.length) throw new Error('Add at least one item')
  const fy = fyOf(d.date).label
  const dup = db.get<{ id: number }>('SELECT id FROM vouchers WHERE type = ? AND fy = ? AND number = ?', [d.type, fy, number])
  if (dup && dup.id !== d.id) throw new Error(`Number ${number} is already used in FY ${fy}`)

  const { mode, lines, totals } = computeDraft(profile, d)
  const seq = seqFromNumber(getNumbering(db)[d.type], fy, number)
  const head: SqlValue[] = [
    d.type, number, seq, fy, d.date, d.party_id, JSON.stringify(d.party), d.place_of_supply || profile.stateCode,
    d.reverse_charge ? 1 : 0, mode, totals.taxable, totals.cgst, totals.sgst, totals.igst, totals.cess,
    totals.roundOff, totals.total, Math.min(d.paid || 0, totals.total), d.payment_mode || null,
    d.ref_no || null, d.ref_date || null, d.notes || null, JSON.stringify(d.extra ?? {}),
  ]
  return db.transaction(() => {
    let id = d.id
    if (id) {
      db.run(`UPDATE vouchers SET type=?, number=?, seq=?, fy=?, date=?, party_id=?, party_snapshot=?, place_of_supply=?,
        reverse_charge=?, tax_mode=?, taxable=?, cgst=?, sgst=?, igst=?, cess=?, round_off=?, total=?, paid=?, payment_mode=?,
        ref_no=?, ref_date=?, notes=?, extra=?, updated_at=datetime('now') WHERE id=?`, [...head, id])
      db.run('DELETE FROM voucher_lines WHERE voucher_id = ?', [id])
      db.audit('update', 'voucher', id, { number, total: totals.total })
    } else {
      id = db.run(`INSERT INTO vouchers(type, number, seq, fy, date, party_id, party_snapshot, place_of_supply, reverse_charge,
        tax_mode, taxable, cgst, sgst, igst, cess, round_off, total, paid, payment_mode, ref_no, ref_date, notes, extra)
        VALUES(${head.map(() => '?').join(',')})`, head)
      db.audit('create', 'voucher', id, { number, total: totals.total })
    }
    for (const l of lines) {
      db.run(`INSERT INTO voucher_lines(voucher_id, item_id, description, hsn, unit, qty, rate, discount_pct, price_incl_tax,
        gst_rate, cess_rate, taxable, cgst, sgst, igst, cess, amount) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, l.item_id, l.description, l.hsn || null, l.unit || null, l.qty, l.rate, l.discount_pct, l.price_incl_tax ? 1 : 0,
        l.gst_rate, l.cess_rate, l.taxable, l.cgst, l.sgst, l.igst, l.cess, l.amount])
    }
    return id
  })
}

export function cancelVoucher(db: FirmDb, id: number) {
  db.run(`UPDATE vouchers SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`, [id])
  db.audit('cancel', 'voucher', id)
}

export function getVoucher(db: FirmDb, id: number) {
  const v = db.get<Voucher>('SELECT * FROM vouchers WHERE id = ?', [id])
  if (!v) return undefined
  const lines = db.all<VoucherLine>('SELECT * FROM voucher_lines WHERE voucher_id = ? ORDER BY id', [id])
  return { ...v, lines }
}

export function listVouchers(db: FirmDb, types: VoucherType[], q = '', limit = 200) {
  const params: SqlValue[] = [...types]
  let where = `type IN (${types.map(() => '?').join(',')})`
  if (q) { where += ` AND (number LIKE ? OR json_extract(party_snapshot,'$.name') LIKE ?)`; params.push(`%${q}%`, `%${q}%`) }
  return db.all<Voucher & { party_name: string | null }>(`SELECT *, json_extract(party_snapshot,'$.name') AS party_name
    FROM vouchers WHERE ${where} ORDER BY date DESC, id DESC LIMIT ${limit}`, params)
}

/* ---------- glance figures ---------- */

export function glance(db: FirmDb, from: string, to: string) {
  const s = db.get<{ sales: number; n: number; gst: number; cash: number }>(`
    SELECT COALESCE(SUM(total),0) AS sales, COUNT(*) AS n, COALESCE(SUM(cgst+sgst+igst+cess),0) AS gst,
      COALESCE(SUM(CASE WHEN payment_mode = 'Cash' THEN paid ELSE 0 END),0) AS cash
    FROM vouchers WHERE type = 'sale' AND status = 'active' AND date BETWEEN ? AND ?`, [from, to])!
  const purchases = db.get<{ p: number }>(`SELECT COALESCE(SUM(total),0) AS p FROM vouchers WHERE type='purchase' AND status='active' AND date BETWEEN ? AND ?`, [from, to])!.p
  const parties = listParties(db)
  const receivable = parties.filter((p) => p.balance > 0).reduce((a, p) => a + p.balance, 0)
  const payable = -parties.filter((p) => p.balance < 0).reduce((a, p) => a + p.balance, 0)
  const low = listItems(db).filter((i) => i.track_stock && i.kind === 'goods' && i.stock <= i.low_stock).length
  return { ...s, purchases, receivable, payable, lowStock: low }
}
