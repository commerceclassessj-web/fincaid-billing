import { Directory, Filesystem } from '@capacitor/filesystem'
import type { FirmDb } from '../db/firmDb'
import { isNative } from './exporter'
import { todayIso } from './gst'
import { kv } from './kv'

/*
 * Daily automatic backup, kept on this device (last 7 days per firm).
 * Android: app storage (kept through app updates). Browser: the browser's own storage.
 * It protects against a bad update or a damaged file; a copy outside the phone still needs a manual backup.
 */

export const MAGIC = 'FINCAID-BACKUP-1\n'
const KEEP = 7
const DIR = 'auto-backups'
export interface AutoEntry { firmId: string; date: string; size: number }

export const withMagic = (bytes: Uint8Array) => {
  const head = new TextEncoder().encode(MAGIC)
  const out = new Uint8Array(head.length + bytes.length)
  out.set(head); out.set(bytes, head.length)
  return out
}
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function listAuto(firmId: string): Promise<AutoEntry[]> {
  return ((await kv.get<AutoEntry[]>(`autobak:list:${firmId}`)) ?? []).sort((a, b) => b.date.localeCompare(a.date))
}

/** Takes today's backup once (call on app start and when the app goes to background). */
export async function runAutoBackup(db: FirmDb, firmId: string, force = false) {
  const today = todayIso()
  const list = await listAuto(firmId)
  if (!force && list[0]?.date === today) return false
  await db.flush()
  const data = withMagic(db.export())
  if (isNative()) {
    await Filesystem.writeFile({ path: `${DIR}/${firmId}_${today}.fcb`, data: b64(data), directory: Directory.Data, recursive: true })
  } else {
    await kv.set(`autobak:${firmId}:${today}`, data)
  }
  const next = [{ firmId, date: today, size: data.length }, ...list.filter((e) => e.date !== today)]
  for (const old of next.slice(KEEP)) {
    if (isNative()) await Filesystem.deleteFile({ path: `${DIR}/${firmId}_${old.date}.fcb`, directory: Directory.Data }).catch(() => {})
    else await kv.del(`autobak:${firmId}:${old.date}`)
  }
  await kv.set(`autobak:list:${firmId}`, next.slice(0, KEEP))
  return true
}

export async function readAuto(firmId: string, date: string): Promise<Uint8Array<ArrayBuffer>> {
  if (isNative()) {
    const r = await Filesystem.readFile({ path: `${DIR}/${firmId}_${date}.fcb`, directory: Directory.Data })
    return unb64(typeof r.data === 'string' ? r.data : '')
  }
  const d = await kv.get<Uint8Array<ArrayBuffer>>(`autobak:${firmId}:${date}`)
  if (!d) throw new Error('This automatic backup is no longer there')
  return d
}

export const markManualBackup = (firmId: string) => kv.set(`manualbak:${firmId}`, todayIso())
export const lastManualBackup = (firmId: string) => kv.get<string>(`manualbak:${firmId}`)
