import type { FirmProfile, InvoiceSettings, PartySnapshot, Voucher, VoucherLine } from '../db/types'
import { VOUCHER_LABEL } from '../db/types'
import { round2 } from '../lib/gst'

export interface DocData {
  profile: FirmProfile
  settings: InvoiceSettings
  voucher: Voucher
  lines: VoucherLine[]
  party: PartySnapshot
  prevBalance: number
  watermark: string | null
  copyLabel: string
  upiQr: string | null
  einv?: { irn?: string; ackNo?: string; ackDt?: string; ewbNo?: string; ewbDt?: string; qr: string | null } | null
}

export const isUnreg = (d: DocData) => d.profile.gstType === 'unregistered'
export const itemLines = (d: DocData) => d.lines.filter((l) => (l.kind ?? 'item') === 'item')
export const chargeLines = (d: DocData) => d.lines.filter((l) => l.kind === 'charge')
/** Reverse charge line is printed only for regular GST firms. */
export const showRc = (d: DocData) => d.profile.gstType === 'regular'

export function docTitle(d: DocData): string {
  const v = d.voucher
  if (isUnreg(d) && (v.type === 'sale' || v.type === 'proforma')) return v.type === 'sale' ? 'Invoice' : 'Proforma Invoice'
  if (v.type === 'sale' && v.tax_mode === 'none') return 'Bill of Supply'
  return VOUCHER_LABEL[v.type]
}

/** HSN and rate-wise tax summary for the bottom of A4 invoices. */
export function hsnSummary(lines: VoucherLine[]) {
  const m = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>()
  for (const l of lines) {
    const k = `${l.hsn}|${l.gst_rate}`
    const e = m.get(k) ?? { hsn: l.hsn ?? '', rate: l.gst_rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 }
    e.taxable = round2(e.taxable + l.taxable); e.cgst = round2(e.cgst + l.cgst); e.sgst = round2(e.sgst + l.sgst); e.igst = round2(e.igst + l.igst)
    m.set(k, e)
  }
  return [...m.values()]
}

export const extraFields = (v: Voucher): [string, string][] => {
  try { return Object.entries(JSON.parse(v.extra ?? '{}') as Record<string, string>).filter(([, x]) => x) } catch { return [] }
}

export const upiLink = (upi: string, name: string, amount: number, note: string) =>
  `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`
