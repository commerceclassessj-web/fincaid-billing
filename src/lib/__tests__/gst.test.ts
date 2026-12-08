import { describe, expect, it } from 'vitest'
import { amountInWords, checkGstin, fyOf } from '../gst'
import { calcLine, sumLines } from '../tax'

describe('GSTIN check', () => {
  it('accepts a valid GSTIN and reads state and PAN', () => {
    const r = checkGstin('27AAPFU0939F1ZV')
    expect(r.ok).toBe(true)
    expect(r.stateCode).toBe('27')
    expect(r.pan).toBe('AAPFU0939F')
  })
  it('rejects a wrong check digit', () => {
    expect(checkGstin('27AAPFU0939F1ZX').ok).toBe(false)
  })
  it('rejects bad length and format', () => {
    expect(checkGstin('27AAPFU0939').ok).toBe(false)
    expect(checkGstin('99AAPFU0939F1ZV').ok).toBe(false)
  })
})

describe('tax calculation', () => {
  const line = (qty: number, rate: number, gst: number, incl = false) =>
    ({ qty, rate, discountPct: 0, gstRate: gst, cessRate: 0, priceInclTax: incl })

  it('splits CGST and SGST for intra-state and rounds off', () => {
    const lines = [line(2, 1850, 5), line(1, 2100, 5), line(12, 145, 18)].map((l) => calcLine(l, 'intra'))
    const t = sumLines(lines)
    expect(t.taxable).toBe(7540)
    expect(t.cgst).toBe(301.6)
    expect(t.sgst).toBe(301.6)
    expect(t.total).toBe(8143)
    expect(t.roundOff).toBe(-0.2)
  })
  it('uses IGST for inter-state', () => {
    const c = calcLine(line(1, 1000, 18), 'inter')
    expect(c.igst).toBe(180)
    expect(c.cgst).toBe(0)
  })
  it('backs out tax from tax-inclusive price', () => {
    const c = calcLine(line(1, 1180, 18, true), 'intra')
    expect(c.taxable).toBe(1000)
    expect(c.amount).toBe(1180)
  })
  it('charges no tax in composition mode', () => {
    expect(calcLine(line(1, 500, 18), 'none').amount).toBe(500)
  })
})

describe('words and FY', () => {
  it('writes Indian amounts', () => {
    expect(amountInWords(8143)).toBe('Rupees Eight Thousand One Hundred Forty Three Only')
    expect(amountInWords(12345678.5)).toBe('Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Fifty Paise Only')
  })
  it('finds financial year', () => {
    expect(fyOf('2026-12-07').label).toBe('26-27')
    expect(fyOf('2027-03-31').label).toBe('26-27')
    expect(fyOf('2027-04-01').label).toBe('27-28')
  })
})

import { shareDiscount, taxOn } from '../tax'
describe('bill discount', () => {
  it('shares discount pro-rata and exactly', () => {
    const s = shareDiscount([3700, 2100, 1740], 100)
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6)
    expect(s[0]).toBe(49.07)
  })
  it('taxes a charge', () => {
    expect(taxOn(500, 18, 0, 'intra')).toMatchObject({ cgst: 45, sgst: 45, amount: 590 })
    expect(taxOn(500, 18, 0, 'none').amount).toBe(500)
  })
})
