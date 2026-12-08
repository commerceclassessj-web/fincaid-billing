import { computeDraft, type DraftLine } from '../db/repo'
import type { FirmProfile, InvoiceSettings, Voucher } from '../db/types'
import { renderNumber, defaultSeries } from '../lib/numbering'
import { todayIso } from '../lib/gst'
import type { DocData } from './doc'

const L = (x: Partial<DraftLine> & Pick<DraftLine, 'description' | 'qty' | 'rate'>): DraftLine => ({
  kind: 'item', item_id: null, mrp: null, hsn: '', unit: 'PCS', discount_pct: 0, price_incl_tax: 0, gst_rate: 18, cess_rate: 0, ...x,
})

/** A made-up sale used only for the live preview in Invoice design. */
export function sampleDoc(profile: FirmProfile, settings: InvoiceSettings): DocData {
  const date = todayIso()
  const lines: DraftLine[] = [
    L({ description: 'Sample product A', hsn: '8471', qty: 2, rate: 1250, mrp: 1499, discount_pct: 5 }),
    L({ description: 'Sample product B', hsn: '8523', qty: 5, rate: 320, mrp: 399, gst_rate: 5 }),
    L({ kind: 'charge', description: 'Transport', hsn: '9965', qty: 1, rate: 150, gst_rate: 18 }),
  ]
  const pos = profile.stateCode
  const c = computeDraft(profile, { type: 'sale', place_of_supply: pos, lines, bill_discount: 100, bill_discount_pct: 0 })
  const v: Voucher = {
    id: 0, type: 'sale', number: renderNumber(defaultSeries('sale'), date, 1), seq: 1, fy: '', date, party_id: null, party_snapshot: null,
    place_of_supply: pos, reverse_charge: 0, tax_mode: c.mode, status: 'active',
    taxable: c.totals.taxable, cgst: c.totals.cgst, sgst: c.totals.sgst, igst: c.totals.igst, cess: c.totals.cess,
    round_off: c.totals.roundOff, total: c.totals.total, paid: 0, payment_mode: null, ref_no: null, ref_date: null, notes: null,
    extra: JSON.stringify(Object.fromEntries(settings.customFields.slice(0, 1).map((f) => [f, 'RJ14 AB 1234']))),
    series: 'main', period: null, bill_discount: c.billDiscount, bill_discount_pct: 0, due_date: null, source_id: null,
  }
  return {
    profile: { ...profile, name: profile.name || 'Your Business' }, settings, voucher: v, lines: c.lines,
    party: { name: 'Sample Customer', gstin: '', address: 'Shop 12, Main Market', state_code: pos, phone: '98xxxxxx10', reg_type: 'unregistered' },
    prevBalance: 0, watermark: null, copyLabel: 'ORIGINAL FOR RECIPIENT', upiQr: null,
  }
}
