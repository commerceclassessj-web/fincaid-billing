import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AccountPicker } from '../components/AccountPicker'
import { Icon } from '../components/Icon'
import { Field, NumInput, Seg, TopBar, toast } from '../components/ui'
import { accountName, balanceOf, groupOf, listAccounts, sysAcct, type Account } from '../db/accounts'
import { getEntries, openBills, saveEntryVoucher } from '../db/entries'
import { getVoucher, nextSeq, getSeries } from '../db/repo'
import { VOUCHER_LABEL, type VoucherType } from '../db/types'
import { fmt, fmtDate, money, round2, todayIso } from '../lib/gst'
import { renderNumber } from '../lib/numbering'
import { useFirm } from '../state/app'

interface Line { acct: string; name: string; amount: number; side: 'dr' | 'cr' }
const blank = (side: 'dr' | 'cr' = 'dr'): Line => ({ acct: '', name: '', amount: 0, side })
const MODES = ['Cash', 'UPI', 'Cheque', 'NEFT/RTGS', 'Card']

const HELP: Record<string, string> = {
  receipt: 'Money received from a party or any other account',
  payment: 'Money paid to a party, or for an expense like rent or salary',
  contra: 'Cash deposited in bank, withdrawn from bank, or moved between banks',
  journal: 'Adjustments with no cash or bank: credit notes in accounts, depreciation, transfers between ledgers',
}

