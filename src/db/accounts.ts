import type { SqlValue } from 'sql.js'
import { round2 } from '../lib/gst'
import { FirmDb } from './firmDb'
import type { FirmProfile, Party, Voucher, VoucherType } from './types'

/* ---------- groups (Tally-style primary groups) ---------- */

export type Nature = 'asset' | 'liability' | 'income' | 'expense'
export interface Group { code: string; name: string; nature: Nature; pl: boolean; trading?: boolean }

export const GROUPS: Group[] = [
  { code: 'capital', name: 'Capital Account', nature: 'liability', pl: false },
  { code: 'reserves', name: 'Reserves & Surplus', nature: 'liability', pl: false },
  { code: 'loans', name: 'Loans (Liability)', nature: 'liability', pl: false },
  { code: 'curr_liab', name: 'Current Liabilities', nature: 'liability', pl: false },
  { code: 'duties', name: 'Duties & Taxes', nature: 'liability', pl: false },
  { code: 'provisions', name: 'Provisions', nature: 'liability', pl: false },
  { code: 'creditors', name: 'Sundry Creditors', nature: 'liability', pl: false },
  { code: 'fixed', name: 'Fixed Assets', nature: 'asset', pl: false },
  { code: 'invest', name: 'Investments', nature: 'asset', pl: false },
  { code: 'curr_assets', name: 'Current Assets', nature: 'asset', pl: false },
  { code: 'loans_adv', name: 'Loans & Advances (Asset)', nature: 'asset', pl: false },
  { code: 'deposits', name: 'Deposits (Asset)', nature: 'asset', pl: false },
  { code: 'debtors', name: 'Sundry Debtors', nature: 'asset', pl: false },
  { code: 'cash', name: 'Cash-in-Hand', nature: 'asset', pl: false },
  { code: 'bank', name: 'Bank Accounts', nature: 'asset', pl: false },
  { code: 'suspense', name: 'Suspense A/c', nature: 'liability', pl: false },
  { code: 'sales', name: 'Sales Accounts', nature: 'income', pl: true, trading: true },
  { code: 'direct_inc', name: 'Direct Incomes', nature: 'income', pl: true, trading: true },
  { code: 'indirect_inc', name: 'Indirect Incomes', nature: 'income', pl: true },
  { code: 'purchase', name: 'Purchase Accounts', nature: 'expense', pl: true, trading: true },
  { code: 'direct_exp', name: 'Direct Expenses', nature: 'expense', pl: true, trading: true },
  { code: 'indirect_exp', name: 'Indirect Expenses', nature: 'expense', pl: true },
]
export const groupOf = (code: string) => GROUPS.find((g) => g.code === code) ?? GROUPS[0]

/* ---------- ledgers ---------- */

export interface Ledger { id: number; name: string; group_code: string; opening_balance: number; sys: string | null; note: string | null; active: number }

const SYS: [string, string, string][] = [
  ['cash', 'Cash', 'cash'],
  ['bank', 'Bank Account', 'bank'],
  ['sales', 'Sales', 'sales'],
  ['purchase', 'Purchase', 'purchase'],
  ['out_cgst', 'Output CGST', 'duties'], ['out_sgst', 'Output SGST', 'duties'], ['out_igst', 'Output IGST', 'duties'], ['out_cess', 'Output Cess', 'duties'],
  ['in_cgst', 'Input CGST', 'duties'], ['in_sgst', 'Input SGST', 'duties'], ['in_igst', 'Input IGST', 'duties'], ['in_cess', 'Input Cess', 'duties'],
  ['rcm', 'GST Payable on Reverse Charge', 'duties'],
  ['round_off', 'Round Off', 'indirect_exp'],
  ['capital', 'Capital Account', 'capital'],
]
const STARTER: [string, string][] = [
  ['Drawings', 'capital'], ['Rent', 'indirect_exp'], ['Salary & Wages', 'indirect_exp'], ['Electricity', 'indirect_exp'],
  ['Telephone & Internet', 'indirect_exp'], ['Transport & Freight', 'direct_exp'], ['Office Expenses', 'indirect_exp'],
  ['Bank Charges', 'indirect_exp'], ['Discount Allowed', 'indirect_exp'], ['Discount Received', 'indirect_inc'],
  ['Interest Received', 'indirect_inc'], ['Interest Paid', 'indirect_exp'], ['Furniture & Fixtures', 'fixed'],
]

