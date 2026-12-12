import writeXlsxFile from 'write-excel-file/browser'
import { shareFile } from './exporter'

export type XCell = string | number | null
export interface XSheet { name: string; head: string[]; rows: XCell[][]; title?: string }

/** Builds a workbook (one sheet per section) and shares or downloads it. */
export async function saveExcel(sheets: XSheet[], fileName: string, shareText = fileName) {
  const data = sheets.map((s) => {
    const rows = [] as { value?: string | number; type?: StringConstructor | NumberConstructor; fontWeight?: 'bold' }[][]
    if (s.title) rows.push([{ value: s.title, type: String, fontWeight: 'bold' }], [])
    if (s.head.length) rows.push(s.head.map((h) => ({ value: h, type: String, fontWeight: 'bold' as const })))
    for (const r of s.rows) rows.push(r.map((c) => (c === null || c === '' ? {} : typeof c === 'number' ? { value: c, type: Number } : { value: c, type: String })))
    return { data: rows, sheet: s.name.slice(0, 31), columns: Array.from({ length: Math.max(s.head.length, ...s.rows.slice(0, 200).map((r) => r.length)) }, (_, i) => ({ width: Math.max(10, Math.min(40, Math.max((s.head[i] ?? '').length, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? '').length)) + 2)) })) }
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = await writeXlsxFile(data as any).toBlob()
  return shareFile(blob, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`, shareText)
}

export async function saveJson(obj: unknown, fileName: string, shareText = fileName) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' })
  return shareFile(blob, fileName, shareText)
}
