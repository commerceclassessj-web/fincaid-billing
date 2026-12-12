import { useEffect, useState } from 'react'
import { Field, Toggle, TopBar, toast } from '../components/ui'
import { isNative } from '../lib/exporter'
import { kv } from '../lib/kv'
import { clearPortalLogins, loadPortalLogins, savePortalLogins } from '../lib/portalCreds'
import { saveJson } from '../lib/xlsx'
import { useFirm } from '../state/app'

export default function PortalLogin() {
  const { db, profile } = useFirm()
  const [ewbU, setEwbU] = useState('')
  const [ewbP, setEwbP] = useState('')
  const [same, setSame] = useState(true)
  const [eiU, setEiU] = useState('')
  const [eiP, setEiP] = useState('')
  const [diag, setDiag] = useState<unknown[]>([])
  useEffect(() => {
    void loadPortalLogins(db.firmId).then((l) => {
      setEwbU(l.ewb?.user ?? ''); setEwbP(l.ewb?.pass ?? '')
      if (l.einv && (l.einv.user !== l.ewb?.user || l.einv.pass !== l.ewb?.pass)) { setSame(false); setEiU(l.einv.user); setEiP(l.einv.pass) }
    })
    void kv.get<unknown[]>('portaldiag').then((d) => setDiag(d ?? []))
  }, [db])
  const save = async () => {
    const ewb = ewbU ? { user: ewbU.trim(), pass: ewbP } : undefined
    await savePortalLogins(db.firmId, { ewb, einv: same ? ewb : eiU ? { user: eiU.trim(), pass: eiP } : undefined })
    toast('Saved on this phone')
  }
  return (
    <>
      <TopBar title="Portal login" sub={profile.gstin ? `GSTIN ${profile.gstin}` : profile.name} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="banner info" style={{ display: 'block' }}>
          Used only to fill the login on the official e-way bill and e-invoice portals inside the app. You still type the captcha (and OTP) yourself. The password is stored encrypted on this phone only; it is not in backups and is never sent anywhere else.
        </div>
        {!isNative() && <div className="banner warn">In-app generation works in the Android app. In a browser, use the JSON download and upload it on the portal yourself.</div>}
        <div className="card form">
          <h2 style={{ margin: 0 }}>E-way bill portal</h2>
          <Field label="Username"><input className="input" autoComplete="off" aria-label="EWB username" value={ewbU} onChange={(e) => setEwbU(e.target.value)} /></Field>
          <Field label="Password"><input className="input" type="password" autoComplete="off" aria-label="EWB password" value={ewbP} onChange={(e) => setEwbP(e.target.value)} /></Field>
          <Toggle label="Same login for the e-invoice portal" checked={same} onChange={setSame} />
          {!same && <>
            <Field label="E-invoice username"><input className="input" autoComplete="off" value={eiU} onChange={(e) => setEiU(e.target.value)} /></Field>
            <Field label="E-invoice password"><input className="input" type="password" autoComplete="off" value={eiP} onChange={(e) => setEiP(e.target.value)} /></Field>
          </>}
          <div className="grid2">
            <button className="btn" onClick={async () => { await clearPortalLogins(db.firmId); setEwbU(''); setEwbP(''); setEiU(''); setEiP(''); toast('Login removed') }}>Remove</button>
            <button className="btn primary" onClick={() => void save()}>Save</button>
          </div>
        </div>
        {diag.length > 0 && (
          <div className="card">
            <h2>Portal page reports ({diag.length})</h2>
            <div className="small muted" style={{ marginBottom: 8 }}>Made when you tapped “Report page” in the portal window. They hold the page layout only (field names, button and menu texts), never your password or typed values. Send the file to support so the helper can be fixed.</div>
            <div className="grid2">
              <button className="btn" onClick={() => void saveJson(diag, `portal-report-${new Date().toISOString().slice(0, 10)}.json`, 'Portal page report')}>Share report file</button>
              <button className="btn" onClick={async () => { await kv.del('portaldiag'); setDiag([]) }}>Clear</button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
