import { useState } from 'react'
import type { BankDetails } from '../db/types'
import { Field } from './ui'

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/

/** Bank block. A valid IFSC fills bank name and branch from Razorpay's free IFSC service. */
export function BankFields({ bank, onChange }: { bank: BankDetails; onChange: (b: BankDetails) => void }) {
  const [state, setState] = useState<'' | 'busy' | 'ok' | 'bad' | 'offline'>('')
  const lookup = async (code: string) => {
    setState('busy')
    try {
      const r = await fetch(`https://ifsc.razorpay.com/${code}`)
      if (!r.ok) { setState('bad'); return }
      const j = await r.json() as { BANK?: string; BRANCH?: string; CITY?: string }
      onChange({ ...bank, ifsc: code, bankName: j.BANK ?? bank.bankName, branch: [j.BRANCH, j.CITY].filter(Boolean).join(', ') || bank.branch })
      setState('ok')
    } catch { setState('offline') }
  }
  const hint = state === 'busy' ? 'Looking up IFSC…' : state === 'ok' ? 'Bank and branch filled from IFSC' : state === 'bad' ? 'IFSC not found, check the code'
    : state === 'offline' ? 'No internet. Type bank and branch yourself.' : 'Bank name and branch fill in automatically'
  return (
    <>
      <div className="grid2">
        <Field label="IFSC" hint={hint}>
          <input value={bank.ifsc} maxLength={11} style={{ textTransform: 'uppercase' }} onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/\s/g, '')
            onChange({ ...bank, ifsc: v })
            if (IFSC_RE.test(v)) lookup(v); else setState('')
          }} />
        </Field>
        <Field label="Account number"><input value={bank.account} inputMode="numeric" onChange={(e) => onChange({ ...bank, account: e.target.value })} /></Field>
      </div>
      <div className="grid2">
        <Field label="Bank name"><input value={bank.bankName} onChange={(e) => onChange({ ...bank, bankName: e.target.value })} /></Field>
        <Field label="Branch"><input value={bank.branch} onChange={(e) => onChange({ ...bank, branch: e.target.value })} /></Field>
      </div>
      <a className="link small" href="https://www.rbi.org.in/Scripts/IFSCMICRDetails.aspx" target="_blank" rel="noopener">Don't know the IFSC? Find it by bank and branch</a>
    </>
  )
}
