import readXlsxFile from 'read-excel-file/browser'
import { useState } from 'react'
import { PeriodBar } from '../components/PeriodBar'
import { TopBar, toast } from '../components/ui'
import { BILL_HEAD, ITEM_HEAD, PARTY_HEAD, SAMPLES, importBills, importItems, importParties, parseBills, parseItems, parseParties, type Cell, type Parsed } from '../db/importer'
import { listItems, listParties } from '../db/repo'
import { VOUCHER_LABEL, type VoucherLine } from '../db/types'
import { fmtDate, todayIso } from '../lib/gst'
import { defaultPeriod, type Period } from '../lib/period'
import { saveExcel, type XCell } from '../lib/xlsx'
import { useFirm } from '../state/app'

type Kind = 'parties' | 'items' | 'bills'
const HEADS: Record<Kind, string[]> = { parties: PARTY_HEAD, items: ITEM_HEAD, bills: BILL_HEAD }
const TITLES: Record<Kind, string> = { parties: 'Parties', items: 'Items and opening stock', bills: 'Old bills (sale, purchase, returns)' }
const HINTS: Record<Kind, string> = {
  parties: 'Opening balance: plus = they owe you, minus = you owe them. Existing names or GSTINs are skipped.',
  items: 'GST % must be a GST rate. Price includes GST: Yes or No. Existing item names are skipped.',
  bills: 'One row per item; rows with the same Type and Bill no make one bill. Missing parties and items are created. Bill numbers already in the app are skipped.',
}

async function readRows(f: File): Promise<Cell[][]> {
  if (/\.csv$/i.test(f.name)) {
    return (await f.text()).split(/\r?\n/).map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, '').trim()))
  }
  const sheets = await readXlsxFile(f)
  return (sheets[0]?.data ?? []) as Cell[][]
}

