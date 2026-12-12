import { describe, expect, it } from 'vitest'
import { linesFor } from '../../db/bulkB2c'
import { computeDraft } from '../../db/repo'
import { defaultProfile } from '../../db/defaults'
import type { Item } from '../../db/types'

const item = (id: number, name: string, price: number, gst: number, unit = 'PCS'): Item => ({ id, name, kind: 'goods', hsn: '1006', unit, gst_rate: gst, cess_rate: 0, sale_price: price, purchase_price: 0, mrp: null, price_incl_tax: 0, opening_stock: 0, low_stock: 0, track_stock: 1, active: 1 })

describe('bulk B2C', () => {
  it('splits a day total over items and hits the amount exactly', () => {
    const p = { ...defaultProfile(), stateCode: '08', gstType: 'regular' as const }
    for (const amt of [1234, 999.5, 50]) {
      const lines = linesFor(amt, [{ item: item(1, 'Rice', 90, 5), share: 60 }, { item: item(2, 'Oil', 150, 5, 'LTR'), share: 40 }])
      const d = computeDraft(p, { type: 'sale', place_of_supply: '08', lines, bill_discount: 0, bill_discount_pct: 0 })
      expect(Math.abs(d.totals.total - Math.round(amt))).toBeLessThanOrEqual(0.01)
    }
  })
})
