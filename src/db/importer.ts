import { checkGstin } from '../lib/gst'
import type { FirmDb } from './firmDb'
import { getSeries, listItems, listParties, saveItem, saveParty, saveVoucher, type DraftLine } from './repo'
import { UNITS, type FirmProfile, type Party, type VoucherType } from './types'

/* Excel import of parties, items and old bills. Rows come in as arrays (first row = headings). */

export type Cell = string | number | boolean | Date | null
export interface Parsed<T> { ok: { row: number; data: T }[]; errors: { row: number; msg: string }[] }

export const PARTY_HEAD = ['Name', 'Type', 'GSTIN', 'State code', 'Address', 'City', 'PIN code', 'Phone', 'Email', 'PAN', 'Opening balance', 'Credit days']
export const ITEM_HEAD = ['Name', 'Type', 'HSN/SAC', 'Unit', 'GST %', 'Cess %', 'Sale price', 'Purchase price', 'MRP', 'Price includes GST', 'Opening stock', 'Low stock alert']
export const BILL_HEAD = ['Type', 'Bill no', 'Date', 'Party name', 'Party GSTIN', 'Place of supply', 'Item', 'HSN/SAC', 'Qty', 'Unit', 'Rate', 'Discount %', 'GST %', 'Cess %', 'Paid amount', 'Payment mode']
export const SAMPLES: Record<'parties' | 'items' | 'bills', Cell[][]> = {
  parties: [['Mahaveer Kirana', 'Customer', '08AAKPM4821K1ZF', '08', 'Station Road', 'Jaipur', '302004', '9876543210', '', '', 12000, 15], ['Ravi Traders', 'Supplier', '', '08', '', 'Ajmer', '', '', '', '', -5000, 0]],
  items: [['Rice 25 kg bag', 'Goods', '1006', 'BAG', 5, 0, 2000, 1600, 2100, 'No', 10, 2], ['Delivery charges', 'Service', '996511', 'NOS', 18, 0, 100, 0, '', 'No', 0, 0]],
  bills: [['Sale', 'OLD/101', '05-11-2026', 'Mahaveer Kirana', '08AAKPM4821K1ZF', '08', 'Rice 25 kg bag', '1006', 2, 'BAG', 2000, 0, 5, 0, 4318, 'Cash'], ['Sale', 'OLD/101', '05-11-2026', 'Mahaveer Kirana', '08AAKPM4821K1ZF', '08', 'Delivery charges', '996511', 1, 'NOS', 100, 0, 18, 0, '', '']],
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const str = (c: Cell | undefined) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c).trim())
const num = (c: Cell | undefined) => { const s = str(c).replace(/[,₹\s]/g, ''); return s === '' ? 0 : Number(s) }
const yes = (c: Cell | undefined) => /^(y|yes|true|1|haan|incl)/i.test(str(c))

/** Column lookup by heading, so the user's own column order works. */
function columns(head: Cell[], wanted: string[], aliases: Record<string, string[]> = {}) {
  const hk = head.map((h) => key(str(h)))
  const idx: Record<string, number> = {}
  for (const w of wanted) idx[w] = [w, ...(aliases[w] ?? [])].map(key).map((k) => hk.indexOf(k)).find((i) => i >= 0) ?? -1
  return (row: Cell[], w: string) => (idx[w] >= 0 ? row[idx[w]] : null)
}
const blank = (r: Cell[]) => r.every((c) => str(c) === '')

