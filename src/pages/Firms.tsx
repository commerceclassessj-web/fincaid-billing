import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { TopBar, initials, toast } from '../components/ui'
import { useApp } from '../state/app'

export default function Firms() {
  const { firms, db, switchFirm, licence } = useApp()
  const active = firms.filter((f) => !f.archived)
  return (
    <>
      <TopBar title="Firms" sub={`${active.length} of ${licence.maxFirms} firms used`} />
      <div className="page">
        <p className="small muted" style={{ margin: 0 }}>Each firm keeps fully separate books: parties, items, stock, bills and settings.</p>
        <div className="list">
          {active.map((f) => (
            <button key={f.id} className="list-row" onClick={async () => { await switchFirm(f.id); toast(`Switched to ${f.name}`) }}>
              <span className="avatar">{initials(f.name)}</span>
              <div className="grow"><div className="t">{f.name}</div><div className="s">{f.gstin || 'No GSTIN'}</div></div>
              {db?.firmId === f.id ? <span className="chip ok">Open</span> : <span className="small link">Open</span>}
            </button>
          ))}
        </div>
        <Link to="/setup" className="btn primary"><Icon name="plus" /> Add firm</Link>
      </div>
    </>
  )
}
