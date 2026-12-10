import { fyOf } from './gst'

export interface Series {
  id: string
  name: string
  format: string        // tokens: {FY} 2026-27, {FY2} 26-27, {YYYY}, {MON} DEC, {MM} 12, {SEQ}
  padding: number
  reset: 'fy' | 'month'
}

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

export const FORMAT_PRESETS: { format: string; reset: Series['reset']; label: string }[] = [
  { format: '{FY}/{MON}/{SEQ}', reset: 'month', label: 'Year / Month / No.' },
  { format: '{FY2}/{MON}/{SEQ}', reset: 'month', label: 'Short year / Month / No.' },
  { format: 'INV/{FY2}/{SEQ}', reset: 'fy', label: 'Prefix / Year / No.' },
  { format: '{FY2}/{SEQ}', reset: 'fy', label: 'Year / No.' },
  { format: '{SEQ}', reset: 'fy', label: 'Number only (restarts every 1 April)' },
]

function parts(dateIso: string) {
  const [y, m] = dateIso.split('-').map(Number)
  const fy = fyOf(dateIso)
  return { y, m, fyFull: `${fy.start}-${String((fy.start + 1) % 100).padStart(2, '0')}`, fyShort: fy.label }
}

export function periodKey(s: Pick<Series, 'reset'>, dateIso: string) {
  const p = parts(dateIso)
  return s.reset === 'month' ? `${p.y}-${String(p.m).padStart(2, '0')}` : p.fyShort
}

/** Fixed text before and after the serial, for this date. */
export function splitFormat(s: Pick<Series, 'format'>, dateIso: string): { before: string; after: string } {
  const p = parts(dateIso)
  const fill = (t: string) => t.replace(/\{FY\}/g, p.fyFull).replace(/\{FY2\}/g, p.fyShort).replace(/\{YYYY\}/g, String(p.y))
    .replace(/\{MON\}/g, MON[p.m - 1]).replace(/\{MM\}/g, String(p.m).padStart(2, '0'))
  const [b, a = ''] = s.format.split('{SEQ}')
  return { before: fill(b), after: fill(a) }
}

export function renderNumber(s: Pick<Series, 'format' | 'padding'>, dateIso: string, seq: number) {
  const { before, after } = splitFormat(s, dateIso)
  return `${before}${String(seq).padStart(s.padding, '0')}${after}`
}

export function validateFormat(format: string, padding: number, maxLen = 16): string | null {
  if (!format.includes('{SEQ}')) return 'Format must include {SEQ} for the running number'
  if ((format.match(/\{SEQ\}/g) ?? []).length > 1) return 'Use {SEQ} only once'
  const sample = renderNumber({ format, padding }, '2026-12-31', 1)
  if (!/^[A-Za-z0-9/-]+$/.test(sample)) return 'Only letters, digits, / and - are allowed by GST'
  if (sample.length > maxLen) return `Too long: ${sample.length} characters, GST allows ${maxLen}`
  return null
}

const ACCT_PREFIX: Record<string, string> = { receipt: 'RV', payment: 'PV', journal: 'JV', contra: 'CV', stock_journal: 'SJ', stock_audit: 'PS' }

export const defaultSeries = (type: string): Series =>
  type === 'sale' ? { id: 'main', name: 'Main', format: '{FY}/{MON}/{SEQ}', padding: 4, reset: 'month' }
    : type === 'purchase' ? { id: 'main', name: 'Main', format: 'P/{FY2}/{SEQ}', padding: 4, reset: 'fy' }
      : type === 'sale_return' ? { id: 'main', name: 'Main', format: 'CN/{FY2}/{SEQ}', padding: 3, reset: 'fy' }
        : type === 'purchase_return' ? { id: 'main', name: 'Main', format: 'DN/{FY2}/{SEQ}', padding: 3, reset: 'fy' }
          : type === 'quotation' ? { id: 'main', name: 'Main', format: 'QT/{FY2}/{SEQ}', padding: 3, reset: 'fy' }
            : type === 'proforma' ? { id: 'main', name: 'Main', format: 'PI/{FY2}/{SEQ}', padding: 3, reset: 'fy' }
              : ACCT_PREFIX[type] ? { id: 'main', name: 'Main', format: `${ACCT_PREFIX[type]}/{FY2}/{SEQ}`, padding: 4, reset: 'fy' }
              : { id: 'main', name: 'Main', format: 'DC/{FY2}/{SEQ}', padding: 3, reset: 'fy' }
