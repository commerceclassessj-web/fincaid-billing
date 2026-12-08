export type BlockId = 'title' | 'firm' | 'docinfo' | 'supply' | 'billto' | 'shipto' | 'items' | 'hsn' | 'words' | 'totals' | 'terms' | 'sign'
export interface LayoutBlock { id: BlockId; half: boolean; hidden?: boolean }

export const BLOCK_LABEL: Record<BlockId, string> = {
  title: 'Title strip (GSTIN, title, copy)', firm: 'Business name and logo', docinfo: 'Invoice no. and date', supply: 'Place of supply and extra fields',
  billto: 'Bill to', shipto: 'Ship to', items: 'Items table', hsn: 'HSN tax summary', words: 'Amount in words and bank/UPI',
  totals: 'Totals', terms: 'Terms and notes', sign: 'Signature',
}
/** Blocks that must always print. */
export const REQUIRED: BlockId[] = ['title', 'firm', 'docinfo', 'billto', 'items', 'totals', 'sign']
/** Blocks that need the full page width. */
export const FULL_ONLY: BlockId[] = ['title', 'firm', 'items', 'hsn']

export const DEFAULT_LAYOUT: LayoutBlock[] = [
  { id: 'title', half: false }, { id: 'firm', half: false },
  { id: 'docinfo', half: true }, { id: 'supply', half: true },
  { id: 'billto', half: true }, { id: 'shipto', half: true },
  { id: 'items', half: false }, { id: 'hsn', half: false },
  { id: 'words', half: true }, { id: 'totals', half: true },
  { id: 'terms', half: true }, { id: 'sign', half: true },
]

/** Fills in any block missing from a saved layout (for older settings). */
export function normLayout(l?: LayoutBlock[]): LayoutBlock[] {
  if (!l?.length) return DEFAULT_LAYOUT
  const have = new Set(l.map((b) => b.id))
  return [...l.filter((b) => BLOCK_LABEL[b.id]), ...DEFAULT_LAYOUT.filter((b) => !have.has(b.id))]
}

/** Groups blocks into rows: two consecutive half blocks share a row. */
export function layoutRows(l: LayoutBlock[]): LayoutBlock[][] {
  const rows: LayoutBlock[][] = []
  const vis = l.filter((b) => !b.hidden)
  for (let i = 0; i < vis.length; i++) {
    const b = vis[i]
    if (b.half && !FULL_ONLY.includes(b.id) && vis[i + 1]?.half && !FULL_ONLY.includes(vis[i + 1].id)) { rows.push([b, vis[i + 1]]); i++ }
    else rows.push([b])
  }
  return rows
}
