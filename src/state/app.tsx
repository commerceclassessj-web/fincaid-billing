import { Capacitor } from '@capacitor/core'
import { Device } from '@capacitor/device'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { FirmDb } from '../db/firmDb'
import { getProfile, getSeriesMap, saveInvoiceSettings, saveProfile, saveSeriesMap } from '../db/repo'
import { defaultInvoiceSettings } from '../db/defaults'
import type { Series } from '../lib/numbering'
import type { FirmProfile, TemplateId } from '../db/types'
import { kv } from '../lib/kv'
import { runAutoBackup } from '../lib/autoBackup'
import { todayIso } from '../lib/gst'
import { LICENCE_PUBLIC_KEYS } from '../config/licenceKeys'
import { licenceState, readKey, type LicenceKey, type LicenceState } from '../lib/licence'

export type ThemeId = 'indigo' | 'teal' | 'saffron'
export const THEMES: Record<ThemeId, { name: string; accent: string; strong: string; soft: string }> = {
  indigo: { name: 'Indigo', accent: '#4338CA', strong: '#3730A3', soft: '#E0E7FF' },
  teal: { name: 'Teal', accent: '#0F766E', strong: '#115E59', soft: '#CCFBF1' },
  saffron: { name: 'Saffron', accent: '#C2410C', strong: '#9A3412', soft: '#FFEDD5' },
}

export interface AppSettings {
  theme: ThemeId
  dark: boolean
  density: 'comfortable' | 'compact'
  textSize: 'small' | 'medium' | 'large'
  lastFirmId: string | null
  homeCards: string[] | null
}
const defaultSettings: AppSettings = { theme: 'indigo', dark: false, density: 'comfortable', textSize: 'medium', lastFirmId: null, homeCards: null }

export interface FirmEntry { id: string; name: string; gstin: string; createdAt: string; archived?: boolean }

export interface InstallInfo { deviceId: string; firstRun: string }
export const TRIAL_DAYS = 30
export const TRIAL_FIRMS = 2

interface Ctx {
  ready: boolean
  settings: AppSettings
  updateSettings: (p: Partial<AppSettings>) => void
  firms: FirmEntry[]
  db: FirmDb | null
  profile: FirmProfile | null
  version: number
  /** call after any write so screens re-read the database */
  bump: () => void
  switchFirm: (id: string) => Promise<void>
  createFirm: (p: FirmProfile, opts: { template: TemplateId; saleSeries: Series }) => Promise<string>
  refreshProfile: () => void
  renameFirmEntry: (id: string, name: string, gstin: string) => Promise<void>
  install: InstallInfo | null
  licence: LicenceState
  licenceKeys: LicenceKey[]
  /** checks and stores a key; throws with a readable reason */
  addLicenceKey: (text: string) => Promise<LicenceKey>
}