export default function DataExcel() {
  const { db, profile, bump } = useFirm()
  const [prev, setPrev] = useState<{ kind: Kind; parsed: Parsed<unknown> } | null>(null)
  const [p, setP] = useState<Period>(defaultPeriod())

  const template = (k: Kind) => saveExcel([{ name: TITLES[k].split(' ')[0], head: HEADS[k], rows: SAMPLES[k] as XCell[][] }], `Import_${k}_template.xlsx`)
  const pick = async (k: Kind, f: File) => {
    try {
      const rows = await readRows(f)
      const parsed = (k === 'parties' ? parseParties : k === 'items' ? parseItems : parseBills)(rows) as Parsed<unknown>
      if (!parsed.ok.length && !parsed.errors.length) { toast('The sheet is empty'); return }
      setPrev({ kind: k, parsed })
    } catch (e) { toast(`Could not read the file: ${(e as Error).message}`) }
  }
  const run = () => {
    if (!prev) return
    const data = prev.parsed.ok.map((x) => x.data)
    const r = prev.kind === 'parties' ? importParties(db, data as never) : prev.kind === 'items' ? importItems(db, data as never) : importBills(db, profile, data as never)
    bump()
    const errs: string[] = 'errors' in r ? (r.errors as string[]) : []
    toast(`Imported ${r.added}${r.skipped ? `, skipped ${r.skipped} already in the app` : ''}${errs.length ? `, ${errs.length} failed` : ''}`)
    setPrev(errs.length ? { kind: prev.kind, parsed: { ok: [], errors: errs.map((m) => ({ row: 0, msg: m })) } } : null)
  }

  const exportParties = () => saveExcel([{ name: 'Parties', head: [...PARTY_HEAD, 'Balance now'], rows: listParties(db).map((x) => [x.name, x.kind === 'supplier' ? 'Supplier' : x.kind === 'both' ? 'Both' : 'Customer', x.gstin ?? '', x.state_code ?? '', x.address ?? '', x.city ?? '', x.pincode ?? '', x.phone ?? '', x.email ?? '', x.pan ?? '', x.opening_balance, x.credit_days, x.balance]) }], `Parties_${todayIso()}.xlsx`)
  const exportItems = () => saveExcel([{ name: 'Items', head: [...ITEM_HEAD, 'Stock now', 'Stock value'], rows: listItems(db).map((i) => [i.name, i.kind === 'service' ? 'Service' : 'Goods', i.hsn ?? '', i.unit, i.gst_rate, i.cess_rate, i.sale_price, i.purchase_price, i.mrp ?? '', i.price_incl_tax ? 'Yes' : 'No', i.opening_stock, i.low_stock, i.kind === 'goods' ? i.stock : '', i.kind === 'goods' ? Math.max(0, i.stock) * i.purchase_price : '']) }], `Items_${todayIso()}.xlsx`)
  const exportBills = () => {
    const vs = db.all<{ id: number; type: string; number: string; date: string; party_snapshot: string | null; place_of_supply: string | null; paid: number; payment_mode: string | null; status: string }>(
      `SELECT id, type, number, date, party_snapshot, place_of_supply, paid, payment_mode, status FROM vouchers WHERE type IN ('sale','purchase','sale_return','purchase_return') AND status = 'active' AND date BETWEEN ? AND ? ORDER BY date, id`, [p.from, p.to])
    const rows: XCell[][] = []
    for (const v of vs) {
      const party = v.party_snapshot ? JSON.parse(v.party_snapshot) as { name: string; gstin: string } : { name: '', gstin: '' }
      const lines = db.all<VoucherLine>('SELECT * FROM voucher_lines WHERE voucher_id = ? ORDER BY id', [v.id])
      lines.forEach((l, i) => rows.push([VOUCHER_LABEL[v.type as 'sale'].replace('Tax Invoice', 'Sale'), v.number, fmtDate(v.date), party.name, party.gstin, v.place_of_supply ?? '', l.description, l.hsn ?? '', l.qty, l.unit ?? '', l.rate, l.discount_pct, l.gst_rate, l.cess_rate, i === 0 ? v.paid : '', i === 0 ? v.payment_mode ?? '' : '']))
    }
    void saveExcel([{ name: 'Bills', head: BILL_HEAD, rows }], `Bills_${p.from}_${p.to}.xlsx`)
  }

  return (
    <>
      <TopBar title="Excel import and export" sub={profile.name} />
      <div className="page" style={{ paddingBottom: 120 }}>
        <h2 style={{ margin: '4px 4px 0' }}>Import from Excel</h2>
        {(['parties', 'items', 'bills'] as Kind[]).map((k) => (
          <div key={k} className="card form">
            <div style={{ fontWeight: 700 }}>{TITLES[k]}</div>
            <div className="small muted">{HINTS[k]}</div>
            <div className="grid2">
              <button className="btn" onClick={() => void template(k)}>Sample file</button>
              <label className="btn primary">Pick Excel file<input type="file" accept=".xlsx,.csv" hidden aria-label={`Import ${k}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(k, f); e.target.value = '' }} /></label>
            </div>
            {prev?.kind === k && (
              <div className="form" style={{ gap: 6 }}>
                {prev.parsed.ok.length > 0 && <div className="banner info">{prev.parsed.ok.length} {k === 'bills' ? 'bills' : 'rows'} ready to import</div>}
                {prev.parsed.errors.length > 0 && <div className="banner warn" style={{ display: 'block' }}>{prev.parsed.errors.slice(0, 8).map((e, i) => <div key={i}>{e.row ? `Row ${e.row}: ` : ''}{e.msg}</div>)}{prev.parsed.errors.length > 8 ? `…and ${prev.parsed.errors.length - 8} more` : ''}</div>}
                <div className="grid2">
                  <button className="btn" onClick={() => setPrev(null)}>Cancel</button>
                  <button className="btn primary" disabled={!prev.parsed.ok.length} onClick={run}>Import {prev.parsed.ok.length}</button>
                </div>
              </div>
            )}
          </div>
        ))}
        <h2 style={{ margin: '12px 4px 0' }}>Export to Excel</h2>
        <div className="card form">
          <div className="grid2">
            <button className="btn" onClick={() => void exportParties()}>Parties with balance</button>
            <button className="btn" onClick={() => void exportItems()}>Items with stock</button>
          </div>
          <div className="small muted">Bills (same columns as the import file, so they can be moved to another firm or phone):</div>
          <PeriodBar value={p} onChange={setP} />
          <button className="btn" onClick={exportBills}>Bills of this period</button>
          <div className="small muted">Every report (ledger, trial balance, P&L, balance sheet, day book, stock, GST) also has its own Excel button.</div>
        </div>
      </div>
    </>
  )
}
