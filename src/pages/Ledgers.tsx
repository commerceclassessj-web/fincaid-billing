import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PeriodBar } from '../components/PeriodBar'
import { ReportPage, ShareDoc } from '../components/ShareDoc'
import { Field, NumInput, Seg, TopBar, toast } from '../components/ui'
import { deleteLedger, getAccount, getLedger, GROUPS, groupOf, listAccounts, saveLedger, statement, sums } from '../db/accounts'
import { VOUCHER_LABEL } from '../db/types'
import { fmt, fmtDate, todayIso } from '../lib/gst'
import { defaultPeriod, type Period } from '../lib/period'
import { useFirm } from '../state/app'

const drcr = (n: number) => `${fmt(Math.abs(n))} ${n >= 0 ? 'Dr' : 'Cr'}`

/** All ledgers grouped (full mode). */
export default function Ledgers() {
  const { db, version } = useFirm()
  const [q, setQ] = useState('')
  const [showParties, setShowParties] = useState(false)
  const data = useMemo(() => {
    const all = sums(db, null, todayIso())
    const accts = listAccounts(db, { parties: showParties }).filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()))
    const by = new Map<string, { a: (typeof accts)[number]; bal: number }[]>()
    for (const a of accts) {
      const bal = a.opening + (all.get(a.key) ?? 0)
      const list = by.get(a.group) ?? []
      list.push({ a, bal })
      by.set(a.group, list)
    }
    return GROUPS.filter((g) => by.has(g.code)).map((g) => ({ g, rows: by.get(g.code)! }))
  }, [db, version, q, showParties])
  return (
    <>
      <TopBar title="Ledgers" sub="Every account: cash, bank, expenses, income, capital, loans" right={<Link className="btn small" to="/ledger-edit/new"><Icon name="plus" size={16} /> New</Link>} />
      <div className="page">
        <label className="search"><Icon name="search" /><input placeholder="Search ledger" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ledgers" /></label>
        <Seg value={showParties ? 'p' : 'l'} onChange={(v) => setShowParties(v === 'p')} options={[{ v: 'l', l: 'Ledgers' }, { v: 'p', l: 'With parties' }]} />
        {data.map(({ g, rows }) => (
          <div key={g.code}>
            <div className="small" style={{ fontWeight: 700, color: 'var(--faint)', margin: '8px 4px' }}>{g.name.toUpperCase()}</div>
            <div className="list">
              {rows.map(({ a, bal }) => (
                <Link key={a.key} to={`/ledger/${a.key}`} className="list-row">
                  <div className="grow"><div className="t">{a.name}</div>{a.sys && <div className="s">Built-in</div>}</div>
                  <div className="right"><div className="t">{Math.abs(bal) < 0.005 ? '-' : drcr(bal)}</div></div>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export function LedgerEdit() {
  const { id } = useParams()
  const { db, bump } = useFirm()
  const nav = useNavigate()
  const existing = id && id !== 'new' ? getLedger(db, Number(id)) : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [group, setGroup] = useState(existing?.group_code ?? 'indirect_exp')
  const [ob, setOb] = useState(Math.abs(existing?.opening_balance ?? 0))
  const [side, setSide] = useState<'dr' | 'cr'>((existing?.opening_balance ?? 0) < 0 ? 'cr' : groupOf(existing?.group_code ?? 'indirect_exp').nature === 'liability' ? 'cr' : 'dr')
  const [note, setNote] = useState(existing?.note ?? '')
  const pl = groupOf(group).pl
  const save = () => {
    if (!name.trim()) return toast('Enter ledger name')
    const lid = saveLedger(db, { id: existing?.id, name: name.trim(), group_code: group, opening_balance: pl ? 0 : ob * (side === 'cr' ? -1 : 1), note })
    bump(); toast('Ledger saved')
    nav(`/ledger/L${lid}`, { replace: true })
  }
  return (
    <>
      <TopBar title={existing ? 'Edit ledger' : 'New ledger'} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="card form">
          <Field label="Ledger name *"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Shop Rent, HDFC Bank, Loan from Ramesh" /></Field>
          <Field label="Group" hint={existing?.sys ? 'Built-in ledger: group is fixed' : 'Decides where it shows in Balance Sheet or Profit & Loss'}>
            <select value={group} disabled={!!existing?.sys} onChange={(e) => setGroup(e.target.value)}>
              {GROUPS.filter((g) => !['debtors', 'creditors'].includes(g.code)).map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
            </select>
          </Field>
          {!pl && (
            <div className="grid2">
              <Field label="Opening balance"><NumInput className="input" value={ob} onChange={setOb} /></Field>
              <Field label="Type"><Seg value={side} onChange={setSide} options={[{ v: 'dr', l: 'Dr' }, { v: 'cr', l: 'Cr' }]} /></Field>
            </div>
          )}
          <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Account number, details (optional)" /></Field>
          <div className="small muted">Customers and suppliers are added in Parties; they are ledgers too.</div>
        </div>
        {existing && !existing.sys && <button className="btn danger" onClick={() => { try { deleteLedger(db, existing.id); bump(); toast('Ledger removed'); nav('/ledgers') } catch (e) { toast((e as Error).message) } }}>Delete ledger</button>}
      </div>
      <div className="footer-bar"><button className="btn grow" onClick={() => nav(-1)}>Cancel</button><button className="btn primary grow" onClick={save}>Save</button></div>
    </>
  )
}

/** Statement of any account with running balance, shareable as PDF/image. */
export function LedgerStatement() {
  const { key = '' } = useParams()
  const { db, profile, version } = useFirm()
  const [p, setP] = useState<Period>(defaultPeriod())
  const acct = useMemo(() => getAccount(db, key), [db, key, version])
  const st = useMemo(() => statement(db, key, p.from, p.to), [db, key, p, version])
  if (!acct) return <><TopBar title="Not found" /><div className="page"><div className="card empty">This ledger does not exist.</div></div></>
  const editTo = acct.party ? `/party/${acct.party.id}` : `/ledger-edit/${key.slice(1)}`
  const firmSub = [profile.address, profile.city, profile.gstin && `GSTIN ${profile.gstin}`].filter(Boolean).join(' · ')
  const partyLine = acct.party ? [acct.party.address, acct.party.city, acct.party.gstin && `GSTIN ${acct.party.gstin}`].filter(Boolean).join(' · ') : groupOf(acct.group).name
  return (
    <>
      <TopBar title={acct.name} sub={`Closing ${drcr(st.closing)}`} right={<Link className="btn small" to={editTo}>{acct.party ? 'Party' : 'Edit'}</Link>} />
      <div className="page" style={{ paddingBottom: 140 }}>
        <PeriodBar value={p} onChange={setP} />
        <div className="grid2 no-print">
          <Link className="btn" to={`/entry/new/receipt?acct=${key}`}>Receipt</Link>
          <Link className="btn" to={`/entry/new/payment?acct=${key}`}>Payment</Link>
        </div>
        <ShareDoc fileName={`Ledger_${acct.name}_${p.from}_${p.to}`} shareText={`Ledger of ${acct.name} from ${profile.name}: closing balance ${drcr(st.closing)}`}>
          <ReportPage firm={profile.name} sub={firmSub} title={`Ledger: ${acct.name}`} period={`${partyLine ? partyLine + ' · ' : ''}${fmtDate(p.from)} to ${fmtDate(p.to)}`}>
            <table>
              <thead><tr><th>Date</th><th>Particulars</th><th>Vch type</th><th>Vch no.</th><th className="n">Debit</th><th className="n">Credit</th><th className="n">Balance</th></tr></thead>
              <tbody>
                <tr className="grp"><td>{fmtDate(p.from)}</td><td colSpan={3}>Opening balance</td><td className="n">{st.opening > 0 ? fmt(st.opening) : ''}</td><td className="n">{st.opening < 0 ? fmt(-st.opening) : ''}</td><td className="n">{drcr(st.opening)}</td></tr>
                {st.rows.map((r, i) => (
                  <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.particulars}{r.note ? <div className="muted" style={{ fontSize: 10 }}>{r.note}</div> : null}</td><td>{VOUCHER_LABEL[r.type]}</td><td>{r.number}</td>
                    <td className="n">{r.dr ? fmt(r.dr) : ''}</td><td className="n">{r.cr ? fmt(r.cr) : ''}</td><td className="n">{drcr(r.balance)}</td></tr>
                ))}
                <tr className="tot"><td colSpan={4}>Total for period</td><td className="n">{fmt(st.dr)}</td><td className="n">{fmt(st.cr)}</td><td /></tr>
                <tr className="tot"><td colSpan={4}>Closing balance</td><td className="n">{st.closing > 0 ? fmt(st.closing) : ''}</td><td className="n">{st.closing < 0 ? fmt(-st.closing) : ''}</td><td className="n">{drcr(st.closing)}</td></tr>
              </tbody>
            </table>
            <div className="foot">Computer-generated statement · {profile.name}</div>
          </ReportPage>
        </ShareDoc>
        <div className="list no-print">
          {st.rows.slice().reverse().slice(0, 50).map((r, i) => (
            <Link key={i} className="list-row" to={['receipt', 'payment', 'journal', 'contra'].includes(r.type) ? `/entry/${r.voucher_id}` : `/voucher/${r.voucher_id}`}>
              <div className="grow"><div className="t">{VOUCHER_LABEL[r.type]} {r.number}</div><div className="s">{fmtDate(r.date)} · {r.particulars}</div></div>
              <div className="right"><div className="t" style={{ color: r.dr ? 'var(--ink)' : 'var(--ok)' }}>{r.dr ? `${fmt(r.dr)} Dr` : `${fmt(r.cr)} Cr`}</div></div>
            </Link>
          ))}
        </div>
      </div>
    </>
  )
}
