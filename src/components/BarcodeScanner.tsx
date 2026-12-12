import { useEffect, useRef, useState } from 'react'
import { Sheet } from './ui'

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf']

/** Camera scan with the phone's built-in barcode reader. A USB/Bluetooth scanner types into the field instead. */
export function BarcodeScanner({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState('')
  const [typed, setTyped] = useState('')
  const cb = useRef(onCode)
  cb.current = onCode
  useEffect(() => {
    let stream: MediaStream | null = null
    let stop = false
    const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }
    void (async () => {
      if (!W.BarcodeDetector) { setErr('Camera scanning is not available here. Type the code, or use a barcode scanner.'); return }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (!video.current) return
        video.current.srcObject = stream
        await video.current.play()
        const det = new W.BarcodeDetector({ formats: FORMATS })
        while (!stop) {
          const found = await det.detect(video.current).catch(() => [])
          if (found[0]?.rawValue) { navigator.vibrate?.(80); cb.current(found[0].rawValue); return }
          await new Promise((r) => setTimeout(r, 250))
        }
      } catch { setErr('Camera permission is needed to scan. You can also type the code.') }
    })()
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return (
    <Sheet title="Scan barcode" onClose={onClose}>
      <div className="form">
        {err ? <div className="banner info">{err}</div> : <video ref={video} playsInline muted style={{ width: '100%', borderRadius: 12, background: '#000', maxHeight: 280 }} />}
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" aria-label="Barcode number" placeholder="Or type the code" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && typed.trim()) onCode(typed.trim()) }} />
          <button className="btn" disabled={!typed.trim()} onClick={() => onCode(typed.trim())}>Use</button>
        </div>
      </div>
    </Sheet>
  )
}
