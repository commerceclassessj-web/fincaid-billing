import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand'
import { Icon } from '../components/Icon'
import { useFirm } from '../state/app'

const GROUPS: { title: string; rows: { to: string; icon: string; label: string; sub: string }[] }[] = [
  { title: 'Business', rows: [
    { to: '/items', icon: 'box', label: 'Items and stock', sub: 'Products, services, stock levels' },
    { to: '/firms', icon: 'users', label: 'Firms', sub: 'Switch, add or archive firms' },
    { to: '/settings/firm', icon: 'edit', label: 'Firm profile', sub: 'Name, GSTIN, address, bank, logo' },
    { to: '/missing', icon: 'receipt', label: 'Skipped invoice numbers', sub: 'Numbers reserved for later entry' },
  ] },
  { title: 'Settings', rows: [
    { to: '/settings/invoice', icon: 'doc', label: 'Invoice design', sub: 'Template, colour, what to show' },
    { to: '/settings/numbering', icon: 'bill', label: 'Invoice numbering', sub: 'Prefix for each document type' },
    { to: '/settings/appearance', icon: 'gear', label: 'Appearance', sub: 'Theme colour, dark mode, text size' },
    { to: '/settings/home', icon: 'home', label: 'Home cards', sub: 'Choose and order quick actions' },
  ] },
  { title: 'Data and licence', rows: [
    { to: '/backup', icon: 'backup', label: 'Backup and restore', sub: 'Save or restore your data file' },
    { to: '/licence', icon: 'key', label: 'Licence', sub: 'Trial status and licence key' },
  ] },
]

export default function More() {
  const { profile } = useFirm()
  return (
    <div className="page">
      <h1 style={{ fontSize: '1.5em', fontWeight: 800 }}>More</h1>
      <div className="small muted">{profile.name}</div>
      {GROUPS.map((g) => (
        <div key={g.title}>
          <div className="small" style={{ fontWeight: 700, color: 'var(--faint)', margin: '8px 4px' }}>{g.title.toUpperCase()}</div>
          <div className="list">
            {g.rows.map((r) => (
              <Link key={r.to} to={r.to} className="list-row">
                <span className="avatar"><Icon name={r.icon} /></span>
                <div className="grow"><div className="t">{r.label}</div><div className="s">{r.sub}</div></div>
              </Link>
            ))}
          </div>
        </div>
      ))}
      <p className="small muted" style={{ textAlign: 'center' }}>{BRAND.appName} · test version 0.1</p>
    </div>
  )
}