/** Creates the fixed ledgers once and posts any old bills that have no postings yet. */
export function ensureAccounts(db: FirmDb) {
  const have = new Set(db.all<{ sys: string }>('SELECT sys FROM ledgers WHERE sys IS NOT NULL').map((r) => r.sys))
  const fresh = have.size === 0
  db.transaction(() => {
    for (const [sys, name, g] of SYS) if (!have.has(sys)) db.run('INSERT INTO ledgers(name, group_code, sys) VALUES(?,?,?)', [name, g, sys])
    if (fresh) {
      for (const [name, g] of STARTER) db.run('INSERT INTO ledgers(name, group_code) VALUES(?,?)', [name, g])
      const p = db.getSetting<Partial<FirmProfile> | null>('profile', null)
      if (p?.bank?.bankName) db.run("UPDATE ledgers SET name = ? WHERE sys = 'bank'", [p.bank.bankName])
    }
    if (!db.getSetting<boolean>('postings_built', false)) {
      for (const v of db.all<{ id: number }>(`SELECT id FROM vouchers WHERE status = 'active' AND type IN ('sale','purchase','sale_return','purchase_return')`)) postTrade(db, v.id)
      db.setSetting('postings_built', true)
    }
  })
}
FirmDb.afterOpen = ensureAccounts

const sysCache = new WeakMap<FirmDb, Map<string, string>>()
export function sysAcct(db: FirmDb, sys: string): string {
  let m = sysCache.get(db)
  if (!m) { m = new Map(); sysCache.set(db, m) }
  const hit = m.get(sys)
  if (hit) return hit
  const r = db.get<{ id: number }>('SELECT id FROM ledgers WHERE sys = ?', [sys])
  if (!r) throw new Error(`Missing ledger ${sys}`)
  const k = `L${r.id}`
  m.set(sys, k)
  return k
}

export const listLedgers = (db: FirmDb, includeInactive = false) =>
  db.all<Ledger>(`SELECT * FROM ledgers ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY name COLLATE NOCASE`)
export const getLedger = (db: FirmDb, id: number) => db.get<Ledger>('SELECT * FROM ledgers WHERE id = ?', [id])

export function saveLedger(db: FirmDb, l: { id?: number; name: string; group_code: string; opening_balance: number; note?: string | null }): number {
  const g = groupOf(l.group_code)
  const ob = g.pl ? 0 : l.opening_balance
  if (l.id) {
    db.run('UPDATE ledgers SET name = ?, group_code = CASE WHEN sys IS NULL THEN ? ELSE group_code END, opening_balance = ?, note = ? WHERE id = ?', [l.name, l.group_code, ob, l.note ?? null, l.id])
    db.audit('update', 'ledger', l.id)
    return l.id
  }
  const id = db.run('INSERT INTO ledgers(name, group_code, opening_balance, note) VALUES(?,?,?,?)', [l.name, l.group_code, ob, l.note ?? null])
  db.audit('create', 'ledger', id)
  return id
}

export function deleteLedger(db: FirmDb, id: number) {
  const l = getLedger(db, id)
  if (!l || l.sys) throw new Error('This ledger is needed by the app and cannot be deleted')
  const used = db.get('SELECT 1 FROM postings WHERE acct = ? LIMIT 1', [`L${id}`])
  if (used) db.run('UPDATE ledgers SET active = 0 WHERE id = ?', [id])
  else db.run('DELETE FROM ledgers WHERE id = ?', [id])
}

/* ---------- accounts (parties + ledgers together) ---------- */

export interface Account { key: string; name: string; group: string; opening: number; sys: string | null; party?: Party }

