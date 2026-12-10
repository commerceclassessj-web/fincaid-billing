import { useState } from 'react'
import { BRAND } from '../config/brand'
import { TopBar, toast } from '../components/ui'
import { FirmDb } from '../db/firmDb'
import { getProfile } from '../db/repo'
import { download, isNative, safeName } from '../lib/exporter'
import { kv } from '../lib/kv'
import { todayIso } from '../lib/gst'
import { useApp, useFirm, type FirmEntry } from '../state/app'

// Backup file: a small header line then the firm's SQLite bytes.
const MAGIC = 'FINCAID-BACKUP-1\n'

export default function Backup() {
  const { db, profile } = useFirm()
  const { firms, switchFirm, licence } = useApp()
  const [busy, setBusy] = useState(false)

  const backup = async () => {
    await db.flush()
    const bytes = db.export()
    const head = new TextEncoder().encode(MAGIC)
    const out = new Uint8Array(head.length + bytes.length)
    out.set(head); out.set(bytes, head.length)
    download(new Blob([out], { type: 'application/octet-stream' }), `${safeName(profile.name)}_${todayIso()}.${BRAND.backupExt}`)
    toast('Backup file saved')
  }

  const restore = async (file: File) => {
    setBusy(true)
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      const head = new TextDecoder().decode(buf.slice(0, MAGIC.length))
      if (head !== MAGIC) throw new Error('This is not a Fincaid backup file')
      const bytes = buf.slice(MAGIC.length)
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
        <div className="card small muted">
          Your data is stored only on this device. Keep a backup file somewhere safe (phone storage, pen drive, WhatsApp to yourself). Google Drive backup and automatic daily backups come in the backup phase.
        </div>
      </div>
    </>
  )
}
