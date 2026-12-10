import { uqcOf } from '../db/gstReports'
import type { EinvInfo, FirmProfile, Party, PartySnapshot, TransportInfo, Voucher, VoucherLine } from '../db/types'
import { round2 } from './gst'

/*
 * Offline JSON for the government portals. Nothing is sent from the app: the user uploads the file
 * on einvoice1.gst.gov.in (Bulk upload) or ewaybillgst.gov.in (Bulk generation), then brings the
 * IRN / e-way bill number back into the bill.
 */

const r = round2
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const cut = (s: string | null | undefined, n: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const pin = (s: string | null | undefined) => Number(String(s ?? '').replace(/\D/g, '').slice(0, 6)) || 0
const addr = (s: string | null | undefined) => {
  const t = (s ?? '').replace(/\s*\n\s*/g, ', ').trim()
  return [t.slice(0, 100), t.slice(100, 200)]
}

export interface EinvInput { v: Voucher; lines: VoucherLine[]; profile: FirmProfile; party: PartySnapshot; partyRec: Party | null }

export const EINV_TYPES = ['sale', 'sale_return', 'purchase_return'] as const
export const EWB_TYPES = ['sale', 'purchase_return', 'challan'] as const

export const parseEinv = (v: Voucher): EinvInfo => { try { return v.einv ? JSON.parse(v.einv) : {} } catch { return {} } }

/** Why an e-invoice cannot be made for this bill, or null. */
export function einvBlock(x: EinvInput): string | null {
  if (x.profile.gstType !== 'regular') return 'Only regular GST firms issue e-invoices'
  if (!(EINV_TYPES as readonly string[]).includes(x.v.type)) return 'E-invoice is only for invoices, credit notes and debit notes'
  if (x.v.tax_mode === 'none') return 'Bill of supply needs no e-invoice'
  if (!x.party.gstin || x.party.gstin.length !== 15) return 'E-invoice is needed only for B2B bills (buyer GSTIN missing)'
  if (!x.profile.pincode) return 'Add your pincode in Firm profile'
  if (!(x.partyRec?.pincode)) return 'Add the party’s pincode first'
  if (x.lines.some((l) => l.kind !== 'charge' && !l.hsn)) return 'Every item needs an HSN/SAC code'
  return null
}

function unitPrice(l: VoucherLine) {
  return l.price_incl_tax ? r(l.rate / (1 + (l.gst_rate + l.cess_rate) / 100)) : l.rate
}

export function buildEinvoice(x: EinvInput) {
  const { v, profile: p, party, partyRec } = x
  const items = x.lines.filter((l) => l.kind !== 'charge' || l.gst_rate)
  const otherChg = r(x.lines.filter((l) => l.kind === 'charge' && !l.gst_rate).reduce((a, l) => a + l.amount, 0))
  const firstHsn = items.find((l) => l.hsn)?.hsn ?? ''
  const [sa1, sa2] = addr(p.address)
  const [ba1, ba2] = addr(partyRec?.address ?? party.address)
  const typ = v.type === 'sale' ? 'INV' : v.type === 'sale_return' ? 'CRN' : 'DBN'
  const supTyp = party.reg_type === 'sez' ? 'SEZWOP' : party.reg_type === 'overseas' ? 'EXPWOP' : 'B2B'
  const ItemList = items.map((l, i) => {
    const hsn = l.hsn || firstHsn
    const up = unitPrice(l)
    const tot = r(up * (l.qty || 1))
    return {
      SlNo: String(i + 1), PrdDesc: cut(l.description, 300), IsServc: hsn.startsWith('99') ? 'Y' : 'N', HsnCd: hsn,
      Qty: l.qty, Unit: uqcOf(l.unit || 'OTH', hsn) === 'NA' ? 'OTH' : uqcOf(l.unit || 'OTH', hsn), UnitPrice: up, TotAmt: tot,
      Discount: Math.max(0, r(tot - l.taxable)), AssAmt: l.taxable, GstRt: l.gst_rate,
      IgstAmt: l.igst, CgstAmt: l.cgst, SgstAmt: l.sgst, CesRt: l.cess_rate, CesAmt: l.cess, CesNonAdvlAmt: 0,
      StateCesRt: 0, StateCesAmt: 0, StateCesNonAdvlAmt: 0, OthChrg: 0, TotItemVal: l.amount,
    }
  })
  const doc: Record<string, unknown> = {
    Version: '1.1',
    TranDtls: { TaxSch: 'GST', SupTyp: supTyp, RegRev: v.reverse_charge ? 'Y' : 'N', EcmGstin: null, IgstOnIntra: 'N' },
    DocDtls: { Typ: typ, No: cut(v.number, 16), Dt: dmy(v.date) },
    SellerDtls: { Gstin: p.gstin, LglNm: cut(p.legalName || p.name, 100), TrdNm: cut(p.name, 100), Addr1: sa1 || cut(p.city, 100), ...(sa2 ? { Addr2: sa2 } : {}), Loc: cut(p.city || 'NA', 50), Pin: pin(p.pincode), Stcd: p.stateCode, ...(p.phone ? { Ph: p.phone.replace(/\D/g, '').slice(-12) } : {}), ...(p.email ? { Em: p.email } : {}) },
    BuyerDtls: { Gstin: party.gstin, LglNm: cut(partyRec?.legal_name || party.name, 100), TrdNm: cut(party.name, 100), Pos: (v.place_of_supply || party.state_code).slice(0, 2), Addr1: ba1 || cut(partyRec?.city, 100) || 'NA', ...(ba2 ? { Addr2: ba2 } : {}), Loc: cut(partyRec?.city || 'NA', 50), Pin: pin(partyRec?.pincode), Stcd: party.state_code || party.gstin.slice(0, 2) },
    ItemList,
    ValDtls: {
      AssVal: r(ItemList.reduce((a, l) => a + l.AssAmt, 0)), CgstVal: r(ItemList.reduce((a, l) => a + l.CgstAmt, 0)), SgstVal: r(ItemList.reduce((a, l) => a + l.SgstAmt, 0)),
      IgstVal: r(ItemList.reduce((a, l) => a + l.IgstAmt, 0)), CesVal: r(ItemList.reduce((a, l) => a + l.CesAmt, 0)), StCesVal: 0,
      Discount: 0, OthChrg: otherChg, RndOffAmt: v.round_off, TotInvVal: v.total,
    },
  }
  if (v.ref_no && v.type !== 'sale') doc.RefDtls = { PrecDocDtls: [{ InvNo: cut(v.ref_no, 16), InvDt: dmy(v.ref_date || v.date) }] }
  return [doc]
}

export const EWB_VEHICLE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$|^TM[0-9]{6}[A-Z]$/

export function ewbBlock(x: EinvInput): string | null {
  if (!(EWB_TYPES as readonly string[]).includes(x.v.type)) return 'E-way bill is for sale bills, purchase returns and delivery challans'
  if (!x.lines.some((l) => l.kind !== 'charge' && !(l.hsn ?? '').startsWith('99'))) return 'E-way bill is only for goods'
  if (!x.profile.pincode) return 'Add your pincode in Firm profile'
  if (!x.profile.gstin) return 'Your GSTIN is needed for an e-way bill'
  if (x.lines.some((l) => l.kind !== 'charge' && !l.hsn)) return 'Every item needs an HSN code'
  return null
}

export function buildEwayBill(x: EinvInput, t: TransportInfo) {
  const { v, profile: p, party, partyRec } = x
  const goods = x.lines.filter((l) => l.kind !== 'charge' && !(l.hsn ?? '').startsWith('99'))
  const [fa1, fa2] = addr(p.address)
  const [ta1, ta2] = addr(partyRec?.address ?? party.address)
  const toState = Number((v.place_of_supply || party.state_code || p.stateCode).slice(0, 2))
  const val = (k: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'cess') => r(goods.reduce((a, l) => a + l[k], 0))
  const other = r(v.total - val('taxable') - val('cgst') - val('sgst') - val('igst') - val('cess'))
  const mainHsn = [...goods].sort((a, b) => b.taxable - a.taxable)[0]?.hsn ?? ''
  const challan = v.type === 'challan'
  const bill = {
    userGstin: p.gstin, supplyType: 'O', subSupplyType: challan ? 8 : v.type === 'purchase_return' ? 8 : 1,
    subSupplyDesc: challan ? 'Delivery challan' : v.type === 'purchase_return' ? 'Purchase return' : '',
    docType: challan ? 'CHL' : 'INV', docNo: cut(v.number, 16), docDate: dmy(v.date), transType: 1,
    fromGstin: p.gstin, fromTrdName: cut(p.name, 100), fromAddr1: fa1, fromAddr2: fa2, fromPlace: cut(p.city, 50), fromPincode: pin(p.pincode),
    fromStateCode: Number(p.stateCode), actualFromStateCode: Number(p.stateCode),
    toGstin: party.gstin && party.gstin.length === 15 ? party.gstin : 'URP', toTrdName: cut(party.name, 100), toAddr1: ta1, toAddr2: ta2,
    toPlace: cut(partyRec?.city, 50), toPincode: pin(partyRec?.pincode), toStateCode: toState, actualToStateCode: toState,
    totalValue: val('taxable'), cgstValue: val('cgst'), sgstValue: val('sgst'), igstValue: val('igst'), cessValue: val('cess'),
    TotNonAdvolVal: 0, OthValue: other, totInvValue: v.total,
    transMode: Number(t.mode), transDistance: String(Math.round(t.distance || 0)), transporterName: cut(t.transporterName, 100), transporterId: t.transporterId.toUpperCase(),
    transDocNo: cut(t.docNo, 15), transDocDate: t.docDate ? dmy(t.docDate) : '', vehicleNo: t.vehicleNo.replace(/[\s-]/g, '').toUpperCase(), vehicleType: 'R',
    mainHsnCode: Number(mainHsn) || mainHsn,
    itemList: goods.map((l, i) => ({
      itemNo: i + 1, productName: cut(l.description, 100), productDesc: cut(l.description, 100), hsnCode: Number(l.hsn) || l.hsn,
      quantity: l.qty, qtyUnit: uqcOf(l.unit || 'OTH', l.hsn), taxableAmount: l.taxable,
      sgstRate: v.tax_mode === 'intra' ? l.gst_rate / 2 : 0, cgstRate: v.tax_mode === 'intra' ? l.gst_rate / 2 : 0,
      igstRate: v.tax_mode === 'inter' ? l.gst_rate : 0, cessRate: l.cess_rate, cessNonAdvol: 0,
    })),
  }
  return { version: '1.0.0621', billLists: [bill] }
}

/** Reads IRN / Ack / signed QR / EWB from whatever the portal gave back (JSON response, bulk download row, or pasted text). */
export function readPortalReply(text: string, docNo: string): Partial<EinvInfo> {
  const out: Partial<EinvInfo> = {}
  const visit = (o: unknown, match: boolean): void => {
    if (!o || typeof o !== 'object') return
    if (Array.isArray(o)) {
      const hit = o.find((e) => JSON.stringify(e).includes(`"${docNo}"`))
      return hit ? visit(hit, true) : o.forEach((e) => visit(e, match))
    }
    const rec = o as Record<string, unknown>
    for (const [k, val] of Object.entries(rec)) {
      const key = k.toLowerCase().replace(/[^a-z]/g, '')
      if (typeof val === 'string' || typeof val === 'number') {
        const s = String(val)
        if (key === 'irn' && s.length === 64) out.irn = s
        else if (key === 'ackno') out.ackNo = s
        else if (key === 'ackdt' || key === 'ackdate') out.ackDt = s
        else if (key === 'signedqrcode') out.signedQr = s
        else if (key === 'ewbno' || key === 'ewaybillno') out.ewbNo = s
        else if (key === 'ewbdt' || key === 'ewaybilldate') out.ewbDt = s
        else if (key === 'ewbvalidtill' || key === 'validupto') out.ewbValid = s
      } else visit(val, match)
    }
  }
  try { visit(JSON.parse(text), false) } catch {
    const irn = /\b[0-9a-f]{64}\b/i.exec(text); if (irn) out.irn = irn[0]
    const jwt = /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(text); if (jwt) out.signedQr = jwt[0]
    const ewb = /\b\d{12}\b/.exec(text); if (ewb) out.ewbNo = ewb[0]
  }
  return out
}
