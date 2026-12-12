import { kv } from './kv'

/*
 * Government portal login (e-way bill / e-invoice), kept only on this phone.
 * Encrypted with AES-GCM using a key the browser engine keeps as non-extractable,
 * so the password is never stored as plain text and never leaves the device.
 */

export interface PortalLogin { user: string; pass: string }
export interface PortalLogins { ewb?: PortalLogin; einv?: PortalLogin }

async function deviceKey(): Promise<CryptoKey> {
  const k = await kv.get<CryptoKey>('portalkey')
  if (k) return k
  const nk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  await kv.set('portalkey', nk)
  return nk
}

export async function savePortalLogins(firmId: string, l: PortalLogins) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deviceKey(), new TextEncoder().encode(JSON.stringify(l))))
  await kv.set(`portal:${firmId}`, { iv, ct })
}

export async function loadPortalLogins(firmId: string): Promise<PortalLogins> {
  const rec = await kv.get<{ iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer> }>(`portal:${firmId}`)
  if (!rec) return {}
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, await deviceKey(), rec.ct)
    return JSON.parse(new TextDecoder().decode(pt)) as PortalLogins
  } catch { return {} }
}

export const clearPortalLogins = (firmId: string) => kv.del(`portal:${firmId}`)
