import { fyOf, todayIso } from './gst'

export interface Period { from: string; to: string }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function fyPeriod(date = todayIso()): Period {
  const y = fyOf(date).start
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` }
}
export function presets(): { label: string; p: Period }[] {
  const t = todayIso()
  const now = new Date(t + 'T00:00:00')
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1)
  const m1 = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const l0 = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const l1 = new Date(now.getFullYear(), now.getMonth(), 0)
  const fy = fyPeriod(t)
  const lastFy = fyPeriod(`${fyOf(t).start - 1}-06-01`)
  return [
    { label: 'This FY', p: { from: fy.from, to: t < fy.to ? t : fy.to } },
    { label: 'This month', p: { from: iso(m0), to: iso(m1) } },
    { label: 'Last month', p: { from: iso(l0), to: iso(l1) } },
    { label: 'Last FY', p: lastFy },
  ]
}
export const defaultPeriod = () => presets()[0].p
