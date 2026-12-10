import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The SPA is a separate build from tsup's server/browser entries; the server
// plugin serves `dist/spa`. No inline code, so the strict SPA CSP holds.
export default defineConfig({
  root: 'spa',
  base: '/admin/',
  plugins: [react()],
  build: {
    outDir: '../dist/spa',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
