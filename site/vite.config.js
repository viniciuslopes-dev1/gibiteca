import { defineConfig } from 'vite';

// Landing page. Sai em dist/conheca, ao lado do app, e é montada depois dele
// para não entrar no cache offline do PWA.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  build: { outDir: process.env.SAIDA || '../dist/conheca', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 800, assetsInlineLimit: 0 },
});
