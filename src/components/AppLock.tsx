import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BRAND } from '../config/brand'
import { checkPin, getLock, type LockInfo } from '../lib/secure'

/** Covers the app with a PIN screen at start and when it comes back after being away. */
export function AppLock({ children }: { children: ReactNode }) {
  const [lock, setLock] = useState<LockInfo | null | undefined>(undefined)
  const [locked, setLocked] = useState(true)
  const away = useRef<number | null>(null)

  useEffect(() => {
    const load = () => getLock().then((l) => { setLock(l ?? null); if (!l) setLocked(false) })
    void load()
    window.addEventListener('applock-changed', load)
    const vis = async () => {
      const l = await getLock()
      if (!l) return
      if (document.hidden) away.current = Date.now()
      else if (away.current && Date.now() - away.current >= l.afterMin * 60000) setLocked(true)
    }
    document.addEventListener('visibilitychange', vis)
    return () => { window.removeEventListener('applock-changed', load); document.removeEventListener('visibilitychange', vis) }
  }, [])

  if (lock === undefined) return null
  if (!lock || !locked) return <>{children}</>
  return <PinScreen lock={lock} onOpen={() => setLocked(false)} />
}

function PinScreen({ lock, onOpen }: { lock: LockInfo; onOpen: () => void }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [tries, setTries] = useState(0)
  const [wait, setWait] = useState(0)
  useEffect(() => { if (wait > 0) { const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t) } }, [wait])
  const cur = useRef('')
  const press = async (k: string) => {
    if (wait) return
    const next = k === '⌫' ? cur.current.slice(0, -1) : (cur.current + k).slice(0, 6)
    cur.current = next
    setPin(next); setErr('')
    if (next.length >= 4 && (await checkPin(next, lock))) { onOpen(); return }
    if (next.length === 6 && cur.current === next) {
      const n = tries + 1
      cur.current = ''
      setTries(n); setPin(''); setErr('Wrong PIN')
      if (n % 5 === 0) setWait(30)
    }
  }
  return (
    <div className="app" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: 18, padding: 24 }}>
      <div style={{ fontWeight: 800, fontSize: '1.3em' }}>{BRAND.appName}</div>
      <div className="muted">Enter your PIN</div>
      <div style={{ display: 'flex', gap: 12 }} aria-label="PIN entered">
        {Array.from({ length: 6 }).map((_, i) => <span key={i} style={{ width: 14, height: 14, borderRadius: 7, border: '2px solid var(--accent)', background: i < pin.length ? 'var(--accent)' : 'transparent', opacity: i < 4 || i < pin.length ? 1 : 0.35 }} />)}
      </div>
      <div style={{ minHeight: 20, color: 'var(--bad)' }}>{wait ? `Too many tries. Wait ${wait}s` : err}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 72px)', gap: 12 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) => k
          ? <button key={i} className="btn" style={{ height: 64, fontSize: '1.4em' }} aria-label={k === '⌫' ? 'Delete' : `Digit ${k}`} onClick={() => void press(k)}>{k}</button>
          : <span key={i} />)}
      </div>
      <div className="small muted" style={{ textAlign: 'center', maxWidth: 300 }}>Forgot the PIN? For safety it cannot be reset here. Clear the app’s data in phone settings and restore your latest backup.</div>
    </div>
  )
}
