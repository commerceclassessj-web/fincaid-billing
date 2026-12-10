import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { toJpeg, toPng } from 'html-to-image'
import { jsPDF } from 'jspdf'

export async function nodeToPng(node: HTMLElement): Promise<string> {
  return toPng(node, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true })
}

/** PDF sized to the document: A4/A5 pages, or one long page for thermal rolls. */
export async function nodeToPdf(node: HTMLElement, paper: 'a4' | 'a5' | 'roll'): Promise<Blob> {
  // JPEG keeps PDFs small enough to send on WhatsApp
  const png = await toJpeg(node, { pixelRatio: 2, quality: 0.85, backgroundColor: '#ffffff', cacheBust: true })
  const wPx = node.offsetWidth
  const hPx = node.offsetHeight
  if (paper === 'roll') {
    const wMm = wPx > 250 ? 80 : 58
    const hMm = (hPx / wPx) * wMm
    const pdf = new jsPDF({ unit: 'mm', format: [wMm, hMm] })
    pdf.addImage(png, 'JPEG', 0, 0, wMm, hMm)
    return pdf.output('blob')
  }
  const pdf = new jsPDF({ unit: 'mm', format: paper })
  const pw = pdf.internal.pageSize.getWidth()
  const ph = pdf.internal.pageSize.getHeight()
  const imgH = (hPx / wPx) * pw
  // Long invoices continue on more pages by shifting the same image up.
  let y = 0
  let first = true
  while (y < imgH - 1) {
    if (!first) pdf.addPage()
    pdf.addImage(png, 'JPEG', 0, -y, pw, imgH)
    y += ph
    first = false
  }
  return pdf.output('blob')
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',')
  const mime = /data:(.*?);/.exec(head)?.[1] ?? 'application/octet-stream'
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

export const isNative = () => Capacitor.isNativePlatform()

const blobToBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).split(',')[1] ?? '')
  r.onerror = () => rej(r.error)
  r.readAsDataURL(blob)
})

/** Android app: write the file to the app cache and open the system share sheet (WhatsApp, Drive, Files, Print…). */
async function shareNative(blob: Blob, filename: string, text: string) {
  const { uri } = await Filesystem.writeFile({ path: filename, data: await blobToBase64(blob), directory: Directory.Cache })
  await Share.share({ title: filename, text, files: [uri], dialogTitle: 'Send or save' }).catch((e: Error) => {
    if (!/cancel/i.test(e.message)) throw e
  })
}

export function download(blob: Blob, filename: string) {
  if (isNative()) { void shareNative(blob, filename, filename); return }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Opens the share sheet (WhatsApp, email...) where the device supports files, else downloads. */
export async function shareFile(blob: Blob, filename: string, text: string): Promise<'shared' | 'downloaded'> {
  if (isNative()) { await shareNative(blob, filename, text); return 'shared' }
  const file = new File([blob], filename, { type: blob.type })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename, text })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'
    }
  }
  download(blob, filename)
  return 'downloaded'
}

export function printWithPage(paper: 'a4' | 'a5' | 'roll', widthPx: number) {
  const style = document.createElement('style')
  style.textContent = paper === 'roll'
    ? `@page { size: ${widthPx > 250 ? 80 : 58}mm auto; margin: 0 }`
    : `@page { size: ${paper.toUpperCase()}; margin: 0 }`
  document.head.appendChild(style)
  window.print()
  setTimeout(() => style.remove(), 1000)
}

export const safeName = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_')
