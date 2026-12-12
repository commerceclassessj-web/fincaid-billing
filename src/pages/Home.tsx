import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FirmSwitcher } from '../components/FirmSwitcher'
import { Icon } from '../components/Icon'
import { initials } from '../components/ui'
import { addDays, fyOf, todayIso } from '../lib/gst'
import { lastManualBackup } from '../lib/autoBackup'
import { useApp, useFirm } from '../state/app'

export const ACTIONS: Record<string, { label: string; to: string; icon: string; bg: string; fg: string; bgD: string; fgD: string; full?: boolean }> = {
  sale: { label: 'New Sale', to: '/voucher/new/sale', icon: 'bill', bg: '#E0E7FF', fg: '#3730A3', bgD: '#312E81', fgD: '#C7D2FE' },
  purchase: { label: 'New Purchase', to: '/voucher/new/purchase', icon: 'cart', bg: '#CCFBF1', fg: '#115E59', bgD: '#134E4A', fgD: '#99F6E4' },
  payin: { label: 'Receipt (Payment In)', to: '/entry/new/receipt', icon: 'in', bg: '#DCFCE7', fg: '#166534', bgD: '#14532D', fgD: '#86EFAC' },
  payout: { label: 'Payment Out', to: '/entry/new/payment', icon: 'out', bg: '#FFEDD5', fg: '#9A3412', bgD: '#431407', fgD: '#FDBA74' },
  journal: { label: 'Journal', to: '/entry/new/journal', icon: 'edit', bg: '#F3E8FF', fg: '#6B21A8', bgD: '#3B0764', fgD: '#E9D5FF', full: true },
  contra: { label: 'Contra (Cash/Bank)', to: '/entry/new/contra', icon: 'wallet', bg: '#E0F2FE', fg: '#075985', bgD: '#082F49', fgD: '#BAE6FD', full: true },
  stockTransfer: { label: 'Stock Transfer', to: '/stock/new/stock_journal', icon: 'box', bg: '#FEF3C7', fg: '#92400E', bgD: '#451A03', fgD: '#FCD34D' },
  stockCount: { label: 'Physical Stock', to: '/stock/new/stock_audit', icon: 'check', bg: '#DCFCE7', fg: '#166534', bgD: '#14532D', fgD: '#86EFAC' },
  reports: { label: 'Reports', to: '/reports', icon: 'glance', bg: '#E0E7FF', fg: '#3730A3', bgD: '#312E81', fgD: '#C7D2FE' },
  ledgers: { label: 'Ledgers', to: '/ledgers', icon: 'receipt', bg: '#F1F5F9', fg: '#334155', bgD: '#1E293B', fgD: '#CBD5E1', full: true },
  party: { label: 'Add Party', to: '/party/new', icon: 'users', bg: '#E0F2FE', fg: '#075985', bgD: '#082F49', fgD: '#BAE6FD' },
  item: { label: 'Add Item', to: '/item/new', icon: 'box', bg: '#FEF9C3', fg: '#854D0E', bgD: '#422006', fgD: '#FDE68A' },
  quote: { label: 'Quotation', to: '/voucher/new/quotation', icon: 'doc', bg: '#F1F5F9', fg: '#334155', bgD: '#1E293B', fgD: '#CBD5E1' },
  saleReturn: { label: 'Sales Return', to: '/voucher/new/sale_return', icon: 'receipt', bg: '#FCE7F3', fg: '#9D174D', bgD: '#500724', fgD: '#FBCFE8' },
  challan: { label: 'Delivery Challan', to: '/voucher/new/challan', icon: 'box', bg: '#ECFCCB', fg: '#3F6212', bgD: '#1A2E05', fgD: '#D9F99D' },
  items: { label: 'Items & Stock', to: '/items', icon: 'box', bg: '#E0E7FF', fg: '#3730A3', bgD: '#312E81', fgD: '#C7D2FE' },
  gst: { label: 'GST Reports', to: '/reports/gst', icon: 'percent', bg: '#FEE2E2', fg: '#991B1B', bgD: '#450A0A', fgD: '#FCA5A5' },
}
export const DEFAULT_CARDS = ['sale', 'purchase', 'payin', 'payout', 'party', 'item', 'reports', 'gst', 'journal', 'ledgers']

