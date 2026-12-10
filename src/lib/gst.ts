export const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '96': 'Foreign Country', '97': 'Other Territory',
}

export const stateOptions = Object.entries(STATES).map(([code, name]) => ({ code, name }))

export function stateLabel(code?: string | null): string {
  if (!code) return ''
  return `${code} ${STATES[code] ?? ''}`.trim()
}

// GST slabs after 22 Sep 2025, plus older slabs kept for past bills.
export const GST_RATES = [0, 0.25, 3, 5, 18, 40, 12, 28]

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export function gstinCheckDigit(first14: string): string {
  let sum = 0
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i])
    const p = v * (i % 2 === 0 ? 1 : 2)
    sum += Math.floor(p / 36) + (p % 36)
  }
  return CHARS[(36 - (sum % 36)) % 36]
}

export interface GstinCheck {
  ok: boolean
  formatOk: boolean
  checksumOk: boolean
  stateCode?: string
  stateName?: string
  pan?: string
  message: string
}

export function checkGstin(raw: string): GstinCheck {
  const g = raw.trim().toUpperCase()
  if (!g) return { ok: false, formatOk: false, checksumOk: false, message: 'Enter GSTIN' }
  if (g.length !== 15) return { ok: false, formatOk: false, checksumOk: false, message: `GSTIN must be 15 characters (now ${g.length})` }
  const formatOk = GSTIN_RE.test(g)
  const stateCode = g.slice(0, 2)
  const stateName = STATES[stateCode]
  if (!formatOk || !stateName) {
    return { ok: false, formatOk: false, checksumOk: false, message: stateName ? 'GSTIN format is wrong' : 'Unknown state code' }
  }
  const checksumOk = gstinCheckDigit(g.slice(0, 14)) === g[14]
  return {
    ok: checksumOk, formatOk, checksumOk, stateCode, stateName, pan: g.slice(2, 12),
    message: checksumOk ? 'GSTIN is valid' : 'Check digit does not match; please re-check GSTIN',
  }
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const fmt = (n: number) => inr.format(n || 0)
export const money = (n: number) => `₹ ${fmt(n)}`

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function twoDigits(n: number): string {
  if (n < 20) return ONES[n]
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`
}
function threeDigits(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  return [h ? `${ONES[h]} Hundred` : '', r ? twoDigits(r) : ''].filter(Boolean).join(' ')
}

/** Indian numbering system: crore, lakh, thousand. */
export function numberToWords(num: number): string {
  let n = Math.floor(Math.abs(num))
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10000000); n %= 10000000
  const lakh = Math.floor(n / 100000); n %= 100000
  const thousand = Math.floor(n / 1000); n %= 1000
  if (crore) parts.push(`${numberToWords(crore)} Crore`)
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`)
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`)
  if (n) parts.push(threeDigits(n))
  return parts.join(' ')
}

export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount))
  const paise = Math.round((Math.abs(amount) - rupees) * 100)
  let s = `Rupees ${numberToWords(rupees)}`
  if (paise) s += ` and ${twoDigits(paise)} Paise`
  return `${s} Only`
}

/** Financial year label like 26-27 for a date in Apr 2026 - Mar 2027. */
export function fyOf(dateIso: string): { start: number; label: string } {
  const d = new Date(dateIso + 'T00:00:00')
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1
  return { start: y, label: `${String(y % 100).padStart(2, '0')}-${String((y + 1) % 100).padStart(2, '0')}` }
}

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const fmtDate = (iso: string) => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}-${m}-${y}`
}

export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
