import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// base relativo: funciona na raiz (Vercel/Netlify) e em subpasta (GitHub Pages)
const copy = process.env.VITE_APP === 'copia'; // igual a src/lib/appId.js
const name = copy ? 'HQverso Cópia' : 'HQverso';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'logo.svg', 'libarchive/*'],
      manifest: {
        name,
        short_name: name,
        description: 'Sua estante de HQs: CBZ, CBR, CB7, CBT e PDF',
        lang: 'pt-BR',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        background_color: '#140e28',
        theme_color: '#140e28',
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
        navigateFallbackDenylist: [/\/conheca(\/|$)/], // a landing page (site/) não é o app
        // IA dos balões: WebAssembly do onnxruntime (15 MB), detector (2,4 MB) e nitidez (1,2 MB)
        // baixam só quando o modo balão é usado e depois ficam no cache (offline)
        globIgnores: ['**/ort-wasm*.wasm', '**/*.onnx', '**/*.bin'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/assets\/(ort-wasm[^/]*\.wasm|text-det[^/]*\.onnx|balloon-sharp[^/]*\.bin)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'baloes-ia', expiration: { maxEntries: 8 } },
          },
          {
            // capas da estante: o link assinado muda toda semana, a imagem não.
            // Mesmo nome de src/lib/cache.js, que apaga tudo ao sair da conta
            urlPattern: ({ url }) => /\/storage\/v1\/object\/sign\/comics\/.*\/cover\.jpg$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: (copy ? 'hqcopia' : 'gibiteca') + '-capas', matchOptions: { ignoreSearch: true }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
