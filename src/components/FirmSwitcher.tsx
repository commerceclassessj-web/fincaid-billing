import { useNavigate } from 'react-router-dom'
import { useApp } from '../state/app'
import { Icon } from './Icon'
import { Sheet, initials } from './ui'

export function FirmSwitcher({ onClose }: { onClose: () => void }) {
  const { firms, db, switchFirm, licence } = useApp()
  const nav = useNavigate()
  const active = firms.filter((f) => !f.archived)
  return (
    <Sheet title="Switch firm" onClose={onClose}>
      <div className="list" style={{ border: '1px solid var(--line)' }}>
        {active.map((f) => (
          <button key={f.id} className="list-row" onClick={async () => { await switchFirm(f.id); onClose() }}>
            <span className="avatar">{initials(f.name)}</span>
            <div className="grow"><div className="t">{f.name}</div><div className="s">{f.gstin || 'No GSTIN'}</div></div>
            {db?.firmId === f.id && <span className="chip ok">Open</span>}
          </button>
        ))}
      </div>
      <button className="btn block" style={{ marginTop: 12 }} onClick={() => { onClose(); nav('/setup') }}>
        <Icon name="plus" /> Add firm ({active.length} of {licence.maxFirms} used)
      </button>
    </Sheet>
  )
}
