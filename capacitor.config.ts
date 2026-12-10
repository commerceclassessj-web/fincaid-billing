import type { CapacitorConfig } from '@capacitor/cli'

/**
 * appId is permanent: it must never change after the first APK is shared,
 * or phones treat it as a different app and data cannot carry over.
 */
const config: CapacitorConfig = {
  appId: 'com.fincaid.billing',
  appName: 'Fincaid Billing',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    // Native HTTP lets the app call the GST portal and IFSC service without browser CORS limits.
    CapacitorHttp: { enabled: true },
    CapacitorCookies: { enabled: true },
  },
}

export default config
