import { InAppBrowser, ToolBarType } from '@capgo/inappbrowser'
import type { PluginListenerHandle } from '@capacitor/core'
import type { EinvInfo } from '../db/types'
import { kv } from './kv'
import type { PortalLogin } from './portalCreds'
import { helperScript } from './portalScript'

export const PORTAL_URL = { ewb: 'https://ewaybillgst.gov.in/Login.aspx', einv: 'https://einvoice1.gst.gov.in/' }

export interface PortalRun {
  kind: 'ewb' | 'einv'
  login: PortalLogin | undefined
  json: unknown
  docNo: string
  onResult: (r: Partial<EinvInfo>) => void
  onDiag?: () => void
}

/** Opens the portal inside the app with the helper running on every page. */
export async function runPortal(o: PortalRun) {
  const code = helperScript({ kind: o.kind, user: o.login?.user ?? '', pass: o.login?.pass ?? '', fileName: `${o.kind.toUpperCase()}_${o.docNo.replace(/[^\w-]+/g, '_')}.json`, json: JSON.stringify(o.json), docNo: o.docNo })
  const hs: PluginListenerHandle[] = []
  const done = async () => { for (const h of hs.splice(0)) await h.remove() }
  const { id } = await InAppBrowser.openWebView({
    url: PORTAL_URL[o.kind], title: o.kind === 'ewb' ? 'E-way bill portal' : 'E-invoice portal', toolbarType: ToolBarType.NAVIGATION,
    showReloadButton: true, isInspectable: false, openBlankTargetInWebView: true,
  })
  const inject = () => InAppBrowser.executeScript({ code, id }).catch(() => {})
  hs.push(await InAppBrowser.addListener('browserPageLoaded', inject))
  hs.push(await InAppBrowser.addListener('urlChangeEvent', () => { setTimeout(inject, 1200) }))
  hs.push(await InAppBrowser.addListener('messageFromWebview', async (e) => {
    const d = (e.detail ?? {}) as Record<string, unknown>
    if (d.type === 'result') {
      const { type: _t, ...r } = d
      void _t
      o.onResult(r as Partial<EinvInfo>)
      setTimeout(() => { void InAppBrowser.close({ id }).catch(() => {}); void done() }, 1500)
    } else if (d.type === 'diag') {
      const list = (await kv.get<unknown[]>('portaldiag')) ?? []
      await kv.set('portaldiag', [{ at: new Date().toISOString(), kind: o.kind, ...d }, ...list].slice(0, 20))
      o.onDiag?.()
    }
  }))
  hs.push(await InAppBrowser.addListener('closeEvent', () => { void done() }))
  setTimeout(inject, 2500)
}
