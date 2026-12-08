import { useLayoutEffect, useRef, useState } from 'react'
import type { DocData } from '../templates/doc'
import { DocRenderer } from '../templates/Templates'
import { TEMPLATE_LIST } from '../templates/list'

/** Renders a document scaled to fit its container (for previews). */
export function ScaledDoc({ d }: { d: DocData }) {
  const wrap = useRef<HTMLDivElement>(null)
  const doc = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.4)
  const [h, setH] = useState(0)
  const w = TEMPLATE_LIST.find((t) => t.id === d.settings.template)?.widthPx ?? 794
  useLayoutEffect(() => {
    const fit = () => {
      if (!wrap.current || !doc.current) return
      const s = Math.min(1, (wrap.current.clientWidth - 16) / w)
      setScale(s); setH(doc.current.offsetHeight * s)
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (wrap.current) ro.observe(wrap.current)
    if (doc.current) ro.observe(doc.current)
    return () => ro.disconnect()
  }, [w])
  return (
    <div className="doc-wrap" ref={wrap}>
      <div style={{ height: h || undefined, overflow: 'hidden' }}>
        <div className="doc-scale" style={{ transform: `scale(${scale})`, width: w }}>
          <div ref={doc} style={{ width: 'fit-content' }}><DocRenderer d={d} /></div>
        </div>
      </div>
    </div>
  )
}
