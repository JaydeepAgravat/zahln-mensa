// Vite's config for the finance dashboard: `vite` (dev server), `vite build` (the static site
// in dist/ for Cloudflare Pages, S11) and `vite preview` (serves dist/ locally). Vitest reads
// this file too; its default Node environment is what the tests want (they test pure files).
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * The headers of the `/*` rule in public/_headers, the file Cloudflare Pages applies to every
 * response. `vite preview` sends the same ones, so a CSP violation shows up locally before a
 * deploy, and the policy lives in one file. Only that rule's `Name: value` lines are read;
 * comments and blank lines are skipped, as Pages does.
 */
function pagesHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  let inAllPaths = false;
  for (const raw of readFileSync(new URL('public/_headers', import.meta.url), 'utf8').split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    // An unindented line starts a rule for a path; only `/*` matters here.
    if (!/^\s/.test(raw)) {
      inAllPaths = line === '/*';
      continue;
    }
    const colon = line.indexOf(':');
    if (inAllPaths && colon > 0) {
      headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
  }
  return headers;
}

export default defineConfig({
  // JSX and React Fast Refresh (an edited component updates in place and keeps its state).
  plugins: [react()],
  // strictPort: fail if the port is taken, instead of quietly moving to 5174, so the URL in
  // the README is always the right one. The dev server gets no CSP: Vite injects inline
  // scripts and styles there (Fast Refresh, CSS hot reload) that the policy would block.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true, headers: pagesHeaders() },
  build: {
    outDir: 'dist',
    // No source maps in the public site for now. Sentry (day 4) will upload them to Sentry
    // instead, and keep them out of what the browser can download.
    sourcemap: false,
  },
});
