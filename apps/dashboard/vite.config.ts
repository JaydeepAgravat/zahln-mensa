// Vite's config for the finance dashboard: `vite` (dev server), `vite build` (the static site
// in dist/ for Cloudflare Pages, S11) and `vite preview` (serves dist/ locally). Vitest reads
// this file too; its default Node environment is what the tests want (they test pure files).
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // JSX and React Fast Refresh (an edited component updates in place and keeps its state).
  plugins: [react()],
  // strictPort: fail if the port is taken, instead of quietly moving to 5174, so the URL in
  // the README is always the right one.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    outDir: 'dist',
    // No source maps in the public site for now. Sentry (day 4) will upload them to Sentry
    // instead, and keep them out of what the browser can download.
    sourcemap: false,
  },
});
