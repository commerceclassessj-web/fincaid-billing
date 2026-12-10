import type { FirmProfile, InvoiceSettings } from './types'

export const defaultProfile = (): FirmProfile => ({
  name: '', legalName: '', gstin: '', gstType: 'regular', stateCode: '', address: '', city: '', pincode: '',
  phone: '', email: '', pan: '', hsnDigits: 4, businessType: 'goods', trackStock: true, showReverseCharge: false, mode: 'billing', logo: '', signature: '',
  bank: { bankName: '', account: '', ifsc: '', branch: '', upi: '' },
  terms: '1. Goods once sold will not be taken back.\n2. Interest @18% p.a. will be charged if not paid within due date.\n3. Subject to local jurisdiction.',
})

export const defaultInvoiceSettings = (): InvoiceSettings => ({
  template: 'classic',
  color: '#4338CA',
  show: { bank: true, upi: true, terms: true, hsn: true, discount: true, mrp: false, prevBalance: false, copyLabel: true, signature: true, logo: true },
  customFields: ['Vehicle No'],
})

