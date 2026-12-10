import { describe, expect, it } from 'vitest'
import { parseDetails } from '../gstPortal'

describe('GST portal reply', () => {
  it('maps the portal fields', () => {
    const d = parseDetails({
      gstin: '08AAPFU0939F1ZV', lgnm: 'SHREE GANESH TRADING CO', tradeNam: 'SHREE GANESH TRADERS', sts: 'Active', dty: 'Regular',
      ctb: 'Partnership', rgdt: '01/07/2017',
      pradr: { addr: { bno: '22', st: 'Kishanpole Bazar', loc: 'NA', city: '', dst: 'Jaipur', pncd: '302001', stcd: 'Rajasthan' } },
    })
    expect(d.tradeName).toBe('SHREE GANESH TRADERS')
    expect(d.address).toBe('22, Kishanpole Bazar')
    expect(d.city).toBe('Jaipur')
    expect(d.pincode).toBe('302001')
    expect(d.stateCode).toBe('08')
  })
  it('accepts a single address string', () => {
    const d = parseDetails({ gstin: '27AAPFU0939F1ZV', lgnm: 'X LTD', pradr: { adr: 'Plot 4, MIDC, Pune, Maharashtra, 411001' } })
    expect(d.address).toContain('MIDC')
    expect(d.tradeName).toBe('X LTD')
  })
})
