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
  // '/' for admin-elanfitness.web.app; '/studio/' for the copy inside the member app.
  base: process.env.STUDIO_BASE || '/',
  plugins: [react()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../src', import.meta.url)) } },
  server: {
    port: 5191,
    fs: { allow: ['..'] },
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
})
