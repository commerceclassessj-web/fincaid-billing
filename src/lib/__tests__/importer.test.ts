import { describe, expect, it } from 'vitest'
import { BILL_HEAD, ITEM_HEAD, PARTY_HEAD, SAMPLES, parseBills, parseItems, parseParties, toIsoDate } from '../../db/importer'

describe('Excel import parsing', () => {
  it('reads the sample files', () => {
    const p = parseParties([PARTY_HEAD, ...SAMPLES.parties, ['', ''], ['Bad', 'Customer', '08AAAAA0000A1Z0']])
    expect(p.ok.map((x) => [x.data.name, x.data.kind, x.data.opening_balance, x.data.state_code])).toEqual([['Mahaveer Kirana', 'customer', 12000, '08'], ['Ravi Traders', 'supplier', -5000, '08']])
    expect(p.errors[0].msg).toMatch(/not valid/)
    const it2 = parseItems([ITEM_HEAD, ...SAMPLES.items, ['X', 'Goods', '', '', 7]])
    expect(it2.ok[1].data).toMatchObject({ kind: 'service', track_stock: 0, opening_stock: 0, gst_rate: 18 })
    expect(it2.errors[0].msg).toMatch(/7%/)
    const b = parseBills([BILL_HEAD, ...SAMPLES.bills])
    expect(b.ok).toHaveLength(1)
    expect(b.ok[0].data).toMatchObject({ type: 'sale', number: 'OLD/101', date: '2026-11-05', paid: 4200 })
    expect(b.ok[0].data.lines).toHaveLength(2)
  })
  it('accepts own column order and other date styles', () => {
    const b = parseBills([['Invoice no', 'Item', 'Qty', 'Rate', 'GST', 'Invoice date'], ['A1', 'Pen', 3, 10, 12, new Date(2026, 10, 7)], ['A2', 'Pen', 1, 10, 12, 46333]])
    expect(b.ok.map((x) => [x.data.type, x.data.number, x.data.date])).toEqual([['sale', 'A1', '2026-11-07'], ['sale', 'A2', '2026-11-07']])
    expect(toIsoDate('5/1/2027')).toBe('2027-01-05')
  })
})
