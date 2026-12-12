import type { LayoutBlock } from '../templates/layout'
export type GstType = 'regular' | 'composition' | 'unregistered'
export type TemplateId = 'classic' | 'modern' | 'minimal' | 'compact' | 'thermal3' | 'thermal2'
export type VoucherType = 'sale' | 'purchase' | 'sale_return' | 'purchase_return' | 'quotation' | 'proforma' | 'challan'
  | 'receipt' | 'payment' | 'journal' | 'contra' | 'stock_journal' | 'stock_audit'

export interface BankDetails { bankName: string; account: string; ifsc: string; branch: string; upi: string }

export interface FirmProfile {
  name: string
  legalName: string
  gstin: string
  gstType: GstType
  stateCode: string
  address: string
  city: string
  pincode: string
  phone: string
  email: string
  pan: string
  hsnDigits: 4 | 6
  businessType: 'goods' | 'services' | 'both'
  trackStock: boolean
  showReverseCharge: boolean
  einvoice?: boolean   // e-invoicing (IRN) applies
  features?: { batch?: boolean; barcode?: boolean; altUnit?: boolean }   // optional item features, off by default
  mode: 'billing' | 'full'   // billing = simple invoicing + stock; full = complete accounting
  logo: string       // data URL
  signature: string  // data URL
  bank: BankDetails
  terms: string
}

export interface InvoiceSettings {
  template: TemplateId
  color: string
  show: {
    bank: boolean; upi: boolean; terms: boolean; hsn: boolean; discount: boolean
    mrp: boolean; prevBalance: boolean; copyLabel: boolean; signature: boolean; logo: boolean
  }
  customFields: string[]   // e.g. Vehicle No, Transporter, PO No
  layout?: LayoutBlock[]   // A4 Classic block order and widths
}

export interface NumberingRule { prefix: string; padding: number }
export type Numbering = Partial<Record<VoucherType, NumberingRule>>

export interface Party {
  id: number
  name: string
  kind: 'customer' | 'supplier' | 'both'
  reg_type: 'regular' | 'composition' | 'unregistered' | 'sez' | 'overseas'
  gstin: string | null
  legal_name: string | null
  state_code: string | null
  address: string | null
  city: string | null
  pincode: string | null
  phone: string | null
  email: string | null
  pan: string | null
  opening_balance: number
  credit_days: number
  active: number
}

export interface Item {
  id: number
  name: string
  kind: 'goods' | 'service'
  hsn: string | null
  unit: string
  gst_rate: number
  cess_rate: number
  sale_price: number
  purchase_price: number
  mrp: number | null
  price_incl_tax: number
  opening_stock: number
  low_stock: number
  track_stock: number
  active: number
  barcode?: string | null
  alt_unit?: string | null
  alt_factor?: number | null
}

export interface VoucherLine {
  id?: number
  kind: 'item' | 'charge'
  item_id: number | null
  mrp: number | null
  gross: number
  source_line_id?: number | null
  description: string
  hsn: string
  unit: string
  qty: number
  rate: number
  discount_pct: number
  price_incl_tax: number
  gst_rate: number
  cess_rate: number
  taxable: number
  cgst: number
  sgst: number
  igst: number
  cess: number
  amount: number
  batch_no?: string | null
  expiry?: string | null
  unit_factor?: number
}

export interface Voucher {
  id: number
  type: VoucherType
  number: string
  seq: number | null
  fy: string
  date: string
  party_id: number | null
  party_snapshot: string | null
  place_of_supply: string | null
  reverse_charge: number
  tax_mode: 'intra' | 'inter' | 'none'
  status: 'active' | 'cancelled'
  taxable: number
  cgst: number
  sgst: number
  igst: number
  cess: number
  round_off: number
  total: number
  paid: number
  payment_mode: string | null
  ref_no: string | null
  ref_date: string | null
  notes: string | null
  extra: string | null
  series: string
  period: string | null
  bill_discount: number
  bill_discount_pct: number
  due_date: string | null
  source_id: number | null
  einv?: string | null
}

export interface EinvInfo {
  irn?: string; ackNo?: string; ackDt?: string; signedQr?: string
  ewbNo?: string; ewbDt?: string; ewbValid?: string
  transport?: TransportInfo
}
export interface TransportInfo { mode: '1' | '2' | '3' | '4'; vehicleNo: string; distance: number; transporterId: string; transporterName: string; docNo: string; docDate: string }

export interface PartySnapshot {
  name: string; gstin: string; address: string; state_code: string; phone: string; reg_type: string
  ship_name?: string; ship_address?: string
}

export const VOUCHER_LABEL: Record<VoucherType, string> = {
  sale: 'Tax Invoice',
  purchase: 'Purchase Bill',
  sale_return: 'Credit Note',
  purchase_return: 'Debit Note',
  quotation: 'Quotation',
  proforma: 'Proforma Invoice',
  challan: 'Delivery Challan',
  receipt: 'Receipt',
  payment: 'Payment',
  journal: 'Journal',
  contra: 'Contra',
  stock_journal: 'Stock Transfer',
  stock_audit: 'Physical Stock',
}

export const UNITS = ['PCS', 'NOS', 'KGS', 'GMS', 'LTR', 'MTR', 'BOX', 'BAG', 'TIN', 'PKT', 'DOZ', 'SET', 'PAC', 'BTL', 'QTL', 'TON', 'SQF', 'SQM', 'HRS', 'OTH']
