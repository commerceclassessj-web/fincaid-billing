import { kv } from './kv'

/* App PIN and backup encryption. Everything stays on the device: PBKDF2-SHA256 + AES-GCM from WebCrypto. */

const enc = new TextEncoder()
const ITER = 150000
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function keyFrom(secret: string, salt: Uint8Array, usage: 'bits' | 'aes') {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, usage === 'bits' ? ['deriveBits'] : ['deriveKey'])
  const algo = { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITER }
  return usage === 'bits'
    ? new Uint8Array(await crypto.subtle.deriveBits(algo, base, 256))
    : crypto.subtle.deriveKey(algo, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/* ---- App lock ---- */
export interface LockInfo { salt: string; hash: string; afterMin: number }
export const getLock = () => kv.get<LockInfo>('applock')
export async function setPin(pin: string, afterMin = 1) {
  const salt = rand(16)
  const hash = (await keyFrom(pin, salt, 'bits')) as Uint8Array
  await kv.set('applock', { salt: b64(salt), hash: b64(hash), afterMin } satisfies LockInfo)
}
export const clearPin = () => kv.del('applock')
export async function checkPin(pin: string, l: LockInfo) {
  const h = (await keyFrom(pin, unb64(l.salt), 'bits')) as Uint8Array
  return b64(h) === l.hash
}

/* ---- Backup encryption: salt(16) | iv(12) | AES-GCM ciphertext ---- */
export async function encryptBytes(data: Uint8Array, password: string) {
  const salt = rand(16), iv = rand(12)
  const key = (await keyFrom(password, salt, 'aes')) as CryptoKey
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, data as BufferSource))
  const out = new Uint8Array(28 + ct.length)
  out.set(salt); out.set(iv, 16); out.set(ct, 28)
  return out
}
export async function decryptBytes(data: Uint8Array, password: string) {
  const key = (await keyFrom(password, data.slice(0, 16), 'aes')) as CryptoKey
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(16, 28) as BufferSource }, key, data.slice(28) as BufferSource))
  } catch { throw new Error('Wrong backup password') }
}