const AppCtx = createContext<Ctx | null>(null)

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
const ID_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const fmtId = (r: Uint8Array) => { let s = ''; for (let i = 0; i < 12; i++) s += ID_CHARS[r[i] % ID_CHARS.length] + (i % 4 === 3 && i < 11 ? '-' : ''); return s }
/** On Android the ID comes from the phone's own ID (same after reinstall, so a licence key keeps working); in a browser it is random. */
async function newDeviceId() {
  if (Capacitor.isNativePlatform()) {
    try {
      const { identifier } = await Device.getId()
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fincaid:${identifier}`)))
      return fmtId(h)
    } catch { /* fall back to random */ }
  }
  return fmtId(crypto.getRandomValues(new Uint8Array(12)))
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [firms, setFirms] = useState<FirmEntry[]>([])
  const [db, setDb] = useState<FirmDb | null>(null)
  const [profile, setProfile] = useState<FirmProfile | null>(null)
  const [version, setVersion] = useState(0)
  const [install, setInstall] = useState<InstallInfo | null>(null)
  const [keys, setKeys] = useState<LicenceKey[]>([])
  const [today, setToday] = useState(() => todayIso())

  useEffect(() => {
    void (async () => {
      const s = { ...defaultSettings, ...((await kv.get<AppSettings>('settings')) ?? {}) }
      const f = (await kv.get<FirmEntry[]>('firms')) ?? []
      let inst = await kv.get<InstallInfo>('install')
      if (!inst) {
        inst = { deviceId: await newDeviceId(), firstRun: new Date().toISOString() }
        await kv.set('install', inst)
      }
      // licence keys, and the latest date ever seen (so moving the phone clock back does not extend a licence)
      const raw = (await kv.get<string[]>('licences')) ?? []
      const parsed: LicenceKey[] = []
      for (const r of raw) { try { parsed.push(await readKey(r, LICENCE_PUBLIC_KEYS)) } catch { /* key from another signer, ignore */ } }
      const now = todayIso()
      const seen = (await kv.get<string>('lastSeen')) ?? now
      const eff = seen > now ? seen : now
      await kv.set('lastSeen', eff)
      setKeys(parsed)
      setToday(eff)
      setSettings(s)
      setFirms(f)
      setInstall(inst)
      const id = s.lastFirmId && f.some((x) => x.id === s.lastFirmId) ? s.lastFirmId : f.find((x) => !x.archived)?.id
      if (id) {
        const d = await FirmDb.open(id)
        setDb(d)
        setProfile(getProfile(d))
      }
      setReady(true)
    })()
  }, [])

  useEffect(() => {
    const t = THEMES[settings.theme]
    const r = document.documentElement
    r.style.setProperty('--accent', t.accent)
    r.style.setProperty('--accent-strong', t.strong)
    r.style.setProperty('--accent-soft', settings.dark ? 'rgba(255,255,255,0.08)' : t.soft)
    r.dataset.dark = String(settings.dark)
    r.dataset.density = settings.density
    r.dataset.text = settings.textSize
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.accent)
  }, [settings])

  // daily automatic backup when a firm opens
  useEffect(() => { if (db) void runAutoBackup(db, db.firmId).catch(() => {}) }, [db])

  // save pending changes when the app is hidden or closed
  useEffect(() => {
    const h = () => { if (document.visibilityState === 'hidden' && db) void db.flush().then(() => runAutoBackup(db, db.firmId)).catch(() => {}) }
    document.addEventListener('visibilitychange', h)
    window.addEventListener('pagehide', h)
    return () => { document.removeEventListener('visibilitychange', h); window.removeEventListener('pagehide', h) }
  }, [db])

  const updateSettings = useCallback((p: Partial<AppSettings>) => {
    setSettings((s) => {
      const n = { ...s, ...p }
      void kv.set('settings', n)
      return n
    })
  }, [])

  const bump = useCallback(() => setVersion((v) => v + 1), [])

  const switchFirm = useCallback(async (id: string) => {
    if (db) { await db.flush(); db.close() }
    const d = await FirmDb.open(id)
    setDb(d)
    setProfile(getProfile(d))
    updateSettings({ lastFirmId: id })
    setVersion((v) => v + 1)
  }, [db, updateSettings])

  const createFirm = useCallback(async (p: FirmProfile, opts: { template: TemplateId; saleSeries: Series }) => {
    const id = newId()
    const d = await FirmDb.open(id)
    saveProfile(d, p)
    saveInvoiceSettings(d, { ...defaultInvoiceSettings(), template: opts.template, color: THEMES[settings.theme].accent })
    saveSeriesMap(d, { ...getSeriesMap(d), sale: [opts.saleSeries] })
    await d.flush()
    d.close()
    const list = [...firms, { id, name: p.name, gstin: p.gstin, createdAt: new Date().toISOString() }]
    await kv.set('firms', list)
    setFirms(list)
    await switchFirm(id)
    return id
  }, [firms, settings.theme, switchFirm])

  const refreshProfile = useCallback(() => {
    if (db) setProfile(getProfile(db))
    setVersion((v) => v + 1)
  }, [db])

  const renameFirmEntry = useCallback(async (id: string, name: string, gstin: string) => {
    const list = firms.map((f) => (f.id === id ? { ...f, name, gstin } : f))
    await kv.set('firms', list)
    setFirms(list)
  }, [firms])

  const licence = useMemo(
    () => licenceState(keys, install?.deviceId ?? '', install?.firstRun ?? new Date().toISOString(), today, TRIAL_DAYS, TRIAL_FIRMS),
    [keys, install, today])

  const addLicenceKey = useCallback(async (text: string) => {
    const k = await readKey(text, LICENCE_PUBLIC_KEYS)
    if (k.deviceId !== (install?.deviceId ?? '').replace(/-/g, '')) throw new Error(`This key is for device ${k.deviceId.replace(/(.{4})(?=.)/g, '$1-')}, not this phone`)
    if (keys.some((x) => x.raw === k.raw)) throw new Error('This key is already added')
    const list = [...keys, k]
    await kv.set('licences', list.map((x) => x.raw))
    setKeys(list)
    return k
  }, [install, keys])

  const value: Ctx = {
    ready, settings, updateSettings, firms, db, profile, version, bump, switchFirm, createFirm, refreshProfile,
    renameFirmEntry, install, licence, licenceKeys: keys, addLicenceKey,
  }
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

export function useApp() {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp outside AppProvider')
  return c
}

/** For screens that need an open firm. */
export function useFirm() {
  const c = useApp()
  if (!c.db || !c.profile) throw new Error('No firm open')
  return { ...c, db: c.db, profile: c.profile }
}
