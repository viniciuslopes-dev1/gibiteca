import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// base relativo: funciona na raiz (Vercel/Netlify) e em subpasta (GitHub Pages)
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'libarchive/*'],
      manifest: {
        name: 'Gibiteca',
        short_name: 'Gibiteca',
        description: 'Sua estante de HQs: CBZ, CBR, CB7, CBT e PDF',
        lang: 'pt-BR',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        background_color: '#0b0b10',
        theme_color: '#0b0b10',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,wasm,woff2}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        // detector de balões (IA): WebAssembly do onnxruntime (15 MB), detector de
        // texto (2,4 MB) e IA de balões (27 MB)
        // baixam só quando o modo balão é usado e depois ficam no cache (offline)
        globIgnores: ['**/ort-wasm*.wasm', '**/*.onnx'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/assets\/(ort-wasm[^/]*\.wasm|(text-det|balloon-seg)[^/]*\.onnx)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'baloes-ia', expiration: { maxEntries: 6 } },
          },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
