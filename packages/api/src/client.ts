// The typed HTTP client for the ZAHLN Mensa API.
//
// openapi-fetch does the work: it wraps `fetch`, builds the URL from the spec's path
// template, serialises the JSON body, parses the answer, and checks all of it against the
// generated `paths` type at compile time. It never throws for an HTTP error status: every
// call resolves to `{ data, response }` (2xx) or `{ error, response }` (4xx/5xx). It only
// throws when there is no HTTP answer at all (offline, connection reset, aborted).
//
// This file adds what EVERY request needs, as one middleware:
// - X-Candidate-Id: the server keeps each candidate's data apart by this header.
// - X-App-Version: the pay POST refuses versions below /config minAppVersion (426). Sent on
//   every request because it costs nothing and the server may start checking it elsewhere.
// - Authorization: Bearer <token>, only when someone is logged in.
// - Accept: we understand JSON answers and problem+json error answers.
// And on every answer: the `Date` header goes to the ServerClock (PLAN 4.1, countdowns).
//
// What does NOT belong here: the Idempotency-Key. It belongs to one intent (one payment),
// so the caller passes it per call; the spec marks it required, so forgetting it fails tsc.

import type { ServerClock } from '@mensa/domain';
import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { paths } from './schema';

/** A `fetch` as openapi-fetch calls it: one Request in, one Response out. */
export type FetchFn = (request: Request) => Promise<Response>;

/** Everything the client needs from the app. Nothing here is hard-coded in the package. */
export interface ApiConfig {
  /** Server root without a trailing path, e.g. 'https://dev.zahln.de'. */
  baseUrl: string;
  /** Our candidate id from ZAHLN; sent as X-Candidate-Id on every request. */
  candidateId: string;
  /** This app's version, e.g. '1.0.0'; sent as X-App-Version on every request. */
  appVersion: string;
  /**
   * Returns the current access token, or null when nobody is logged in.
   * A function, not a value: it is asked on every request, so a new token after a
   * re-login is used at once, without building a new client.
   */
  getToken: () => string | null;
  /** Receives the `Date` header of every answer, to learn the server's time. */
  clock?: Pick<ServerClock, 'observe'>;
  /** Replaces the global fetch; tests pass a fake here. */
  fetch?: FetchFn;
}

/** The client: typed GET/POST methods for every path in the spec. */
export interface Api {
  /**
   * The openapi-fetch client. Example:
   * `api.raw.GET('/orders/{orderId}', { params: { path: { orderId } } })`
   * Later commits add timeouts, retries and helpers around it.
   */
  raw: Client<paths>;
}

/** The content types we can read: normal answers and problem+json error answers. */
export const ACCEPT = 'application/json, application/problem+json';

/**
 * The middleware that adds our headers to every request and reads the `Date` header
 * from every answer. Exported on its own so tests can check it in isolation.
 */
export function standardHeaders(config: ApiConfig): Middleware {
  return {
    onRequest({ request }) {
      request.headers.set('X-Candidate-Id', config.candidateId);
      request.headers.set('X-App-Version', config.appVersion);
      request.headers.set('Accept', ACCEPT);
      const token = config.getToken();
      if (token !== null && token !== '') {
        request.headers.set('Authorization', `Bearer ${token}`);
      }
      // Returning nothing keeps the (now changed) request.
      return undefined;
    },
    onResponse({ response }) {
      // Every answer counts, errors included: a 503 still carries the server's time.
      config.clock?.observe(response.headers.get('date'));
      // Returning nothing keeps the response unchanged.
      return undefined;
    },
  };
}

/** Creates the API client for one app. Call once at startup and share the result. */
export function createApi(config: ApiConfig): Api {
  const raw = createClient<paths>({
    baseUrl: config.baseUrl,
    // Without our own fetch, openapi-fetch uses globalThis.fetch (browser and React Native both have it).
    ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
  });
  raw.use(standardHeaders(config));
  return { raw };
}