export function listAccounts(db: FirmDb, opts: { parties?: boolean; ledgers?: boolean; groups?: string[] } = {}): Account[] {
  const out: Account[] = []
  if (opts.ledgers !== false) {
    for (const l of listLedgers(db)) {
      if (opts.groups && !opts.groups.includes(l.group_code)) continue
      out.push({ key: `L${l.id}`, name: l.name, group: l.group_code, opening: l.opening_balance, sys: l.sys })
    }
  }
  if (opts.parties !== false && (!opts.groups || opts.groups.some((g) => g === 'debtors' || g === 'creditors'))) {
    for (const p of db.all<Party>('SELECT * FROM parties WHERE active = 1 ORDER BY name COLLATE NOCASE')) {
      out.push({ key: `P${p.id}`, name: p.name, group: p.kind === 'supplier' ? 'creditors' : 'debtors', opening: p.opening_balance, sys: null, party: p })
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function accountName(db: FirmDb, key: string): string {
  const id = Number(key.slice(1))
  if (key[0] === 'P') return db.get<{ name: string }>('SELECT name FROM parties WHERE id = ?', [id])?.name ?? 'Party'
  return db.get<{ name: string }>('SELECT name FROM ledgers WHERE id = ?', [id])?.name ?? 'Ledger'
}

export function getAccount(db: FirmDb, key: string): Account | undefined {
  const id = Number(key.slice(1))
  if (key[0] === 'P') {
    const p = db.get<Party>('SELECT * FROM parties WHERE id = ?', [id])
    return p ? { key, name: p.name, group: p.kind === 'supplier' ? 'creditors' : 'debtors', opening: p.opening_balance, sys: null, party: p } : undefined
  }
  const l = getLedger(db, id)
  return l ? { key, name: l.name, group: l.group_code, opening: l.opening_balance, sys: l.sys } : undefined
}

/** Ledger used for a payment mode on bills: Cash -> cash, UPI/Bank/Cheque -> default bank. */
export const modeAcct = (db: FirmDb, mode: string | null) => (mode && mode !== 'Cash' ? sysAcct(db, 'bank') : sysAcct(db, 'cash'))

/* ---------- postings ---------- */

export interface Entry { acct: string; amount: number; note?: string | null }

export function writePostings(db: FirmDb, voucherId: number, date: string, entries: Entry[]) {
  db.run('DELETE FROM postings WHERE voucher_id = ?', [voucherId])
  const merged = new Map<string, number>()
  const order: string[] = []
  for (const e of entries) {
    if (!e.amount) continue
    if (!merged.has(e.acct)) order.push(e.acct)
    merged.set(e.acct, round2((merged.get(e.acct) ?? 0) + e.amount))
  }
  const sum = round2([...merged.values()].reduce((a, b) => a + b, 0))
  if (Math.abs(sum) > 0.011) throw new Error(`Entries do not balance (difference ${sum})`)
  order.forEach((acct, i) => {
    const amt = merged.get(acct)!
    if (amt) db.run('INSERT INTO postings(voucher_id, date, acct, amount, line_no) VALUES(?,?,?,?,?)', [voucherId, date, acct, amt, i])
  })
}

/** Entries for a sale, purchase or return, built from the saved bill. */
export function tradeEntries(db: FirmDb, v: Voucher): Entry[] {
  const isReturn = v.type === 'sale_return' || v.type === 'purchase_return'
  const saleSide = v.type === 'sale' || v.type === 'sale_return'
  const party = v.party_id ? `P${v.party_id}` : null
  const cash = modeAcct(db, v.payment_mode)
  const counter = party ?? cash
  const s = saleSide ? 1 : -1                  // sale: party Dr; purchase: party Cr
  const r = isReturn ? -1 : 1                  // returns reverse everything
  const k = s * r
  const tax = round2(v.cgst + v.sgst + v.igst + v.cess)
  const rcm = !saleSide && !!v.reverse_charge
  const pre = saleSide ? 'out' : 'in'
  const e: Entry[] = [
    { acct: counter, amount: k * (rcm ? v.total - tax : v.total) },
    { acct: sysAcct(db, saleSide ? 'sales' : 'purchase'), amount: -k * v.taxable },
    { acct: sysAcct(db, `${pre}_cgst`), amount: -k * v.cgst },
    { acct: sysAcct(db, `${pre}_sgst`), amount: -k * v.sgst },
    { acct: sysAcct(db, `${pre}_igst`), amount: -k * v.igst },
    { acct: sysAcct(db, `${pre}_cess`), amount: -k * v.cess },
    { acct: sysAcct(db, 'round_off'), amount: -k * v.round_off },
  ]
  if (rcm) e.push({ acct: sysAcct(db, 'rcm'), amount: k * tax })
  if (party && v.paid > 0) {
    // money received with a sale (or paid with a purchase) settles the party at once
    e.push({ acct: cash, amount: k * v.paid }, { acct: party, amount: -k * v.paid })
  }
  return e
}

export function postTrade(db: FirmDb, voucherId: number) {
  const v = db.get<Voucher>('SELECT * FROM vouchers WHERE id = ?', [voucherId])
  if (!v) return
  if (v.status !== 'active' || !['sale', 'purchase', 'sale_return', 'purchase_return'].includes(v.type)) {
    db.run('DELETE FROM postings WHERE voucher_id = ?', [voucherId])
    return
  }
  writePostings(db, v.id, v.date, tradeEntries(db, v))
}

/* ---------- balances ---------- */

export function openingOf(db: FirmDb, key: string): number {
  const id = Number(key.slice(1))
  if (key[0] === 'P') return db.get<{ b: number }>('SELECT opening_balance AS b FROM parties WHERE id = ?', [id])?.b ?? 0
  return db.get<{ b: number }>('SELECT opening_balance AS b FROM ledgers WHERE id = ?', [id])?.b ?? 0
}

/** Balance (Dr positive) up to and including a date; excludes one voucher if asked. */
export function balanceOf(db: FirmDb, key: string, upto?: string, excludeVoucherId?: number): number {
  const params: SqlValue[] = [key]
  let where = 'acct = ?'
  if (upto) { where += ' AND date <= ?'; params.push(upto) }
  if (excludeVoucherId) { where += ' AND voucher_id != ?'; params.push(excludeVoucherId) }
  const s = db.get<{ s: number }>(`SELECT COALESCE(SUM(amount),0) AS s FROM postings WHERE ${where}`, params)!.s
  return round2(openingOf(db, key) + s)
}

/** All account balances in one pass: map key -> sum of postings in [from, to]. */
export function sums(db: FirmDb, from: string | null, to: string): Map<string, number> {
  const rows = from
    ? db.all<{ acct: string; s: number }>('SELECT acct, SUM(amount) AS s FROM postings WHERE date BETWEEN ? AND ? GROUP BY acct', [from, to])
    : db.all<{ acct: string; s: number }>('SELECT acct, SUM(amount) AS s FROM postings WHERE date <= ? GROUP BY acct', [to])
  return new Map(rows.map((r) => [r.acct, r.s]))
}

export interface StatementRow { date: string; voucher_id: number; type: VoucherType; number: string; particulars: string; dr: number; cr: number; balance: number; note: string | null }

/** Ledger statement with running balance. */
export function statement(db: FirmDb, key: string, from: string, to: string) {
  const before = db.get<{ s: number }>('SELECT COALESCE(SUM(amount),0) AS s FROM postings WHERE acct = ? AND date < ?', [key, from])!.s
  const opening = round2(openingOf(db, key) + before)
  const rows = db.all<{ date: string; voucher_id: number; type: VoucherType; number: string; amount: number; note: string | null; vnotes: string | null }>(`
    SELECT p.date, p.voucher_id, v.type, v.number, p.amount, p.note, v.notes AS vnotes FROM postings p JOIN vouchers v ON v.id = p.voucher_id
    WHERE p.acct = ? AND p.date BETWEEN ? AND ? ORDER BY p.date, v.id`, [key, from, to])
  let bal = opening
  const out: StatementRow[] = rows.map((r) => {
    bal = round2(bal + r.amount)
    const others = db.all<{ acct: string; amount: number }>('SELECT acct, amount FROM postings WHERE voucher_id = ? AND acct != ? ORDER BY ABS(amount) DESC', [r.voucher_id, key])
    const opp = others.filter((o) => Math.sign(o.amount) !== Math.sign(r.amount))
    const particulars = opp.length ? accountName(db, opp[0].acct) + (opp.length > 1 ? ` + ${opp.length - 1} more` : '') : '-'
    return { date: r.date, voucher_id: r.voucher_id, type: r.type, number: r.number, particulars, dr: r.amount > 0 ? r.amount : 0, cr: r.amount < 0 ? -r.amount : 0, balance: bal, note: r.note ?? r.vnotes }
  })
  const dr = round2(out.reduce((a, r) => a + r.dr, 0))
  const cr = round2(out.reduce((a, r) => a + r.cr, 0))
  return { opening, rows: out, dr, cr, closing: round2(opening + dr - cr) }
}

/* ---------- stock value ---------- */

const MOVE = `CASE v.type WHEN 'purchase' THEN l.qty WHEN 'sale_return' THEN l.qty WHEN 'sale' THEN -l.qty WHEN 'purchase_return' THEN -l.qty
  WHEN 'stock_journal' THEN l.qty WHEN 'stock_audit' THEN l.qty ELSE 0 END * COALESCE(l.unit_factor, 1)`
export const STOCK_MOVE_SQL = MOVE

/** Stock quantity per item on a date (inclusive), valued at each item's purchase price. */
export function stockValue(db: FirmDb, upto: string | null): number {
  const rows = upto === null
    ? db.all<{ q: number; c: number }>("SELECT opening_stock AS q, purchase_price AS c FROM items WHERE kind = 'goods'")
    : db.all<{ q: number; c: number }>(`SELECT i.opening_stock + COALESCE((SELECT SUM(${MOVE}) FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
        WHERE l.item_id = i.id AND v.status = 'active' AND v.date <= ?), 0) AS q, i.purchase_price AS c FROM items i WHERE i.kind = 'goods'`, [upto])
  return round2(rows.reduce((a, r) => a + Math.max(0, r.q) * r.c, 0))
}

/* ---------- reports ---------- */

const dayBefore = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }

export interface TbRow { key: string; name: string; group: string; dr: number; cr: number }

/** Trial balance for the period [from, to]: balance-sheet accounts as on `to`, income/expense for the period. */
export function trialBalance(db: FirmDb, from: string, to: string) {
  const accts = listAccounts(db)
  const all = sums(db, null, to)
  const period = sums(db, from, to)
  const rows: TbRow[] = []
  let plPrior = 0
  for (const a of accts) {
    const g = groupOf(a.group)
    const bal = g.pl ? (period.get(a.key) ?? 0) : a.opening + (all.get(a.key) ?? 0)
    if (g.pl) plPrior += (all.get(a.key) ?? 0) - (period.get(a.key) ?? 0)
    const b = round2(bal)
    if (Math.abs(b) < 0.005) continue
    rows.push({ key: a.key, name: a.name, group: a.party ? (b >= 0 ? 'debtors' : 'creditors') : a.group, dr: b > 0 ? b : 0, cr: b < 0 ? -b : 0 })
  }
  const os0 = stockValue(db, null)
  const osF = stockValue(db, dayBefore(from))
  const openingDiff = round2(accts.reduce((s, a) => s + a.opening, 0) + os0)
  const prior = round2(plPrior - (osF - os0))
  const extra: TbRow[] = []
  if (Math.abs(osF) >= 0.005) extra.push({ key: 'stock', name: 'Opening Stock', group: 'stock', dr: osF, cr: 0 })
  if (Math.abs(prior) >= 0.005) extra.push({ key: 'pl_prior', name: 'Profit & Loss A/c (earlier years)', group: 'capital', dr: prior > 0 ? prior : 0, cr: prior < 0 ? -prior : 0 })
  if (Math.abs(openingDiff) >= 0.005) extra.push({ key: 'diff', name: 'Difference in opening balances', group: 'suspense', dr: openingDiff < 0 ? -openingDiff : 0, cr: openingDiff > 0 ? openingDiff : 0 })
  const all2 = [...rows, ...extra]
  return {
    rows: all2,
    dr: round2(all2.reduce((a, r) => a + r.dr, 0)),
    cr: round2(all2.reduce((a, r) => a + r.cr, 0)),
    closingStock: stockValue(db, to),
  }
}

export interface PlLine { name: string; amount: number; key?: string }

/** Trading and profit & loss account for [from, to]. Amounts are positive on their own side. */
export function profitAndLoss(db: FirmDb, from: string, to: string) {
  const period = sums(db, from, to)
  const accts = listAccounts(db, { parties: false })
  const side = (codes: string[], sign: 1 | -1): PlLine[] => accts
    .filter((a) => codes.includes(a.group))
    .map((a) => ({ key: a.key, name: a.name, amount: round2(sign * (period.get(a.key) ?? 0)) }))
    .filter((l) => Math.abs(l.amount) >= 0.005)
  const openingStock = stockValue(db, dayBefore(from))
  const closingStock = stockValue(db, to)
  const purchases = side(['purchase'], 1)
  const directExp = side(['direct_exp'], 1)
  const salesL = side(['sales'], -1)
  const directInc = side(['direct_inc'], -1)
  const indirectExp = side(['indirect_exp'], 1)
  const indirectInc = side(['indirect_inc'], -1)
  const sum = (l: PlLine[]) => round2(l.reduce((a, x) => a + x.amount, 0))
  const grossProfit = round2(sum(salesL) + sum(directInc) + closingStock - openingStock - sum(purchases) - sum(directExp))
  const netProfit = round2(grossProfit + sum(indirectInc) - sum(indirectExp))
  return { openingStock, closingStock, purchases, directExp, sales: salesL, directInc, indirectExp, indirectInc, grossProfit, netProfit, sum }
}

export interface BsGroup { code: string; name: string; total: number; lines: PlLine[] }

/** Balance sheet as on `to`; profit split into earlier years and the period from `from`. */
export function balanceSheet(db: FirmDb, from: string, to: string) {
  const all = sums(db, null, to)
  const accts = listAccounts(db)
  const liab = new Map<string, BsGroup>()
  const asset = new Map<string, BsGroup>()
  let plAll = 0
  for (const a of accts) {
    const g = groupOf(a.group)
    const bal = round2(a.opening + (all.get(a.key) ?? 0))
    if (g.pl) { plAll += all.get(a.key) ?? 0; continue }
    if (Math.abs(bal) < 0.005) continue
    let code = a.group
    if (a.party) code = bal >= 0 ? 'debtors' : 'creditors'
    const isLiab = groupOf(code).nature === 'liability'
    const map = isLiab ? liab : asset
    const amount = isLiab ? -bal : bal
    const e = map.get(code) ?? { code, name: groupOf(code).name, total: 0, lines: [] }
    e.lines.push({ key: a.key, name: a.name, amount })
    e.total = round2(e.total + amount)
    map.set(code, e)
  }
  const os0 = stockValue(db, null)
  const cs = stockValue(db, to)
  const pl = profitAndLoss(db, from, to)
  const totalProfit = round2(-plAll + cs - os0)
  const prior = round2(totalProfit - pl.netProfit)
  const openingDiff = round2(accts.reduce((s, a) => s + a.opening, 0) + os0)
  const plGroup: BsGroup = { code: 'pl', name: 'Profit & Loss A/c', total: totalProfit, lines: [
    ...(Math.abs(prior) >= 0.005 ? [{ name: 'Earlier years', amount: prior }] : []),
    { name: 'Current period', amount: pl.netProfit },
  ] }
  const liabilities = [...liab.values(), plGroup]
  if (Math.abs(openingDiff) >= 0.005) liabilities.push({ code: 'diff', name: 'Difference in opening balances', total: openingDiff, lines: [] })
  const assets = [...asset.values()]
  if (cs) assets.push({ code: 'stock', name: 'Closing Stock', total: cs, lines: [] })
  const order = (x: BsGroup) => { const i = GROUPS.findIndex((g) => g.code === x.code); return i < 0 ? 99 : i }
  liabilities.sort((a, b) => order(a) - order(b))
  assets.sort((a, b) => order(a) - order(b))
  return {
    liabilities, assets,
    totalL: round2(liabilities.reduce((a, g) => a + g.total, 0)),
    totalA: round2(assets.reduce((a, g) => a + g.total, 0)),
  }
}

/** Every voucher in a period, with its amount, for the day book. */
export function dayBook(db: FirmDb, from: string, to: string) {
  return db.all<{ id: number; date: string; type: VoucherType; number: string; party: string | null; total: number; status: string }>(`
    SELECT id, date, type, number, json_extract(party_snapshot,'$.name') AS party, total, status FROM vouchers
    WHERE date BETWEEN ? AND ? AND type NOT IN ('quotation','proforma') ORDER BY date, id`, [from, to])
}