export function toIsoDate(c: Cell): string | null {
  if (c instanceof Date) return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`
  if (typeof c === 'number' && c > 20000 && c < 80000) return new Date(Date.UTC(1899, 11, 30) + c * 86400000).toISOString().slice(0, 10) // Excel serial
  const s = str(c)
  let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

type PartyIn = Omit<Party, 'id' | 'active'>
export function parseParties(rows: Cell[][]): Parsed<PartyIn> {
  const get = columns(rows[0] ?? [], PARTY_HEAD, { 'Name': ['Party name', 'Party'], 'Opening balance': ['Opening', 'Balance'], 'Phone': ['Mobile'], 'State code': ['State'] })
  const out: Parsed<PartyIn> = { ok: [], errors: [] }
  rows.slice(1).forEach((r, i) => {
    const row = i + 2
    if (blank(r)) return
    const name = str(get(r, 'Name'))
    if (!name) { out.errors.push({ row, msg: 'Name is empty' }); return }
    const gstin = str(get(r, 'GSTIN')).toUpperCase()
    if (gstin && !checkGstin(gstin).ok) { out.errors.push({ row, msg: `${name}: GSTIN ${gstin} is not valid` }); return }
    const t = key(str(get(r, 'Type')))
    const state = gstin ? gstin.slice(0, 2) : str(get(r, 'State code')).padStart(2, '0').slice(0, 2).replace(/^00$/, '')
    out.ok.push({ row, data: {
      name, kind: t.startsWith('s') ? 'supplier' : t.startsWith('b') ? 'both' : 'customer', reg_type: gstin ? 'regular' : 'unregistered',
      gstin: gstin || null, legal_name: null, state_code: state || null, address: str(get(r, 'Address')) || null, city: str(get(r, 'City')) || null,
      pincode: str(get(r, 'PIN code')) || null, phone: str(get(r, 'Phone')) || null, email: str(get(r, 'Email')) || null,
      pan: str(get(r, 'PAN')).toUpperCase() || (gstin ? gstin.slice(2, 12) : null), opening_balance: num(get(r, 'Opening balance')), credit_days: Math.round(num(get(r, 'Credit days'))),
    } })
  })
  return out
}

type ItemIn = Parameters<typeof saveItem>[1]
export function parseItems(rows: Cell[][]): Parsed<ItemIn> {
  const get = columns(rows[0] ?? [], ITEM_HEAD, { 'Name': ['Item', 'Item name', 'Product'], 'HSN/SAC': ['HSN', 'SAC'], 'GST %': ['GST', 'GST rate', 'Tax %'], 'Sale price': ['Rate', 'Selling price'], 'Opening stock': ['Stock', 'Qty'] })
  const out: Parsed<ItemIn> = { ok: [], errors: [] }
  const rates = [0, 0.1, 0.25, 1.5, 3, 5, 6, 12, 18, 28, 40]
  rows.slice(1).forEach((r, i) => {
    const row = i + 2
    if (blank(r)) return
    const name = str(get(r, 'Name'))
    if (!name) { out.errors.push({ row, msg: 'Name is empty' }); return }
    const gst = num(get(r, 'GST %'))
    if (!rates.includes(gst)) { out.errors.push({ row, msg: `${name}: GST ${gst}% is not a GST rate` }); return }
    const service = key(str(get(r, 'Type'))).startsWith('s')
    const unit = str(get(r, 'Unit')).toUpperCase() || (service ? 'NOS' : 'PCS')
    out.ok.push({ row, data: {
      name, kind: service ? 'service' : 'goods', hsn: str(get(r, 'HSN/SAC')) || null, unit: (UNITS as readonly string[]).includes(unit) ? unit : unit.slice(0, 8),
      gst_rate: gst, cess_rate: num(get(r, 'Cess %')), sale_price: num(get(r, 'Sale price')), purchase_price: num(get(r, 'Purchase price')),
      mrp: num(get(r, 'MRP')) || null, price_incl_tax: yes(get(r, 'Price includes GST')) ? 1 : 0, opening_stock: service ? 0 : num(get(r, 'Opening stock')),
      low_stock: num(get(r, 'Low stock alert')), track_stock: service ? 0 : 1,
    } })
  })
  return out
}

const TYPE_OF: Record<string, VoucherType> = { sale: 'sale', salesinvoice: 'sale', invoice: 'sale', purchase: 'purchase', salereturn: 'sale_return', salesreturn: 'sale_return', creditnote: 'sale_return', purchasereturn: 'purchase_return', debitnote: 'purchase_return' }
export interface BillIn { type: VoucherType; number: string; date: string; party: string; gstin: string; pos: string; paid: number; mode: string; lines: { item: string; hsn: string; qty: number; unit: string; rate: number; disc: number; gst: number; cess: number }[] }

export function parseBills(rows: Cell[][]): Parsed<BillIn> {
  const get = columns(rows[0] ?? [], BILL_HEAD, { 'Bill no': ['Invoice no', 'Invoice number', 'Number', 'Bill number'], 'Date': ['Invoice date', 'Bill date'], 'Party name': ['Party', 'Customer', 'Supplier'], 'Item': ['Item name', 'Product', 'Description'], 'GST %': ['GST', 'GST rate'], 'Paid amount': ['Paid', 'Received'] })
  const out: Parsed<BillIn> = { ok: [], errors: [] }
  const map = new Map<string, { row: number; data: BillIn }>()
  rows.slice(1).forEach((r, i) => {
    const row = i + 2
    if (blank(r)) return
    const type = TYPE_OF[key(str(get(r, 'Type')) || 'sale')]
    const number = str(get(r, 'Bill no'))
    const date = toIsoDate(get(r, 'Date'))
    const item = str(get(r, 'Item'))
    if (!type) { out.errors.push({ row, msg: `Type "${str(get(r, 'Type'))}" not known (use Sale, Purchase, Sale return, Purchase return)` }); return }
    if (!number) { out.errors.push({ row, msg: 'Bill no is empty' }); return }
    if (type !== 'purchase' && number.length > 16) { out.errors.push({ row, msg: `${number}: GST allows 16 characters at most` }); return }
    if (!date) { out.errors.push({ row, msg: `${number}: date not readable (use DD-MM-YYYY)` }); return }
    if (!item) { out.errors.push({ row, msg: `${number}: item is empty` }); return }
    const k = `${type}|${number}`
    const e = map.get(k) ?? { row, data: { type, number, date, party: str(get(r, 'Party name')), gstin: str(get(r, 'Party GSTIN')).toUpperCase(), pos: str(get(r, 'Place of supply')).padStart(2, '0').slice(0, 2).replace(/^00$/, ''), paid: 0, mode: str(get(r, 'Payment mode')) || 'Cash', lines: [] } }
    e.data.paid += num(get(r, 'Paid amount'))
    e.data.lines.push({ item, hsn: str(get(r, 'HSN/SAC')), qty: num(get(r, 'Qty')) || 1, unit: str(get(r, 'Unit')).toUpperCase(), rate: num(get(r, 'Rate')), disc: num(get(r, 'Discount %')), gst: num(get(r, 'GST %')), cess: num(get(r, 'Cess %')) })
    map.set(k, e)
  })
  out.ok = [...map.values()]
  return out
}

export function importParties(db: FirmDb, list: PartyIn[]) {
  const have = listParties(db)
  let added = 0, skipped = 0
  db.transaction(() => {
    for (const p of list) {
      if (have.some((h) => (p.gstin && h.gstin === p.gstin) || key(h.name) === key(p.name))) { skipped++; continue }
      saveParty(db, p); added++
    }
  })
  return { added, skipped }
}

export function importItems(db: FirmDb, list: ItemIn[]) {
  const have = listItems(db)
  let added = 0, skipped = 0
  db.transaction(() => {
    for (const it of list) {
      if (have.some((h) => key(h.name) === key(it.name))) { skipped++; continue }
      saveItem(db, it); added++
    }
  })
  return { added, skipped }
}

/** Saves bills; missing parties and items are created. Bills whose number already exists are skipped. */
export function importBills(db: FirmDb, profile: FirmProfile, list: BillIn[]) {
  let added = 0, skipped = 0
  const errors: string[] = []
  db.transaction(() => {
    for (const b of list) {
      try {
        if (db.get('SELECT id FROM vouchers WHERE type = ? AND number = ?', [b.type, b.number])) { skipped++; continue }
        let party: Party | undefined
        if (b.party || b.gstin) {
          party = listParties(db).find((p) => (b.gstin && p.gstin === b.gstin) || key(p.name) === key(b.party))
          if (!party) {
            const id = saveParty(db, { name: b.party || b.gstin, kind: b.type.startsWith('purchase') ? 'supplier' : 'customer', reg_type: b.gstin ? 'regular' : 'unregistered', gstin: b.gstin || null, legal_name: null, state_code: (b.gstin.slice(0, 2) || b.pos || profile.stateCode), address: null, city: null, pincode: null, phone: null, email: null, pan: b.gstin ? b.gstin.slice(2, 12) : null, opening_balance: 0, credit_days: 0 })
            party = listParties(db).find((p) => p.id === id)
          }
        }
        const lines: DraftLine[] = b.lines.map((l) => {
          let it = listItems(db).find((x) => key(x.name) === key(l.item))
          if (!it) {
            const service = l.hsn.startsWith('99')
            saveItem(db, { name: l.item, kind: service ? 'service' : 'goods', hsn: l.hsn || null, unit: l.unit || (service ? 'NOS' : 'PCS'), gst_rate: l.gst, cess_rate: l.cess, sale_price: b.type.startsWith('sale') ? l.rate : 0, purchase_price: b.type.startsWith('purchase') ? l.rate : 0, mrp: null, price_incl_tax: 0, opening_stock: 0, low_stock: 0, track_stock: service ? 0 : 1 })
            it = listItems(db).find((x) => key(x.name) === key(l.item))!
          }
          return { kind: 'item', item_id: it.id, description: it.name, hsn: l.hsn || it.hsn || '', unit: l.unit || it.unit, qty: l.qty, rate: l.rate, discount_pct: l.disc, price_incl_tax: 0, gst_rate: l.gst, cess_rate: l.cess, mrp: null }
        })
        const pos = b.pos || (party?.state_code ?? '') || profile.stateCode
        saveVoucher(db, profile, {
          type: b.type, series: getSeries(db, b.type).id, seq: 0, number: b.number, fixed_number: b.number, date: b.date, due_date: '',
          party_id: party?.id ?? null,
          party: party ? { name: party.name, gstin: party.gstin ?? '', address: party.address ?? '', state_code: party.state_code ?? '', phone: party.phone ?? '', reg_type: party.reg_type } : { name: 'Cash', gstin: '', address: '', state_code: pos, phone: '', reg_type: 'unregistered' },
          place_of_supply: pos, reverse_charge: false, paid: b.paid, payment_mode: b.mode, ref_no: b.type === 'purchase' ? b.number : '', ref_date: b.type === 'purchase' ? b.date : '',
          notes: 'Imported from Excel', extra: {}, bill_discount: 0, bill_discount_pct: 0, source_id: null, lines,
        })
        added++
      } catch (e) { errors.push(`${b.number}: ${(e as Error).message}`) }
    }
  })
  return { added, skipped, errors }
}