export default function EntryForm() {
  const { type: typeParam, id } = useParams()
  const [sp] = useSearchParams()
  const { db, bump, profile } = useFirm()
  const nav = useNavigate()
  const billing = profile.mode === 'billing'
  const editing = id ? getVoucher(db, Number(id)) : undefined
  const type = (editing?.type ?? typeParam ?? 'receipt') as VoucherType
  const cashBank = useMemo(() => listAccounts(db, { parties: false, groups: ['cash', 'bank'] }), [db])

  const init = useMemo(() => {
    const date = editing?.date ?? todayIso()
    let money = sysAcct(db, 'cash')
    let lines: Line[] = [blank(type === 'receipt' ? 'cr' : 'dr')]
    let contra = { from: sysAcct(db, 'cash'), to: sysAcct(db, 'bank'), amount: 0 }
    if (editing) {
      const es = getEntries(db, editing.id)
      if (type === 'receipt' || type === 'payment') {
        const m = es.find((e) => (type === 'receipt' ? e.amount > 0 : e.amount < 0) && ['cash', 'bank'].includes(groupOf(acctGroup(e.acct)).code))
        money = m?.acct ?? money
        lines = es.filter((e) => e !== m).map((e) => ({ acct: e.acct, name: e.name, amount: Math.abs(e.amount), side: e.amount > 0 ? 'dr' : 'cr' }))
      } else if (type === 'contra') {
        contra = { from: es.find((e) => e.amount < 0)?.acct ?? contra.from, to: es.find((e) => e.amount > 0)?.acct ?? contra.to, amount: editing.total }
      } else {
        lines = es.map((e) => ({ acct: e.acct, name: e.name, amount: Math.abs(e.amount), side: e.amount > 0 ? 'dr' : 'cr' }))
      }
    } else {
      const pid = sp.get('party')
      if (pid) lines = [{ acct: `P${pid}`, name: accountName(db, `P${pid}`), amount: 0, side: type === 'receipt' ? 'cr' : 'dr' }]
      const acct = sp.get('acct')
      if (acct) lines = [{ acct, name: accountName(db, acct), amount: 0, side: type === 'receipt' ? 'cr' : 'dr' }]
      if (type === 'journal') lines = [blank('dr'), blank('cr')]
      const ag = sp.get('against')
      if (ag) {
        const b = getVoucher(db, Number(ag))
        if (b?.party_id) lines = [{ acct: `P${b.party_id}`, name: accountName(db, `P${b.party_id}`), amount: 0, side: type === 'receipt' ? 'cr' : 'dr' }]
      }
    }
    return {
      date, money, lines, contra,
      mode: editing?.payment_mode ?? 'Cash', ref: editing?.ref_no ?? '', notes: editing?.notes ?? '',
      source: editing?.source_id ?? (sp.get('against') ? Number(sp.get('against')) : null),
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function acctGroup(key: string) {
    if (key[0] === 'P') return 'debtors'
    return db.get<{ g: string }>('SELECT group_code AS g FROM ledgers WHERE id = ?', [Number(key.slice(1))])?.g ?? 'suspense'
  }

  const [date, setDate] = useState(init.date)
  const [moneyAcct, setMoneyAcct] = useState(init.money)
  const [lines, setLines] = useState<Line[]>(init.lines)
  const [contra, setContra] = useState(init.contra)
  const [mode, setMode] = useState(init.mode)
  const [ref, setRef] = useState(init.ref)
  const [notes, setNotes] = useState(init.notes)
  const [source, setSource] = useState<number | null>(init.source)
  const [picking, setPicking] = useState<number | null>(null)

  const s = getSeries(db, type, 'main')
  const number = editing?.number ?? renderNumber(s, date, nextSeq(db, type, s.id, date))
  const single = lines.length === 1
  const partyLine = single && lines[0].acct.startsWith('P') ? Number(lines[0].acct.slice(1)) : null
  const bills = useMemo(() => (partyLine && (type === 'receipt' || type === 'payment') ? openBills(db, partyLine, type === 'receipt' ? 'sale' : 'purchase') : []), [db, partyLine, type])
  const total = round2(lines.reduce((a, l) => a + (l.amount || 0), 0))
  const dr = round2(lines.filter((l) => l.side === 'dr').reduce((a, l) => a + (l.amount || 0), 0))
  const cr = round2(lines.filter((l) => l.side === 'cr').reduce((a, l) => a + (l.amount || 0), 0))

  const setLine = (i: number, x: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...x } : l)))

  const save = () => {
    let entries: { acct: string; amount: number }[] = []
    if (type === 'contra') {
      if (contra.from === contra.to) return toast('Pick two different accounts')
      entries = [{ acct: contra.to, amount: contra.amount }, { acct: contra.from, amount: -contra.amount }]
    } else if (type === 'journal') {
      if (lines.some((l) => l.amount && !l.acct)) return toast('Pick an account for every line')
      entries = lines.map((l) => ({ acct: l.acct, amount: l.side === 'dr' ? l.amount : -l.amount }))
    } else {
      if (lines.some((l) => l.amount && !l.acct)) return toast(type === 'receipt' ? 'Pick who paid you' : 'Pick who you paid')
      if (lines.some((l) => l.acct === moneyAcct)) return toast('Pick a different account than cash/bank')
      const k = type === 'receipt' ? 1 : -1
      entries = [{ acct: moneyAcct, amount: k * total }, ...lines.map((l) => ({ acct: l.acct, amount: -k * l.amount }))]
    }
    try {
      const vid = saveEntryVoucher(db, {
        id: editing?.id, type, series: 'main', date, entries,
        party_id: type === 'receipt' || type === 'payment' ? partyLine : null,
        payment_mode: type === 'receipt' || type === 'payment' ? mode : '', ref_no: ref, notes,
        source_id: partyLine ? source : null,
      })
      bump()
      toast(`${VOUCHER_LABEL[type]} saved`)
      nav(`/entry/${vid}`, { replace: true })
    } catch (e) { toast((e as Error).message) }
  }

  const pickerGroups = (): string[] | undefined => {
    if (type === 'contra') return ['cash', 'bank']
    if (billing) return ['debtors', 'creditors']
    return undefined
  }
  const accountRow = (l: Line, i: number, label: string) => (
    <button type="button" className="list-row" style={{ border: '1px solid var(--line)', borderRadius: 12 }} onClick={() => setPicking(i)}>
      <div className="grow"><div className="small muted">{label}</div><div className="t">{l.name || 'Tap to choose'}</div>
        {l.acct && <div className="s">Balance {fmt(Math.abs(balanceOf(db, l.acct)))} {balanceOf(db, l.acct) >= 0 ? 'Dr' : 'Cr'}</div>}</div>
      <Icon name="down" />
    </button>
  )

  return (
    <>
      <TopBar title={editing ? `Edit ${VOUCHER_LABEL[type]}` : VOUCHER_LABEL[type]} sub={HELP[type]} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <div className="card form">
          <div className="grid2">
            <Field label="No."><input value={number} readOnly /></Field>
            <Field label="Date"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          </div>
        </div>

        {type === 'contra' && (
          <div className="card form">
            <Field label="From"><select value={contra.from} onChange={(e) => setContra({ ...contra, from: e.target.value })}>{cashBank.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</select></Field>
            <Field label="To"><select value={contra.to} onChange={(e) => setContra({ ...contra, to: e.target.value })}>{cashBank.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</select></Field>
            <Field label="Amount"><NumInput className="input" value={contra.amount} onChange={(n) => setContra({ ...contra, amount: n })} aria-label="Amount" /></Field>
            <div className="small muted">Cash to bank = deposit. Bank to cash = withdrawal.</div>
          </div>
        )}

        {(type === 'receipt' || type === 'payment') && (
          <>
            <div className="card form">
              {lines.map((l, i) => (
                <div key={i} className="form" style={{ gap: 8 }}>
                  {accountRow(l, i, type === 'receipt' ? 'Received from' : 'Paid to')}
                  <div className="row" style={{ gap: 8 }}>
                    <NumInput className="input grow" value={l.amount} onChange={(n) => setLine(i, { amount: n })} aria-label="Amount" placeholder="Amount" />
                    {lines.length > 1 && <button className="icon-btn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon name="x" /></button>}
                  </div>
                </div>
              ))}
              {!billing && <button className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setLines([...lines, blank(type === 'receipt' ? 'cr' : 'dr')])}>+ Add another account</button>}
              {bills.length > 0 && (
                <div className="field"><span>Against bill (optional)</span>
                  <div className="chips">
                    <button type="button" className={`chip ${!source ? 'ok' : ''}`} onClick={() => setSource(null)}>On account</button>
                    {bills.map((b) => (
                      <button type="button" key={b.id} className={`chip ${source === b.id ? 'ok' : ''}`} onClick={() => { setSource(b.id); if (!lines[0].amount) setLine(0, { amount: b.due }) }}>
                        {b.number} · {fmtDate(b.date)} · due {fmt(b.due)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="card form">
              <Field label={type === 'receipt' ? 'Received in' : 'Paid from'}>
                <select value={moneyAcct} onChange={(e) => { setMoneyAcct(e.target.value); if (groupOf(acctGroup(e.target.value)).code === 'cash') setMode('Cash'); else if (mode === 'Cash') setMode('UPI') }}>
                  {cashBank.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
                </select>
              </Field>
              <Field label="Mode"><Seg value={mode} onChange={setMode} options={MODES.map((m) => ({ v: m, l: m }))} /></Field>
              {mode !== 'Cash' && <Field label="Cheque / UTR / reference no."><input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>}
            </div>
          </>
        )}

        {type === 'journal' && (
          <div className="card form">
            {lines.map((l, i) => (
              <div key={i} className="form" style={{ gap: 8, paddingBottom: 8, borderBottom: '1px dashed var(--line)' }}>
                <div className="row" style={{ gap: 8 }}>
                  <div style={{ width: 110 }}><Seg value={l.side} onChange={(v) => setLine(i, { side: v })} options={[{ v: 'dr', l: 'Dr' }, { v: 'cr', l: 'Cr' }]} /></div>
                  <NumInput className="input grow" value={l.amount} onChange={(n) => setLine(i, { amount: n })} aria-label={`Amount ${i + 1}`} placeholder="Amount" />
                  {lines.length > 2 && <button className="icon-btn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon name="x" /></button>}
                </div>
                {accountRow(l, i, l.side === 'dr' ? 'Debit (Dr)' : 'Credit (Cr)')}
              </div>
            ))}
            <button className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setLines([...lines, blank(dr > cr ? 'cr' : 'dr')])}>+ Add line</button>
            <div className={`banner ${Math.abs(dr - cr) < 0.005 && dr ? 'info' : 'bad'}`}>Dr {money(dr)} · Cr {money(cr)}{Math.abs(dr - cr) >= 0.005 ? ` · difference ${money(Math.abs(dr - cr))}` : ' · balanced'}</div>
          </div>
        )}

        <div className="card form">
          <Field label="Narration"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Rent for December" /></Field>
        </div>
      </div>
      <div className="footer-bar">
        <div className="grow"><div className="small muted">Total</div><b>{money(type === 'contra' ? contra.amount : type === 'journal' ? dr : total)}</b></div>
        <button className="btn primary grow" onClick={save}>Save</button>
      </div>
      {picking !== null && (
        <AccountPicker title="Choose account" groups={pickerGroups()} exclude={type === 'journal' ? [] : [moneyAcct]}
          onClose={() => setPicking(null)}
          onPick={(a: Account) => { setLine(picking, { acct: a.key, name: a.name }); setSource(null); setPicking(null) }} />
      )}
    </>
  )
}
