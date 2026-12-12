import { useEffect, useState } from 'react'
import { BRAND } from '../config/brand'
import { Field, TopBar, toast } from '../components/ui'
import { FirmDb } from '../db/firmDb'
import { getProfile } from '../db/repo'
import { download, isNative, safeName } from '../lib/exporter'
import { kv } from '../lib/kv'
import { decryptBytes, encryptBytes } from '../lib/secure'
import { listAuto, markManualBackup, readAuto, runAutoBackup, type AutoEntry } from '../lib/autoBackup'
import { fmtDate } from '../lib/gst'
import { todayIso } from '../lib/gst'
import { useApp, useFirm, type FirmEntry } from '../state/app'

// Backup file: a small header line then the firm's SQLite bytes.
const MAGIC = 'FINCAID-BACKUP-1\n'
const MAGIC_LOCKED = 'FINCAID-BACKUP-2\n'   // same, AES-GCM encrypted with the backup password

export default function Backup() {
  const { db, profile } = useFirm()
  const { firms, switchFirm, licence } = useApp()
  const [busy, setBusy] = useState(false)
  const [pw, setPw] = useState('')
  const [pending, setPending] = useState<File | null>(null)
  const [restorePw, setRestorePw] = useState('')
  const [auto, setAuto] = useState<AutoEntry[]>([])
  useEffect(() => { void listAuto(db.firmId).then(setAuto) }, [db])

  const backup = async () => {
    if (pw && pw.length < 6) { toast('Password needs at least 6 characters'); return }
    await db.flush()
    const bytes = pw ? await encryptBytes(db.export(), pw) : db.export()
    const head = new TextEncoder().encode(pw ? MAGIC_LOCKED : MAGIC)
    const out = new Uint8Array(head.length + bytes.length)
    out.set(head); out.set(bytes, head.length)
    download(new Blob([out], { type: 'application/octet-stream' }), `${safeName(profile.name)}_${todayIso()}.${BRAND.backupExt}`)
    void markManualBackup(db.firmId)
    toast(pw ? 'Backup saved with password' : 'Backup file saved')
  }

  const restore = async (file: File, password = '') => {
    setBusy(true)
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      const head = new TextDecoder().decode(buf.slice(0, MAGIC.length))
      if (head !== MAGIC && head !== MAGIC_LOCKED) throw new Error('This is not a Fincaid backup file')
      if (head === MAGIC_LOCKED && !password) { setPending(file); return }
      const bytes = head === MAGIC_LOCKED ? await decryptBytes(buf.slice(MAGIC.length), password) : buf.slice(MAGIC.length)
      setPending(null); setRestorePw('')
      const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
      const fdb = await FirmDb.fromBytes(id, bytes)
      const p = getProfile(fdb)
      fdb.close()
      const same = firms.find((f) => !f.archived && f.name === p.name && f.gstin === p.gstin)
      if (same) {
        if (!confirm(`Replace the data of "${p.name}" with this backup? A safety copy of the current data is kept.`)) { await kv.del(`db:${id}`); return }
        await kv.set(`safety:${same.id}:${Date.now()}`, await kv.get(`db:${same.id}`))
        await kv.set(`db:${same.id}`, await kv.get(`db:${id}`))
        await kv.del(`db:${id}`)
        await switchFirm(same.id)
      } else {
        if (firms.filter((f) => !f.archived).length >= licence.maxFirms) { await kv.del(`db:${id}`); throw new Error('Firm limit reached for this licence') }
        const list: FirmEntry[] = [...firms, { id, name: p.name, gstin: p.gstin, createdAt: new Date().toISOString() }]
        await kv.set('firms', list)
        window.location.reload()
        return
      }
      toast(`Restored ${p.name}`)
    } catch (e) {
      toast((e as Error).message)
    } finally { setBusy(false) }
  }

  return (
    <>
      <TopBar title="Backup and restore" />
      <div className="page">
        <div className="grid2">
          <button className="action" style={{ background: 'var(--accent)', color: '#fff' }} onClick={backup}>Back up now<span className="small" style={{ fontWeight: 500, opacity: 0.9 }}>{profile.name}</span></button>
          <label className="action" style={{ background: 'var(--card)', border: '1.5px solid var(--line-strong)' }}>
            Restore<span className="small muted" style={{ fontWeight: 500 }}>From a .{BRAND.backupExt} file</span>
            <input type="file" accept={isNative() ? undefined : `.${BRAND.backupExt}`} hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = '' }} />
          </label>
        </div>
        <div className="card form">
          <Field label="Backup password (optional)" hint="If set, the file can only be opened with this password. There is no way to recover a forgotten password."><input className="input" type="password" aria-label="Backup password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Leave empty for no password" /></Field>
        </div>
        {pending && (
          <div className="card form">
            <div className="banner info">This backup is protected. Enter its password.</div>
            <Field label="Password of this backup"><input className="input" type="password" aria-label="Restore password" value={restorePw} onChange={(e) => setRestorePw(e.target.value)} /></Field>
            <div className="grid2">
              <button className="btn" onClick={() => { setPending(null); setRestorePw('') }}>Cancel</button>
              <button className="btn primary" disabled={!restorePw || busy} onClick={() => void restore(pending, restorePw)}>Restore</button>
            </div>
          </div>
        )}
        <div className="card">
          <div className="row between"><h2 style={{ margin: 0 }}>Automatic daily backups</h2><button className="btn small" onClick={async () => { await runAutoBackup(db, db.firmId, true); setAuto(await listAuto(db.firmId)); toast('Backup taken') }}>Take now</button></div>
          <div className="small muted" style={{ margin: '4px 0 8px' }}>The app keeps the last 7 days on this phone automatically. They protect against a bad update or a damaged file, but not against losing the phone, so also keep a backup file elsewhere.</div>
          {auto.length === 0 ? <div className="small muted">None yet.</div> : (
            <div className="list">
              {auto.map((a) => (
                <div key={a.date} className="list-row">
                  <div className="grow"><div className="t">{fmtDate(a.date)}</div><div className="s">{Math.round(a.size / 1024)} KB</div></div>
                  <button className="btn small" onClick={async () => download(new Blob([await readAuto(a.firmId, a.date)], { type: 'application/octet-stream' }), `${safeName(profile.name)}_${a.date}.${BRAND.backupExt}`)}>Save copy</button>
                  <button className="btn small" disabled={busy} onClick={async () => { if (confirm(`Go back to the data of ${fmtDate(a.date)}? Entries made after it will be lost (a safety copy is kept).`)) void restore(new File([await readAuto(a.firmId, a.date)], 'auto.fcb')) }}>Restore</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card small muted">
          Your data is stored only on this device. Keep a backup file somewhere safe (phone storage, pen drive, WhatsApp to yourself, or your own Google Drive from the share sheet). With a password the file is encrypted (AES-256), so it is safe even if someone else gets it.
        </div>
      </div>
    </>
  )
}
