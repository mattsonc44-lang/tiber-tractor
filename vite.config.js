import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Tiber Tractor Work Orders',
        short_name: 'Tiber Work Orders',
        description: 'Tiber Tractor Co. — service work orders',
        theme_color: '#1c4e9a',
        background_color: '#f2f5f9',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,png,svg}'],
        navigateFallback: null,
        globIgnores: ['**/index.html']
      }
    })
  ],
  build: { sourcemap: 'hidden' }
})
