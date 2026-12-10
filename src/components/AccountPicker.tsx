import { useMemo, useState } from 'react'
import { GROUPS, groupOf, listAccounts, saveLedger, type Account } from '../db/accounts'
import { fmt } from '../lib/gst'
import { useFirm } from '../state/app'
import { Icon } from './Icon'
import { Field, Sheet, toast } from './ui'

/** Pick any account (party or ledger). `groups` limits the choice; billing mode shows parties and cash/bank only. */
export function AccountPicker({ title, groups, exclude, onPick, onClose }: {
  title: string; groups?: string[]; exclude?: string[]; onPick: (a: Account) => void; onClose: () => void
}) {
  const { db, profile, bump } = useFirm()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [nl, setNl] = useState({ name: '', group_code: groups?.find((g) => !['debtors', 'creditors'].includes(g)) ?? 'indirect_exp' })
  const billing = profile.mode === 'billing'
  const list = useMemo(() => listAccounts(db, { groups: groups ?? (billing ? ['debtors', 'creditors', 'cash', 'bank'] : undefined) })
    .filter((a) => !exclude?.includes(a.key) && (!q || a.name.toLowerCase().includes(q.toLowerCase()))), [db, groups, billing, exclude, q])
  const allowNew = !billing && (!groups || groups.some((g) => !['debtors', 'creditors'].includes(g)))
  const groupChoices = GROUPS.filter((g) => !groups || groups.includes(g.code)).filter((g) => !['debtors', 'creditors'].includes(g.code))
  if (adding) {
    return (
      <Sheet title="New ledger" onClose={() => setAdding(false)}>
        <div className="form">
          <Field label="Ledger name *"><input autoFocus value={nl.name} onChange={(e) => setNl({ ...nl, name: e.target.value })} placeholder="e.g. Shop Rent" /></Field>
          <Field label="Group"><select value={nl.group_code} onChange={(e) => setNl({ ...nl, group_code: e.target.value })}>{groupChoices.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}</select></Field>
          <button className="btn primary" onClick={() => {
            if (!nl.name.trim()) return toast('Enter ledger name')
            const id = saveLedger(db, { name: nl.name.trim(), group_code: nl.group_code, opening_balance: 0 })
            bump()
            onPick({ key: `L${id}`, name: nl.name.trim(), group: nl.group_code, opening: 0, sys: null })
          }}>Save and select</button>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <label className="search" style={{ marginBottom: 10 }}><Icon name="search" /><input autoFocus placeholder="Search ledger or party" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search accounts" /></label>
      <div className="list" style={{ maxHeight: '55vh', overflow: 'auto' }}>
        {allowNew && <button className="list-row" onClick={() => { setNl({ ...nl, name: q }); setAdding(true) }}><span className="avatar"><Icon name="plus" /></span><div className="grow"><div className="t">New ledger</div><div className="s">Expense, income, asset, loan…</div></div></button>}
        {list.map((a) => (
          <button key={a.key} className="list-row" onClick={() => onPick(a)}>
            <div className="grow"><div className="t">{a.name}</div><div className="s">{groupOf(a.group).name}{a.party?.phone ? ` · ${a.party.phone}` : ''}</div></div>
            {a.opening ? <span className="small muted">Op {fmt(Math.abs(a.opening))} {a.opening > 0 ? 'Dr' : 'Cr'}</span> : null}
          </button>
        ))}
        {list.length === 0 && <div className="empty small">Nothing found</div>}
      </div>
    </Sheet>
  )
}
