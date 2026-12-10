import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The SPA is a separate build from tsup's server/browser entries; the server
// plugin serves `dist/spa`. No inline code, so the strict SPA CSP holds.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/admin/',
  plugins: [react()],
  // Instance builds (`csp build-admin`) alias this to the generated module list.
  resolve: {
    alias: {
      'csp-admin-modules': fileURLToPath(
        new URL('./src/no-modules.ts', import.meta.url),
      ),
    },
  },
  build: {
    outDir: '../dist/spa',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: { polyfill: false },
  },
});
