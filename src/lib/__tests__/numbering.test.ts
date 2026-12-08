import { describe, expect, it } from 'vitest'
import { periodKey, renderNumber, validateFormat } from '../numbering'

describe('numbering', () => {
  it('renders the default year/month format within 16 characters', () => {
    const n = renderNumber({ format: '{FY}/{MON}/{SEQ}', padding: 4 }, '2026-12-08', 1)
    expect(n).toBe('2026-27/DEC/0001')
    expect(n.length).toBe(16)
    expect(renderNumber({ format: '{FY}/{MON}/{SEQ}', padding: 4 }, '2027-02-01', 12)).toBe('2026-27/FEB/0012')
  })
  it('makes period keys', () => {
    expect(periodKey({ reset: 'month' }, '2026-12-08')).toBe('2026-12')
    expect(periodKey({ reset: 'fy' }, '2027-03-31')).toBe('26-27')
  })
  it('validates formats', () => {
    expect(validateFormat('{FY}/{MON}/{SEQ}', 4)).toBeNull()
    expect(validateFormat('ABC/{FY}/{MON}/{SEQ}', 4)).toMatch(/Too long/)
    expect(validateFormat('{FY}', 4)).toMatch(/SEQ/)
    expect(validateFormat('A B/{SEQ}', 3)).toMatch(/allowed/)
  })
})
