import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// In dev, Vite serves the UI on 5173 and forwards the API and the WebSocket to the server,
// which accepts this origin only when started with OREILLE_DEV_ORIGIN (scripts/dev.mjs).
export default defineConfig({
  plugins: [svelte()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:4400',
      '/ws': { target: 'ws://127.0.0.1:4400', ws: true },
    },
  },
  build: {
    target: 'es2022',
    // No inline assets: the CSP is default-src 'self'.
    assetsInlineLimit: 0,
    cssCodeSplit: false,
  },
});
