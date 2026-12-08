import { TopBar, toast } from '../components/ui'
import { TRIAL_DAYS, useApp } from '../state/app'

export default function Licence() {
  const { licence, install, firms } = useApp()
  const used = TRIAL_DAYS - licence.daysLeft
  return (
    <>
      <TopBar title="Licence" />
      <div className="page">
        <div className="card" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          <div className="small" style={{ fontWeight: 700, letterSpacing: 0.5 }}>STATUS</div>
          <div style={{ fontSize: '1.5em', fontWeight: 800, marginTop: 4 }}>{licence.status === 'trial' ? 'Trial period' : 'Licence expired'}</div>
          <div className="small">{licence.daysLeft} of {TRIAL_DAYS} days left</div>
          <div style={{ height: 8, background: 'rgba(120,53,15,0.15)', borderRadius: 6, marginTop: 10 }}>
            <div style={{ width: `${Math.min(100, (used / TRIAL_DAYS) * 100)}%`, height: 8, background: '#B45309', borderRadius: 6 }} />
          </div>
          <div className="small" style={{ marginTop: 10 }}>Firms: {firms.filter((f) => !f.archived).length} of {licence.maxFirms} used · Documents show a watermark</div>
        </div>
        <div className="card">
          <div className="small muted">Your Device ID</div>
          <div className="row between">
            <b style={{ fontSize: '1.2em', letterSpacing: 1 }}>{install?.deviceId}</b>
            <button className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(install?.deviceId ?? ''); toast('Copied') } catch { toast('Copy not allowed here') } }}>Copy</button>
          </div>
        </div>
        <div className="card">
          <h2>Licence keys</h2>
          <p className="small muted" style={{ margin: 0 }}>Requesting and activating keys, plans and the Admin Activator come in the licensing phase. This test version runs on the 30-day trial.</p>
        </div>
      </div>
    </>
  )
}
