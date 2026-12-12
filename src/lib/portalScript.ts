/*
 * Helper that runs INSIDE the government portal page (in-app WebView on Android).
 * It only works on the official portal hosts. It fills the saved login, leaves captcha/OTP to the user,
 * attaches the bill's JSON to the bulk-upload file field, and reads the IRN / e-way bill number back.
 * Portal pages are matched by text and field names, so small design changes are tolerated; a
 * "Report page" button captures the page layout (never values) when something does not match.
 */

export interface HelperConfig {
  kind: 'ewb' | 'einv'
  user: string
  pass: string
  fileName: string
  json: string
  docNo: string
  anyHost?: boolean   // tests only
}

type Msg = Record<string, unknown>

/* eslint-disable */
function helper(C: HelperConfig) {
  const w = window as any
  if (!C.anyHost && !/(^|\.)(gst\.gov\.in|ewaybillgst\.gov\.in|ewaybill\.nic\.in|nic\.in)$/.test(location.hostname)) return
  if (w.__fcb) { w.__fcb.step(); return }
  const send = (d: Msg) => { try { w.mobileApp && w.mobileApp.postMessage({ detail: d }) } catch (e) { /* ignore */ } }
  const vis = (el: Element | null | undefined): el is HTMLElement => !!el && (el as HTMLElement).offsetParent !== null
  const attr = (el: Element) => `${el.getAttribute('name') || ''} ${el.id || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase()
  const setVal = (el: HTMLInputElement, v: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const inputs = () => Array.from(document.querySelectorAll('input')).filter(vis) as HTMLInputElement[]

  // floating guide bar
  const bar = document.createElement('div')
  bar.setAttribute('style', 'position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;background:#3730A3;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:12px;box-shadow:0 4px 18px rgba(0,0,0,.3);display:flex;gap:8px;align-items:center')
  const txt = document.createElement('div'); txt.style.flex = '1'
  const rep = document.createElement('button'); rep.textContent = 'Report page'
  rep.setAttribute('style', 'background:#fff;color:#3730A3;border:0;border-radius:8px;padding:6px 8px;font-weight:600')
  bar.append(txt, rep)
  const say = (t: string) => { txt.textContent = t; if (!bar.isConnected && document.body) document.body.appendChild(bar) }

  rep.onclick = () => {
    const pick = (sel: string) => Array.from(document.querySelectorAll(sel)).filter(vis).slice(0, 80)
    send({
      type: 'diag', url: location.href, title: document.title,
      inputs: pick('input,select,textarea').map((e) => ({ tag: e.tagName, type: (e as HTMLInputElement).type, name: e.getAttribute('name'), id: e.id, ph: e.getAttribute('placeholder') })),
      clicks: pick('a,button,input[type=submit],input[type=button],li').map((e) => (e.textContent || (e as HTMLInputElement).value || '').trim().replace(/\s+/g, ' ').slice(0, 60)).filter(Boolean),
      tables: Array.from(document.querySelectorAll('table')).slice(0, 5).map((t) => Array.from(t.querySelectorAll('tr')).slice(0, 3).map((r) => (r.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160))),
    })
    say('Page details sent to the app. You can carry on by hand.')
  }

  let sent = false
  let navTried = false
  let fileDone = false

  function readResult() {
    if (sent) return
    const rows = (Array.from(document.querySelectorAll('tr')) as HTMLTableRowElement[]).filter((r) => (r.textContent || '').indexOf(C.docNo) >= 0)
    const zone = rows.length
      ? rows.map((r) => Array.from(r.cells).map((c) => (c.textContent || '').trim()).join(' | ')).join(' || ')
      : (document.body.innerText.indexOf(C.docNo) >= 0 ? document.body.innerText : '')
    if (!zone) return
    if (C.kind === 'einv') {
      const irn = zone.match(/\b[0-9a-f]{64}\b/i)
      if (!irn) return
      const ack = zone.match(/\b1\d{14}\b/)
      const dt = zone.match(/\b\d{2}[\/-]\d{2}[\/-]\d{4}(\s+\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?)?/i)
      const jwt = document.body.innerText.match(/eyJ[\w-]{10,}\.[\w-]{20,}\.[\w-]{10,}/)
      sent = true
      send({ type: 'result', irn: irn[0], ackNo: ack ? ack[0] : '', ackDt: dt ? dt[0] : '', signedQr: jwt ? jwt[0] : '' })
      say('IRN received. Saving it on the bill…')
    } else {
      const ewb = zone.match(/\b\d{12}\b/)
      if (!ewb) return
      const dates = zone.match(/\d{2}[\/-]\d{2}[\/-]\d{4}(\s+\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?)?/gi) || []
      sent = true
      send({ type: 'result', ewbNo: ewb[0], ewbDt: dates[0] || '', ewbValid: dates[1] || '' })
      say('E-way bill number received. Saving it on the bill…')
    }
  }

  function step() {
    if (!document.body) return
    readResult()
    if (sent) return
    const all = inputs()
    const pw = all.find((e) => e.type === 'password')
    if (pw) {
      const user = all.find((e) => e !== pw && (e.type === 'text' || e.type === 'email' || !e.type) && /user|login|uname|name/.test(attr(e)) && !/captcha|otp/.test(attr(e)))
        || all.find((e) => e !== pw && e.type === 'text' && !/captcha|otp/.test(attr(e)))
      if (user && !user.value && C.user) setVal(user, C.user)
      if (!pw.value && C.pass) setVal(pw, C.pass)
      const cap = all.find((e) => /captcha|captch|verif|security code/.test(attr(e)))
      if (cap && document.activeElement !== cap && !cap.value) cap.focus()
      say(cap ? 'Login filled. Type the captcha shown and tap Login.' : 'Login filled. Tap Login.')
      return
    }
    const otp = all.find((e) => /otp/.test(attr(e)))
    if (otp) { say('Type the OTP sent to your registered mobile and continue.'); return }
    const file = Array.from(document.querySelectorAll('input[type=file]'))[0] as HTMLInputElement | undefined
    if (file) {
      if (!fileDone) {
        try {
          const dt = new DataTransfer()
          dt.items.add(new File([C.json], C.fileName, { type: 'application/json' }))
          file.files = dt.files
          file.dispatchEvent(new Event('input', { bubbles: true }))
          file.dispatchEvent(new Event('change', { bubbles: true }))
          fileDone = true
        } catch (e) { say('Could not attach the file automatically. Report page so it can be fixed.'); return }
      }
      say(C.kind === 'einv' ? 'Bill attached. Tap Upload, then Confirm / Generate.' : 'Bill attached. Tap Upload, then Generate.')
      return
    }
    const loggedIn = /logout|log out|sign out/i.test(document.body.innerText)
    const els = Array.from(document.querySelectorAll('a,button,li,span')).filter(vis) as HTMLElement[]
    if (!loggedIn) {
      const lh = els.filter((e) => /^\s*(login|log in|sign in)\s*$/i.test(e.textContent || ''))
      const login = lh.find((e) => !lh.some((o) => o !== e && e.contains(o)))
      if (login && !navTried) { navTried = true; login.click(); say('Opening login…'); return }
      say('Open the login page.')
      return
    }
    const want = C.kind === 'einv' ? /bulk\s*(upload|generat)/i : /(generate\s*bulk|bulk\s*generat|bulk\s*upload)/i
    // innermost clickable element whose own text matches (an <a> inside an <li>, not the <li>)
    const hits = els.filter((e) => want.test(e.textContent || '') && (e.textContent || '').length < 60)
    const link = hits.find((e) => !hits.some((o) => o !== e && e.contains(o)))
    if (link && !navTried) { navTried = true; say('Opening bulk upload…'); link.click(); return }
    say(C.kind === 'einv' ? 'Open e-Invoice → Bulk Upload from the menu.' : 'Open e-Waybill → Generate Bulk from the menu.')
  }

  w.__fcb = { step }
  let t: number | undefined
  new MutationObserver(() => { clearTimeout(t); t = window.setTimeout(step, 400) }).observe(document.documentElement, { childList: true, subtree: true, characterData: true })
  step()
}
/* eslint-enable */

export const helperScript = (c: HelperConfig) => `(${helper.toString()})(${JSON.stringify(c)});`
