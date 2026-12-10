import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/inter/latin-800.css'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Android hardware back button: go back inside the app, leave the app from the home screen.
if (Capacitor.isNativePlatform()) {
  void CapApp.addListener('backButton', () => {
    const sheet = document.querySelector('.sheet-back') as HTMLElement | null
    if (sheet) { sheet.click(); return }
    const h = location.hash.replace(/^#/, '')
    if (h === '' || h === '/') void CapApp.exitApp()
    else history.back()
  })
}
