import { Capacitor, CapacitorHttp } from '@capacitor/core'

/**
 * GSTIN lookup on the public GST portal search (services.gst.gov.in).
 * Works only in the Android app, where requests go through native HTTP and are
 * not blocked by browser CORS rules. The user still types the captcha shown
 * by the portal; nothing else is automated, and no data leaves the phone
 * except the GSTIN sent to the government portal.
 *
 * The portal endpoints are public but undocumented, so they may change.
 */
const BASE = 'https://services.gst.gov.in/services'
const REFERER = `${BASE}/searchtp`

export const portalLookupAvailable = () => Capacitor.isNativePlatform()

export interface GstDetails {
  gstin: string
  legalName: string
  tradeName: string
  status: string        // Active, Cancelled, ...
  taxpayerType: string  // Regular, Composition, ...
  constitution: string
  registeredOn: string
  address: string
  city: string
  pincode: string
  stateCode: string
}

const txt = (v: unknown) => (typeof v === 'string' && v !== 'NA' ? v.trim() : '')

/** Opens a portal session and returns the captcha as a data URL. */
export async function fetchCaptcha(): Promise<string> {
  await CapacitorHttp.get({ url: REFERER, headers: { Accept: 'text/html' } })
  const r = await CapacitorHttp.get({
    url: `${BASE}/captcha?rnd=${Math.random()}`,
    headers: { Accept: 'image/png,image/*;q=0.8,*/*;q=0.5', Referer: REFERER },
    responseType: 'blob',
  })
  const type = String(r.headers['Content-Type'] ?? r.headers['content-type'] ?? 'image/png').split(';')[0]
  if (r.status !== 200 || !type.startsWith('image/') || typeof r.data !== 'string') throw new Error('Could not load the captcha. Check the internet and try again.')
  return `data:${type};base64,${r.data}`
}

/** Sends GSTIN + captcha text in the same session and parses the reply. */
export async function lookupGstin(gstin: string, captcha: string): Promise<GstDetails> {
  const r = await CapacitorHttp.post({
    url: `${BASE}/api/search/taxpayerDetails`,
    headers: {
      Accept: 'application/json, text/plain, */*', 'Content-Type': 'application/json',
      Referer: REFERER, Origin: 'https://services.gst.gov.in', 'X-Requested-With': 'XMLHttpRequest',
    },
    data: { gstin, captcha: captcha.trim() },
  })
  const j = (typeof r.data === 'string' ? safeJson(r.data) : r.data) as Record<string, unknown> | null
  if (!j || !j.gstin) {
    const code = String((j?.errorCode ?? (j?.error as Record<string, unknown> | undefined)?.error_cd) ?? '')
    if (code === 'SWEB_9000') throw new CaptchaWrong()
    throw new Error(code ? `GST portal says ${code}. Try again.` : 'GST portal did not return details. Try again.')
  }
  return parseDetails(j)
}

export class CaptchaWrong extends Error { constructor() { super('Captcha did not match. A new one is loaded, please type again.') } }

const safeJson = (s: string) => { try { return JSON.parse(s) } catch { return null } }

export function parseDetails(j: Record<string, unknown>): GstDetails {
  const pr = (j.pradr ?? {}) as Record<string, unknown>
  const a = ((pr.addr ?? pr) as Record<string, unknown>)
  const parts = [a.flno, a.bno, a.bnm, a.st, a.loc, a.landMark].map(txt).filter(Boolean)
  const gstin = txt(j.gstin)
  return {
    gstin,
    legalName: txt(j.lgnm),
    tradeName: txt(j.tradeNam) || txt(j.lgnm),
    status: txt(j.sts),
    taxpayerType: txt(j.dty),
    constitution: txt(j.ctb),
    registeredOn: txt(j.rgdt),
    address: parts.length ? parts.join(', ') : txt(pr.adr) || txt(a.adr),
    city: txt(a.city) || txt(a.dst),
    pincode: txt(a.pncd),
    stateCode: gstin.slice(0, 2),
  }
}
