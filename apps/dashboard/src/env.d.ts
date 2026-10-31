// The VITE_* variables this app reads from import.meta.env. Vite puts only variables that start
// with VITE_ into the browser bundle (anything else in .env stays on the build machine), and
// replaces each one with its value at build time.
interface ImportMetaEnv {
  /** The API root, e.g. 'https://dev.zahln.de'. Unset: ZAHLN's test server. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
