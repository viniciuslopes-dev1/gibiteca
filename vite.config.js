import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { buildCsp } from './src/lib/csp.js';
import { SUPABASE_URL } from './src/lib/projeto.js';

// Só no build: o servidor de desenvolvimento do Vite precisa de scripts embutidos na página.
const cspPlugin = (url) => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp(url) }, injectTo: 'head-prepend' }],
  },
});

// base relativo: funciona na raiz (Vercel/Netlify) e em subpasta (GitHub Pages)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    cspPlugin(loadEnv(mode, process.cwd()).VITE_SUPABASE_URL || SUPABASE_URL),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'logo.svg', 'libarchive/*'],
      manifest: {
        name: 'HQverso',
        short_name: 'HQverso',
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
        // IA dos balões: WebAssembly do onnxruntime (15 MB), detector (2,4 MB) e nitidez (1,2 MB)
        // baixam só quando o modo balão é usado e depois ficam no cache (offline)
        globIgnores: ['**/ort-wasm*.wasm', '**/*.onnx', '**/*.bin'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/assets\/(ort-wasm[^/]*\.wasm|text-det[^/]*\.onnx|balloon-sharp[^/]*\.bin)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'baloes-ia', expiration: { maxEntries: 8 } },
          },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
}));
