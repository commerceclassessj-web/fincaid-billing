import type { SqlValue } from 'sql.js'
import { fyOf, round2 } from '../lib/gst'
import { defaultSeries, periodKey, renderNumber, type Series } from '../lib/numbering'
import { calcLine, shareDiscount, sumLines, taxModeFor, taxOn } from '../lib/tax'
import { balanceOf, postTrade, STOCK_MOVE_SQL } from './accounts'
import { defaultInvoiceSettings, defaultProfile } from './defaults'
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


/* ---------- parties ---------- */

export function listParties(db: FirmDb, q = '', kind?: 'customer' | 'supplier'): (Party & { balance: number })[] {
  const where: string[] = ['p.active = 1']
  const params: SqlValue[] = []
  if (q) { where.push('(p.name LIKE ? OR p.gstin LIKE ? OR p.phone LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`) }
  if (kind) { where.push(`p.kind IN (?, 'both')`); params.push(kind) }
  return db.all(`
    SELECT p.*, ROUND(p.opening_balance + COALESCE((SELECT SUM(amount) FROM postings WHERE acct = 'P' || p.id), 0), 2) AS balance
    FROM parties p WHERE ${where.join(' AND ')} ORDER BY p.name COLLATE NOCASE`, params)
}

export const getParty = (db: FirmDb, id: number) => db.get<Party>('SELECT * FROM parties WHERE id = ?', [id])

export function partyBalance(db: FirmDb, id: number, excludeVoucherId?: number): number {
  return balanceOf(db, `P${id}`, undefined, excludeVoucherId)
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
// Stock moves: purchases, sales returns and stock vouchers (signed qty) add; sales and purchase returns reduce.
const STOCK_SQL = `i.opening_stock + COALESCE((SELECT SUM(${STOCK_MOVE_SQL})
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
    WHERE l.item_id = ? AND v.status = 'active' AND v.type IN ('sale','purchase','sale_return','purchase_return','stock_journal','stock_audit')
    ORDER BY v.date DESC, v.id DESC`, [itemId])
}

const ITEM_COLS = ['name', 'kind', 'hsn', 'unit', 'gst_rate', 'cess_rate', 'sale_price', 'purchase_price', 'mrp', 'price_incl_tax', 'opening_stock', 'low_stock', 'track_stock', 'barcode', 'alt_unit', 'alt_factor'] as const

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

/* ---------- numbering (series) ---------- */

export type SeriesMap = Record<VoucherType, Series[]>
const ALL_TYPES: VoucherType[] = ['sale', 'purchase', 'sale_return', 'purchase_return', 'quotation', 'proforma', 'challan', 'receipt', 'payment', 'journal', 'contra', 'stock_journal', 'stock_audit']

export function getSeriesMap(db: FirmDb): SeriesMap {
  const saved = db.getSetting<Partial<SeriesMap> | null>('series', null)
  const legacy = db.getSetting<Partial<Numbering> | null>('numbering', null)
  const out = {} as SeriesMap
  for (const t of ALL_TYPES) {
    if (saved?.[t]?.length) out[t] = saved[t]!
    else if (legacy?.[t]) out[t] = [{ id: 'main', name: 'Main', format: legacy[t]!.prefix.replace('{FY}', '{FY2}') + '{SEQ}', padding: legacy[t]!.padding, reset: 'fy' }]
    else out[t] = [defaultSeries(t)]
  }
  return out
}
export const saveSeriesMap = (db: FirmDb, m: SeriesMap) => db.setSetting('series', m)
export const getSeries = (db: FirmDb, type: VoucherType, id?: string) => {
  const list = getSeriesMap(db)[type]
  return list.find((s) => s.id === id) ?? list[0]
}

export function nextSeq(db: FirmDb, type: VoucherType, seriesId: string, date: string): number {
  const s = getSeries(db, type, seriesId)
  const r = db.get<{ m: number | null }>('SELECT MAX(seq) AS m FROM vouchers WHERE type = ? AND series = ? AND period = ?', [type, s.id, periodKey(s, date)])
  return (r?.m ?? 0) + 1
}

/** Kept for older callers: next full number in the default series. */
export function nextNumber(db: FirmDb, type: VoucherType, date: string) {
  const s = getSeries(db, type)
  const seq = nextSeq(db, type, s.id, date)
  return { number: renderNumber(s, date, seq), seq }
}

/** Numbers skipped in this financial year, per series (reserved for later entry). */
export function missingNumbers(db: FirmDb, type: VoucherType, fy: string): { series: string; number: string; seq: number; period: string }[] {
  const out: { series: string; number: string; seq: number; period: string }[] = []
  for (const s of getSeriesMap(db)[type]) {
    const rows = db.all<{ seq: number; period: string; date: string }>(
      'SELECT seq, period, date FROM vouchers WHERE type = ? AND series = ? AND fy = ? AND seq IS NOT NULL ORDER BY period, seq', [type, s.id, fy])
    const byPeriod = new Map<string, { seqs: Set<number>; max: number; date: string }>()
    for (const r of rows) {
      const e = byPeriod.get(r.period) ?? { seqs: new Set<number>(), max: 0, date: r.date }
      e.seqs.add(r.seq); e.max = Math.max(e.max, r.seq)
      byPeriod.set(r.period, e)
    }
    for (const [period, e] of byPeriod) {
      for (let q = 1; q < e.max; q++) if (!e.seqs.has(q)) out.push({ series: s.id, number: renderNumber(s, e.date, q), seq: q, period })
    }
  }
  return out
}

/* ---------- vouchers ---------- */

export type DraftLine = Omit<VoucherLine, 'taxable' | 'cgst' | 'sgst' | 'igst' | 'cess' | 'amount' | 'gross'>

export interface VoucherDraft {
  id?: number
  type: VoucherType
  series: string
  seq: number
  number: string        // used only for purchase-side vouchers typed freely
  date: string
  due_date: string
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
  bill_discount: number
  bill_discount_pct: number
  source_id: number | null
  lines: DraftLine[]
  /** imported bills keep the number from the old software (no serial / series checks) */
  fixed_number?: string
}

export const SALE_SIDE: VoucherType[] = ['sale', 'sale_return', 'quotation', 'proforma', 'challan']

export function noTaxFor(profile: FirmProfile, type: VoucherType) {
  if (profile.gstType === 'unregistered') return true
  return profile.gstType === 'composition' && SALE_SIDE.includes(type)
}

export function computeDraft(profile: FirmProfile, d: Pick<VoucherDraft, 'type' | 'place_of_supply' | 'lines' | 'bill_discount' | 'bill_discount_pct'>) {
  const mode = taxModeFor(profile.stateCode, d.place_of_supply || profile.stateCode, noTaxFor(profile, d.type))
  const base = d.lines.map((l) => calcLine({ qty: l.qty, rate: l.rate, discountPct: l.discount_pct, gstRate: l.gst_rate, cessRate: l.cess_rate, priceInclTax: !!l.price_incl_tax }, mode))
  const itemIdx = d.lines.map((l, i) => (l.kind === 'item' ? i : -1)).filter((i) => i >= 0)
  const itemGross = itemIdx.reduce((a, i) => a + base[i].taxable, 0)
  const billDiscount = round2(d.bill_discount_pct ? (itemGross * d.bill_discount_pct) / 100 : d.bill_discount || 0)
  const shares = shareDiscount(itemIdx.map((i) => base[i].taxable), billDiscount)
  const lines = d.lines.map((l, i) => {
    const gross = base[i].taxable
    const k = itemIdx.indexOf(i)
    const calc = k >= 0 && shares[k] ? taxOn(gross - shares[k], l.gst_rate, l.cess_rate, mode) : base[i]
    return { ...l, gross, ...calc }
  })
  return { mode, lines, billDiscount, itemGross: round2(itemGross), totals: sumLines(lines) }
}

function checkChronology(db: FirmDb, d: VoucherDraft, period: string) {
  const before = db.get<{ number: string }>(`SELECT number FROM vouchers WHERE type = ? AND series = ? AND period = ? AND id != ?
    AND seq IS NOT NULL AND ((date < ? AND seq > ?) OR (date > ? AND seq < ?)) LIMIT 1`, [d.type, d.series, period, d.id ?? -1, d.date, d.seq, d.date, d.seq])
  if (before) throw new Error(`Serial ${d.seq} breaks date order with ${before.number}. Pick a serial that fits between bills of earlier and later dates.`)
}

export function saveVoucher(db: FirmDb, profile: FirmProfile, d: VoucherDraft): number {
  if (!d.lines.length) throw new Error('Add at least one item')
  const fy = fyOf(d.date).label
  const s = getSeries(db, d.type, d.series)
  const period = periodKey(s, d.date)
  const internal = d.type === 'purchase'
  const fixed = d.fixed_number?.trim()
  const seq: number | null = fixed ? null : Math.round(d.seq)
  if (!fixed && !(seq! > 0)) throw new Error('Serial number must be 1 or more')
  const number = fixed || renderNumber(s, d.date, seq!)
  if (SALE_SIDE.includes(d.type) || d.type === 'purchase_return') {
    if (number.length > 16) throw new Error('GST allows at most 16 characters in a document number')
  }
  const dup = db.get<{ id: number }>('SELECT id FROM vouchers WHERE type = ? AND fy = ? AND number = ?', [d.type, fy, number])
  if (dup && dup.id !== d.id) throw new Error(`Number ${number} is already used`)
  if (!internal && !fixed) checkChronology(db, { ...d, series: s.id, seq: seq! }, period)

  const { mode, lines, totals, billDiscount } = computeDraft(profile, d)
  const head: SqlValue[] = [
    d.type, number, seq, fy, d.date, d.party_id, JSON.stringify(d.party), d.place_of_supply || profile.stateCode,
    d.reverse_charge ? 1 : 0, mode, totals.taxable, totals.cgst, totals.sgst, totals.igst, totals.cess,
    totals.roundOff, totals.total, Math.min(d.paid || 0, totals.total), d.payment_mode || null,
    d.ref_no || null, d.ref_date || null, d.notes || null, JSON.stringify(d.extra ?? {}),
    s.id, period, billDiscount, d.bill_discount_pct || 0, d.due_date || null, d.source_id,
  ]
  const COLS = `type, number, seq, fy, date, party_id, party_snapshot, place_of_supply, reverse_charge, tax_mode, taxable, cgst, sgst, igst, cess,
    round_off, total, paid, payment_mode, ref_no, ref_date, notes, extra, series, period, bill_discount, bill_discount_pct, due_date, source_id`
  return db.transaction(() => {
    let id = d.id
    if (id) {
      db.run(`UPDATE vouchers SET ${COLS.split(',').map((c) => `${c.trim()} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`, [...head, id])
      db.run('DELETE FROM voucher_lines WHERE voucher_id = ?', [id])
      db.audit('update', 'voucher', id, { number, total: totals.total })
    } else {
      id = db.run(`INSERT INTO vouchers(${COLS}) VALUES(${head.map(() => '?').join(',')})`, head)
      db.audit('create', 'voucher', id, { number, total: totals.total })
    }
    for (const l of lines) {
      db.run(`INSERT INTO voucher_lines(voucher_id, kind, item_id, description, hsn, unit, qty, rate, discount_pct, price_incl_tax,
        gst_rate, cess_rate, gross, taxable, cgst, sgst, igst, cess, amount, mrp, source_line_id, batch_no, expiry, unit_factor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, l.kind, l.item_id, l.description, l.hsn || null, l.unit || null, l.qty, l.rate, l.discount_pct, l.price_incl_tax ? 1 : 0,
        l.gst_rate, l.cess_rate, l.gross, l.taxable, l.cgst, l.sgst, l.igst, l.cess, l.amount, l.mrp ?? null, l.source_line_id ?? null, l.batch_no || null, l.expiry || null, l.unit_factor || 1])
    }
    postTrade(db, id)
    return id
  })
}

export function cancelVoucher(db: FirmDb, id: number) {
  db.run(`UPDATE vouchers SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`, [id])
  db.run('DELETE FROM postings WHERE voucher_id = ?', [id])
  db.audit('cancel', 'voucher', id)
}

export const settledAmount = (db: FirmDb, id: number) => db.get<{ s: number }>(`SELECT v.paid + COALESCE((SELECT SUM(r.total) FROM vouchers r
  WHERE r.source_id = v.id AND r.status = 'active' AND r.type IN ('receipt','payment')), 0) AS s FROM vouchers v WHERE v.id = ?`, [id])?.s ?? 0

export function getVoucher(db: FirmDb, id: number) {
  const v = db.get<Voucher>('SELECT * FROM vouchers WHERE id = ?', [id])
  if (!v) return undefined
  const lines = db.all<VoucherLine>('SELECT * FROM voucher_lines WHERE voucher_id = ? ORDER BY id', [id])
  return { ...v, lines }
}

export function listVouchers(db: FirmDb, types: VoucherType[], q = '', limit = 200, partyId?: number) {
  const params: SqlValue[] = [...types]
  let where = `type IN (${types.map(() => '?').join(',')})`
  if (q) { where += ` AND (number LIKE ? OR json_extract(party_snapshot,'$.name') LIKE ?)`; params.push(`%${q}%`, `%${q}%`) }
  if (partyId) { where += ' AND party_id = ?'; params.push(partyId) }
  return db.all<Voucher & { party_name: string | null; settled: number }>(`SELECT *, json_extract(party_snapshot,'$.name') AS party_name,
    paid + COALESCE((SELECT SUM(r.total) FROM vouchers r WHERE r.source_id = vouchers.id AND r.status = 'active' AND r.type IN ('receipt','payment')), 0) AS settled
    FROM vouchers WHERE ${where} ORDER BY date DESC, id DESC LIMIT ${limit}`, params)
}

/** Quantity already returned against each line of an invoice. */
export function returnedQty(db: FirmDb, sourceId: number, excludeId?: number): Map<number, number> {
  const rows = db.all<{ lid: number; q: number }>(`SELECT l.source_line_id AS lid, SUM(l.qty) AS q FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.source_id = ? AND v.status = 'active' AND v.type IN ('sale_return','purchase_return') AND v.id != ? AND l.source_line_id IS NOT NULL GROUP BY l.source_line_id`,
  [sourceId, excludeId ?? -1])
  return new Map(rows.map((r) => [r.lid, r.q]))
}

/** Last rate charged to (or paid to) this party for an item. */
export function lastRate(db: FirmDb, partyId: number, itemId: number, types: VoucherType[]) {
  return db.get<{ rate: number; date: string }>(`SELECT l.rate, v.date FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.party_id = ? AND l.item_id = ? AND v.status = 'active' AND v.type IN (${types.map(() => '?').join(',')}) ORDER BY v.date DESC, v.id DESC LIMIT 1`,
  [partyId, itemId, ...types])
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

/** Stock per batch (in the item's main unit), with expiry month. */
export function batchStock(db: FirmDb) {
  return db.all<{ item_id: number; name: string; unit: string; batch_no: string; expiry: string | null; qty: number; price: number }>(`
    SELECT l.item_id, i.name, i.unit, l.batch_no, MAX(l.expiry) AS expiry, ROUND(SUM(${STOCK_MOVE_SQL}), 3) AS qty, i.purchase_price AS price
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id JOIN items i ON i.id = l.item_id
    WHERE v.status = 'active' AND l.batch_no IS NOT NULL AND l.batch_no != ''
    GROUP BY l.item_id, l.batch_no ORDER BY i.name, MAX(l.expiry)`)
}
