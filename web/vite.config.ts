import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['mark.svg', 'logo.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/', name: '5.0 Lab Inventory', short_name: '5.0 Lab', description: 'Inventory and project records for the 5.0 Lab, NIAT x CDU',
        start_url: '/', scope: '/', display: 'standalone', background_color: '#490a0b', theme_color: '#490a0b',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Scan a packet', url: '/scan', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Record a return', url: '/returns', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // Only the app itself is cached. Lab data is never stored by the service worker, so stale stock cannot pass for current.
        runtimeCaching: [],
      },
    }),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  build: { chunkSizeWarningLimit: 700 },
});
