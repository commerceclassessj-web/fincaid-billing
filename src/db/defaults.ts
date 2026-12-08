import type { FirmProfile, InvoiceSettings, Numbering } from './types'

export const defaultProfile = (): FirmProfile => ({
  name: '', legalName: '', gstin: '', gstType: 'regular', stateCode: '', address: '', city: '', pincode: '',
  phone: '', email: '', pan: '', hsnDigits: 4, businessType: 'goods', trackStock: true, logo: '', signature: '',
  bank: { bankName: '', account: '', ifsc: '', branch: '', upi: '' },
  terms: '1. Goods once sold will not be taken back.\n2. Interest @18% p.a. will be charged if not paid within due date.\n3. Subject to local jurisdiction.',
})

export const defaultInvoiceSettings = (): InvoiceSettings => ({
  template: 'classic',
  color: '#4338CA',
  show: { bank: true, upi: true, terms: true, hsn: true, discount: true, mrp: false, prevBalance: false, copyLabel: true, signature: true, logo: true },
  customFields: ['Vehicle No'],
})

export const defaultNumbering = (prefix = 'INV'): Numbering => ({
  sale: { prefix: `${prefix}/{FY}/`, padding: 4 },
  purchase: { prefix: 'PUR/{FY}/', padding: 4 },
  sale_return: { prefix: 'CN/{FY}/', padding: 3 },
  purchase_return: { prefix: 'DN/{FY}/', padding: 3 },
  quotation: { prefix: 'QT/{FY}/', padding: 3 },
  proforma: { prefix: 'PI/{FY}/', padding: 3 },
  challan: { prefix: 'DC/{FY}/', padding: 3 },
})
