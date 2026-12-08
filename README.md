# Fincaid Billing (working name)

Offline GST billing, stock and accounting app for small traders. Android-first;
tested in a laptop browser first. "Fincaid Billing" is a temporary name: change
it in `src/config/brand.ts`.

## Run on a laptop

- Developers: `npm install`, then `npm run dev` and open the shown address.
- Testers: `npm run build:single` makes `dist-single/index.html`, one file that
  opens by double-click in Chrome or Edge and works fully offline. Data stays in
  that browser on that computer; use More > Backup to save a backup file.

## Tech

- React + TypeScript + Vite. Android build will use Capacitor (same code).
- Each firm is a separate SQLite database (sql.js / WebAssembly) saved in
  IndexedDB in the browser; on Android it will be saved to app storage.
- GST rules: `src/lib/gst.ts` (GSTIN check, states, amount in words, FY) and
  `src/lib/tax.ts` (CGST/SGST/IGST, inclusive prices, composition, round off).
  Unit tests: `npm test`.
- Invoice templates: `src/templates/` (Classic A4, Modern A4, Minimal A4,
  Compact A5, Thermal 80 mm and 58 mm). PDF and image export in
  `src/lib/exporter.ts`.

## Phases

1. Done: core app (firms, setup, parties, items, stock, sales, purchases,
   returns, quotations, challans, invoice templates, PDF/image/print, backup file).
2. Next: accounting (payments in/out, expenses, cash and bank, ledgers, P&L).
3. GST reports (GSTR-1, 3B, JSON/Excel export, 2A/2B import and matching,
   e-invoice and e-way bill JSON), bulk B2C invoices and Excel invoice import.
4. Backup to Google Drive, licensing (offline keys, Admin Activator), Android APK.
