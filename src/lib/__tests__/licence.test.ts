import { describe, expect, it } from 'vitest'
import { licenceState, makeKey, newSigningKey, readKey } from '../licence'

describe('offline licence keys', () => {
  it('signs, reads and rejects tampered or foreign keys', async () => {
    const a = await newSigningKey()
    const b = await newSigningKey()
    const key = await makeKey({ kind: 'main', deviceId: 'ABCD-EFGH-JKMN', issued: '2026-12-10', expiry: '2027-12-09', firms: 3, serial: 77 }, a.secret)
    const k = await readKey(key.toLowerCase(), [a.public])
    expect(k).toMatchObject({ kind: 'main', deviceId: 'ABCDEFGHJKMN', expiry: '2027-12-09', firms: 3, serial: 77 })
    await expect(readKey(key, [b.public])).rejects.toThrow('not valid')
    const bad = key.slice(0, 10) + (key[10] === 'A' ? 'B' : 'A') + key.slice(11)
    await expect(readKey(bad, [a.public])).rejects.toThrow()
    const life = await readKey(await makeKey({ kind: 'main', deviceId: 'ABCDEFGHJKMN', issued: '2026-12-10', expiry: null, firms: 1, serial: 1 }, a.secret), [a.public])
    expect(life.expiry).toBeNull()
  })
  it('works out trial, licensed, add-on firms and lapse', () => {
    const base = { deviceId: 'ABCDEFGHJKMN', issued: '2026-12-01', serial: 1, raw: '' }
    expect(licenceState([], 'ABCD-EFGH-JKMN', '2026-12-01T00:00:00Z', '2026-12-10', 30, 2)).toMatchObject({ status: 'trial', daysLeft: 21 })
    expect(licenceState([], 'X', '2026-10-01', '2026-12-10', 30, 2).status).toBe('expired')
    const keys = [{ ...base, kind: 'main' as const, expiry: '2027-01-31', firms: 2 }, { ...base, kind: 'addon' as const, expiry: null, firms: 1 }, { ...base, deviceId: 'OTHERDEVICE1', kind: 'addon' as const, expiry: null, firms: 5 }]
    expect(licenceState(keys, 'ABCD-EFGH-JKMN', '2026-12-01', '2027-01-25', 30, 2)).toMatchObject({ status: 'licensed', maxFirms: 3, daysLeft: 7, watermark: null })
    expect(licenceState(keys, 'ABCD-EFGH-JKMN', '2026-12-01', '2027-02-01', 30, 2)).toMatchObject({ status: 'lapsed', watermark: 'LICENCE EXPIRED' })
  })
})
