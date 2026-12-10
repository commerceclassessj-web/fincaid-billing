import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `npm run build:single` makes one self-contained HTML file that opens by
// double-click, fully offline (used for laptop testing).
// `npm run build:activator` makes the owner's offline Admin Activator file. It is never part of the app or the website.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), ...(mode === 'single' || mode === 'activator' ? [viteSingleFile()] : [])],
  build: mode === 'single'
    ? { outDir: 'dist-single', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 5000 }
    : mode === 'activator'
      ? { outDir: 'dist-activator', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 5000, rollupOptions: { input: 'activator.html' } }
      : { chunkSizeWarningLimit: 2000 },
}))