export default function Home() {
  const { profile, licence, settings, db } = useFirm()
  const [needBackup, setNeedBackup] = useState(false)
  useEffect(() => {
    const n = db.get<{ c: number }>('SELECT COUNT(*) AS c FROM vouchers')?.c ?? 0
    void lastManualBackup(db.firmId).then((d) => setNeedBackup(n > 0 && (!d || d < addDays(todayIso(), -7))))
  }, [db])
  const { firms } = useApp()
  const [switching, setSwitching] = useState(false)
  const cards = (settings.homeCards ?? DEFAULT_CARDS).filter((k) => ACTIONS[k] && (profile.mode === 'full' || !ACTIONS[k].full))
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <>
      <div className="hero">
        <div className="row between">
          <button className="firm-pill" onClick={() => setSwitching(true)} aria-label="Switch firm">
            <span className="av">{initials(profile.name)}</span>
            <span className="nm">{profile.name}</span>
            {firms.length > 0 && <Icon name="down" size={16} stroke={2.5} />}
          </button>
          <Link to="/search" className="icon-btn" aria-label="Search" style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', borderRadius: '50%' }}><Icon name="search" /></Link>
        </div>
        <h1>{greet}</h1>
        <p>FY 20{fyOf(todayIso()).label} {profile.gstin ? `· GSTIN ${profile.gstin}` : ''}</p>
      </div>
      {needBackup && (
        <Link to="/backup" className="card float row" style={{ padding: '12px 14px' }}>
          <span style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--info-bg)', color: 'var(--info)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name="backup" size={18} /></span>
          <div className="grow small" style={{ lineHeight: 1.35 }}><b>Keep a backup copy</b><br /><span className="muted">No backup file saved in the last 7 days</span></div>
          <span className="link small">Back up</span>
        </Link>
      )}
      {licence.status === 'licensed' && licence.daysLeft <= 7 && (
        <Link to="/licence" className="card float row" style={{ padding: '12px 14px' }}>
          <span style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--warn-bg)', color: 'var(--warn)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name="clock" size={18} /></span>
          <div className="grow small" style={{ lineHeight: 1.35 }}><b>Licence ends in {licence.daysLeft} day{licence.daysLeft === 1 ? '' : 's'}</b><br /><span className="muted">Renew now to avoid the watermark</span></div>
          <span className="link small">Renew</span>
        </Link>
      )}
      {licence.status !== 'licensed' && (
        <Link to="/licence" className="card float row" style={{ padding: '12px 14px' }}>
          <span style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--warn-bg)', color: 'var(--warn)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name="clock" size={18} /></span>
          <div className="grow small" style={{ lineHeight: 1.35 }}>
            <b>{licence.status === 'trial' ? 'Trial period' : 'Licence expired'}:</b> {licence.status === 'trial' ? `${licence.daysLeft} days left` : 'renew to remove watermark'}<br />
            <span className="muted">Documents carry a watermark</span>
          </div>
          <span className="link small">Get key</span>
        </Link>
      )}
      <div className="page" style={{ paddingTop: 20 }}>
        <div className="section-title"><h2>Quick actions</h2><Link to="/settings/home" className="link small">Edit cards</Link></div>
        <div className="grid2 wide4">
          {cards.map((k) => {
            const a = ACTIONS[k]
            return (
              <Link key={k} to={a.to} className="action" style={{ background: settings.dark ? a.bgD : a.bg, color: settings.dark ? a.fgD : a.fg }}>
                <span className="glyph"><Icon name={a.icon} size={22} /></span>
                <span style={{ marginTop: 10 }}>{a.label}</span>
              </Link>
            )
          })}
        </div>
      </div>
      <Link to="/voucher/new/sale" className="fab" aria-label="New sale"><Icon name="plus" size={26} stroke={2.5} /></Link>
      {switching && <FirmSwitcher onClose={() => setSwitching(false)} />}
    </>
  )
}
