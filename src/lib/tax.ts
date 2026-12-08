import { round2 } from './gst'

export interface LineInput {
  qty: number
  rate: number // price per unit as entered
  discountPct: number
  gstRate: number
  cessRate: number
  priceInclTax: boolean
}

export interface LineCalc {
  taxable: number
  cgst: number
  sgst: number
  igst: number
  cess: number
  amount: number
}

export type TaxMode = 'intra' | 'inter' | 'none'

/**
 * Tax mode from supplier state and place of supply.
 * Composition dealers and bills of supply charge no tax.
 */
export function taxModeFor(firmState: string, placeOfSupply: string, noTax: boolean): TaxMode {
  if (noTax) return 'none'
  return firmState && placeOfSupply && firmState !== placeOfSupply ? 'inter' : 'intra'
}

export function calcLine(l: LineInput, mode: TaxMode): LineCalc {
  const gross = (l.qty || 0) * (l.rate || 0)
  const afterDisc = gross * (1 - (l.discountPct || 0) / 100)
  const rate = mode === 'none' ? 0 : l.gstRate || 0
  const cessRate = mode === 'none' ? 0 : l.cessRate || 0
  const taxable = round2(l.priceInclTax ? afterDisc / (1 + (rate + cessRate) / 100) : afterDisc)
  const tax = round2((taxable * rate) / 100)
  const cess = round2((taxable * cessRate) / 100)
  let cgst = 0, sgst = 0, igst = 0
  if (mode === 'inter') igst = tax
  else if (mode === 'intra') {
    cgst = round2(tax / 2)
    sgst = round2(tax - cgst)
  }
  return { taxable, cgst, sgst, igst, cess, amount: round2(taxable + cgst + sgst + igst + cess) }
}

export interface Totals extends LineCalc {
  roundOff: number
  total: number
}

export function sumLines(lines: LineCalc[], extraCharges = 0, roundOff = true): Totals {
  const t = lines.reduce(
    (a, l) => ({
      taxable: a.taxable + l.taxable, cgst: a.cgst + l.cgst, sgst: a.sgst + l.sgst,
      igst: a.igst + l.igst, cess: a.cess + l.cess, amount: a.amount + l.amount,
    }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, amount: 0 },
  )
  const raw = round2(t.amount + extraCharges)
  const total = roundOff ? Math.round(raw) : raw
  return {
    taxable: round2(t.taxable), cgst: round2(t.cgst), sgst: round2(t.sgst), igst: round2(t.igst),
    cess: round2(t.cess), amount: round2(t.amount), roundOff: round2(total - raw), total,
  }
}

/** Tax on an already-known taxable value (used after a bill discount is shared out). */
export function taxOn(taxable: number, gstRate: number, cessRate: number, mode: TaxMode): LineCalc {
  const rate = mode === 'none' ? 0 : gstRate || 0
  const tax = round2((taxable * rate) / 100)
  const cess = mode === 'none' ? 0 : round2((taxable * (cessRate || 0)) / 100)
  let cgst = 0, sgst = 0, igst = 0
  if (mode === 'inter') igst = tax
  else if (mode === 'intra') { cgst = round2(tax / 2); sgst = round2(tax - cgst) }
  return { taxable: round2(taxable), cgst, sgst, igst, cess, amount: round2(taxable + cgst + sgst + igst + cess) }
}

/**
 * Shares a bill-level discount over the item lines in proportion to their value,
 * so GST is charged on the discounted value. The last line absorbs rounding.
 */
export function shareDiscount(values: number[], discount: number): number[] {
  const total = values.reduce((a, b) => a + b, 0)
  if (!discount || total <= 0) return values.map(() => 0)
  const d = Math.min(discount, total)
  const shares = values.map((v) => round2((v / total) * d))
  const diff = round2(d - shares.reduce((a, b) => a + b, 0))
  const last = values.length - 1 - [...values].reverse().findIndex((v) => v > 0)
  if (last >= 0 && last < shares.length) shares[last] = round2(shares[last] + diff)
  return shares
}
