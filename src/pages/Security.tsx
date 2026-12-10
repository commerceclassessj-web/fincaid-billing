import { useEffect, useState } from 'react'
import { Field, Seg, TopBar, toast } from '../components/ui'
import { checkPin, clearPin, getLock, setPin, type LockInfo } from '../lib/secure'

export default function Security() {
  const [lock, setLock] = useState<LockInfo | null>(null)
  const [cur, setCur] = useState('')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [after, setAfter] = useState('1')
  const reload = () => getLock().then((l) => { setLock(l ?? null); if (l) setAfter(String(l.afterMin)) })
  useEffect(() => { void reload() }, [])
  const digits = (s: string) => s.replace(/\D/g, '').slice(0, 6)
  const changed = () => { window.dispatchEvent(new Event('applock-changed')); setCur(''); setA(''); setB(''); void reload() }

  const save = async () => {
    if (lock && !(await checkPin(cur, lock))) { toast('Current PIN is wrong'); return }
    if (a.length < 4) { toast('PIN needs 4 to 6 digits'); return }
    if (a !== b) { toast('The two PINs do not match'); return }
    await setPin(a, Number(after)); changed(); toast('App lock is on')
  }
  const remove = async () => {
    if (!lock || !(await checkPin(cur, lock))) { toast('Current PIN is wrong'); return }
    await clearPin(); changed(); toast('App lock is off')
  }
  return (
    <>
      <TopBar title="App lock" sub={lock ? 'On' : 'Off'} />
      <div className="page">
        <div className="card form">
          {lock && <Field label="Current PIN"><input className="input" type="password" inputMode="numeric" aria-label="Current PIN" value={cur} onChange={(e) => setCur(digits(e.target.value))} /></Field>}
          <Field label={lock ? 'New PIN' : 'Choose a PIN'} hint="4 to 6 digits"><input className="input" type="password" inputMode="numeric" aria-label="New PIN" value={a} onChange={(e) => setA(digits(e.target.value))} /></Field>
          <Field label="Type it again"><input className="input" type="password" inputMode="numeric" aria-label="Repeat PIN" value={b} onChange={(e) => setB(digits(e.target.value))} /></Field>
          <Field label="Ask again when I come back after"><Seg value={after} onChange={setAfter} options={[{ v: '0', l: 'Right away' }, { v: '1', l: '1 minute' }, { v: '5', l: '5 minutes' }]} /></Field>
          <button className="btn primary" onClick={() => void save()}>{lock ? 'Change PIN' : 'Turn on app lock'}</button>
          {lock && <button className="btn danger" onClick={() => void remove()}>Turn off app lock</button>}
        </div>
        <div className="card small muted">The PIN is stored only as a protected hash on this phone. If you forget it, clear the app’s data and restore from your latest backup, so keep backups regularly.</div>
      </div>
    </>
  )
}
