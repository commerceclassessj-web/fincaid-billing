import * as ed from '@noble/ed25519'

/*
 * Offline licence keys.
 * Payload (21 bytes): ver, kind (1 main / 2 add-on firms), device id (12 chars), issued day, expiry day (0xFFFF = lifetime), firms, serial.
 * Key = Crockford base32 of payload + Ed25519 signature (64 bytes), shown in groups of 5.
 */

export interface LicenceKey { kind: 'main' | 'addon'; deviceId: string; issued: string; expiry: string | null; firms: number; serial: number; raw: string }

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const EPOCH = Date.UTC(2025, 0, 1)
const dayNo = (iso: string) => Math.round((Date.parse(iso + 'T00:00:00Z') - EPOCH) / 86400000)
const dayIso = (n: number) => new Date(EPOCH + n * 86400000).toISOString().slice(0, 10)
export const cleanDeviceId = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

function toB32(bytes: Uint8Array) {
  let bits = 0, val = 0, out = ''
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5 } }
  if (bits) out += B32[(val << (5 - bits)) & 31]
  return out
}
function fromB32(s: string) {
  const out: number[] = []
  let bits = 0, val = 0
  for (const ch of s) {
    const i = B32.indexOf(ch === 'O' ? '0' : ch === 'I' || ch === 'L' ? '1' : ch)
    if (i < 0) throw new Error('Bad character in key')
    val = (val << 5) | i; bits += 5
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8 }
  }
  return new Uint8Array(out)
}
const group = (s: string) => s.match(/.{1,5}/g)!.join('-')
export const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('')
export const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((h) => parseInt(h, 16)))

function payload(k: Omit<LicenceKey, 'raw'>) {
  const id = cleanDeviceId(k.deviceId)
  if (id.length !== 12) throw new Error('Device ID must have 12 letters/digits')
  const p = new Uint8Array(21)
  p[0] = 1; p[1] = k.kind === 'main' ? 1 : 2
  for (let i = 0; i < 12; i++) p[2 + i] = id.charCodeAt(i)
  const iss = dayNo(k.issued), exp = k.expiry ? dayNo(k.expiry) : 0xffff
  p[14] = iss >> 8; p[15] = iss & 255; p[16] = exp >> 8; p[17] = exp & 255
  p[18] = k.firms; p[19] = k.serial >> 8; p[20] = k.serial & 255
  return p
}

export async function makeKey(k: Omit<LicenceKey, 'raw'>, secretHex: string) {
  const p = payload(k)
  const sig = await ed.signAsync(p, unhex(secretHex))
  const all = new Uint8Array(85); all.set(p); all.set(sig, 21)
  return group(toB32(all))
}

/** Reads and checks a key. Throws with a reason the user can read. */
export async function readKey(text: string, publicKeys: string[]): Promise<LicenceKey> {
  const s = text.toUpperCase().replace(/[^0-9A-Z]/g, '')
  const all = fromB32(s)
  if (all.length < 85) throw new Error('Key is incomplete; copy the whole key')
  const p = all.slice(0, 21), sig = all.slice(21, 85)
  if (p[0] !== 1) throw new Error('Key version not supported; update the app')
  let ok = false
  for (const pk of publicKeys) if (await ed.verifyAsync(sig, p, unhex(pk)).catch(() => false)) { ok = true; break }
  if (!ok) throw new Error('This key is not valid')
  const deviceId = String.fromCharCode(...p.slice(2, 14))
  const exp = (p[16] << 8) | p[17]
  return {
    kind: p[1] === 1 ? 'main' : 'addon', deviceId, issued: dayIso((p[14] << 8) | p[15]), expiry: exp === 0xffff ? null : dayIso(exp),
    firms: p[18], serial: (p[19] << 8) | p[20], raw: group(s.slice(0, 136)),
  }
}

export async function newSigningKey() {
  const sk = ed.utils.randomSecretKey()
  return { secret: hex(sk), public: hex(await ed.getPublicKeyAsync(sk)) }
}
export const publicOf = async (secretHex: string) => hex(await ed.getPublicKeyAsync(unhex(secretHex)))

export interface LicenceState { status: 'trial' | 'expired' | 'licensed' | 'lapsed'; daysLeft: number; expiry: string | null; watermark: string | null; maxFirms: number; plan: string }

/** Combines trial and stored keys into the current licence. */
export function licenceState(keys: LicenceKey[], deviceId: string, firstRun: string, today: string, trialDays: number, trialFirms: number): LicenceState {
  const mine = keys.filter((k) => cleanDeviceId(k.deviceId) === cleanDeviceId(deviceId))
  const live = (k: LicenceKey) => !k.expiry || k.expiry >= today
  const mains = mine.filter((k) => k.kind === 'main').sort((a, b) => (b.expiry ?? '9999') .localeCompare(a.expiry ?? '9999'))
  const best = mains[0]
  const days = (to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(today)) / 86400000) + 1)
  if (best && live(best)) {
    const extra = mine.filter((k) => k.kind === 'addon' && live(k)).reduce((a, k) => a + k.firms, 0)
    return { status: 'licensed', daysLeft: best.expiry ? days(best.expiry) : 99999, expiry: best.expiry, watermark: null, maxFirms: best.firms + extra, plan: best.expiry ? 'Subscription' : 'Lifetime' }
  }
  if (best) return { status: 'lapsed', daysLeft: 0, expiry: best.expiry, watermark: 'LICENCE EXPIRED', maxFirms: best.firms, plan: 'Expired' }
  const used = Math.floor((Date.parse(today) - Date.parse(firstRun.slice(0, 10))) / 86400000)
  const left = Math.max(0, trialDays - used)
  return left > 0
    ? { status: 'trial', daysLeft: left, expiry: null, watermark: 'TRIAL PERIOD', maxFirms: trialFirms, plan: 'Trial' }
    : { status: 'expired', daysLeft: 0, expiry: null, watermark: 'LICENCE EXPIRED', maxFirms: trialFirms, plan: 'Trial over' }
}
