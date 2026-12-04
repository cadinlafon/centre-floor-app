import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Élan Admin (admin-elanfitness.web.app): every admin tool — the member app's admin
// pages and the Live Control Center — in one app. It shares the repo's node_modules and
// .env, and imports shared code from the member app's src/ through the `@shared` alias.
// No service worker: a stale cached control panel is worse than a reload.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  envDir: fileURLToPath(new URL('..', import.meta.url)),
  plugins: [react()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../src', import.meta.url)) } },
  server: {
    port: 5191,
    fs: { allow: ['..'] },
    proxy: { '/.netlify/functions': { target: 'http://127.0.0.1:8888', changeOrigin: true, secure: false } },
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
})
