import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand'
import { Icon } from '../components/Icon'
import { useFirm } from '../state/app'

const GROUPS: { title: string; rows: { to: string; icon: string; label: string; sub: string; full?: boolean }[] }[] = [
  { title: 'Accounts and reports', rows: [
    { to: '/reports', icon: 'glance', label: 'Reports', sub: 'GST, stock, outstanding, P&L, balance sheet' },
    { to: '/ledgers', icon: 'receipt', label: 'Ledgers', sub: 'Cash, bank, expenses, capital, loans', full: true },
    { to: '/entry/new/journal', icon: 'edit', label: 'Journal entry', sub: 'Adjustments without cash or bank', full: true },
    { to: '/entry/new/contra', icon: 'wallet', label: 'Contra entry', sub: 'Cash deposit or withdrawal, bank to bank', full: true },
    { to: '/stock/new/stock_journal', icon: 'box', label: 'Stock transfer', sub: 'Repack or convert one item into another' },
    { to: '/stock/new/stock_audit', icon: 'check', label: 'Physical stock count', sub: 'Match stock with an actual count on one screen' },
  ] },
  { title: 'Business', rows: [
    { to: '/items', icon: 'box', label: 'Items and stock', sub: 'Products, services, stock levels' },
    { to: '/firms', icon: 'users', label: 'Firms', sub: 'Switch, add or archive firms' },
    { to: '/settings/firm', icon: 'edit', label: 'Firm profile', sub: 'Name, GSTIN, address, bank, logo' },
    { to: '/bulk-b2c', icon: 'bill', label: 'Month-end B2C bills', sub: 'Bills for each day’s small cash/UPI sales in one go' },
    { to: '/missing', icon: 'receipt', label: 'Skipped invoice numbers', sub: 'Numbers reserved for later entry' },
  ] },
  { title: 'Settings', rows: [
    { to: '/settings/invoice', icon: 'doc', label: 'Invoice design', sub: 'Template, colour, what to show' },
    { to: '/settings/portal', icon: 'key', label: 'E-way bill / e-invoice portal login', sub: 'Generate on the portal from inside the app' },
    { to: '/settings/numbering', icon: 'bill', label: 'Invoice numbering', sub: 'Prefix for each document type' },
    { to: '/settings/appearance', icon: 'gear', label: 'Appearance', sub: 'Theme colour, dark mode, text size' },
    { to: '/settings/home', icon: 'home', label: 'Home cards', sub: 'Choose and order quick actions' },
  ] },
  { title: 'Data and licence', rows: [
    { to: '/data', icon: 'doc', label: 'Excel import and export', sub: 'Bring in parties, items and old bills; export lists' },
    { to: '/backup', icon: 'backup', label: 'Backup and restore', sub: 'Save or restore your data file' },
    { to: '/settings/security', icon: 'key', label: 'App lock', sub: 'PIN to open the app' },
    { to: '/licence', icon: 'key', label: 'Licence', sub: 'Trial status and licence key' },
  ] },
]

export default function More() {
  const { profile } = useFirm()
  const full = profile.mode === 'full'
  return (
    <div className="page">
      <h1 style={{ fontSize: '1.5em', fontWeight: 800 }}>More</h1>
      <div className="small muted">{profile.name}</div>
      {GROUPS.map((g) => (
        <div key={g.title}>
          <div className="small" style={{ fontWeight: 700, color: 'var(--faint)', margin: '8px 4px' }}>{g.title.toUpperCase()}</div>
          <div className="list">
            {g.rows.filter((r) => full || !r.full).map((r) => (
              <Link key={r.to} to={r.to} className="list-row">
                <span className="avatar"><Icon name={r.icon} /></span>
                <div className="grow"><div className="t">{r.label}</div><div className="s">{r.sub}</div></div>
              </Link>
            ))}
          </div>
        </div>
      ))}
      <p className="small muted" style={{ textAlign: 'center' }}>{BRAND.appName} · test version 0.5</p>
    </div>
  )
}
