import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // `npm run local` serves Élan Admin at /studio here too, like the live site.
  server: process.env.STUDIO_PROXY ? { proxy: { '/studio': { target: process.env.STUDIO_PROXY, ws: true } } } : undefined,
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // Push notifications: the generated service worker also loads public/push-handler.js.
      // /studio is Élan Admin, a separate page: never answer it with the member app's page.
      workbox: { importScripts: ['push-handler.js'], navigateFallbackDenylist: [/^\/studio(\/|$)/, /^\/__\//] },
      manifest: {
        name: 'Élan',
        short_name: 'Élan',
        description: 'Élan — class chat, schedule, and announcements',
        start_url: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#000000',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      }
    })
  ]
})