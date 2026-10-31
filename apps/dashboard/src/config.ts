// The dashboard's fixed settings. Nothing here is secret: it ships in the public bundle.
import { version } from '../package.json';

export const config = {
  /** The API root. VITE_API_URL can point a build somewhere else; default ZAHLN's test server. */
  apiBaseUrl: import.meta.env.VITE_API_URL ?? 'https://dev.zahln.de',
  /** Our candidate id from ZAHLN; the server keeps each candidate's data apart by it. */
  candidateId: 'c_d5dd98b5da',
  /**
   * Sent as X-App-Version on every request, from package.json. A named import from JSON:
   * Vite then puts only this one string into the bundle, not the whole package.json.
   */
  appVersion: version,
} as const;
