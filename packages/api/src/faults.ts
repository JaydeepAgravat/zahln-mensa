// Dev-only fault injection: make the network misbehave on purpose, on a real device,
// against the real server, to show that every failure path in the apps works.
//
// It is an openapi-fetch middleware, so the app code under test is exactly the production
// code: the same client, the same call(), the same reducers. Only the answers change.
// - onRequest may return a Response: openapi-fetch then skips fetch, so the server never
//   sees the request (failBefore, expireSession, a duplicate's replay). It may also never
//   settle (drop) or wait first (latency).
// - onResponse may return a different Response after the real request went out
//   (loseAfter, staleRead, a pretended /config).
//
// Two kinds of switches:
// - Per-target faults (latencyMs and the Fire switches) break the requests `match` picks.
// - Whole-app switches (appVersion, paymentsEnabled, minAppVersion) ignore `match` and apply to
//   every request to our baseUrl: they fake who the app is, or what the server's config says,
//   and the app or the server would say that on every request, not on one.
//
// Imported from '@mensa/api/faults', never from '@mensa/api', and added only in dev builds:
//   if (__DEV__) api.raw.use(createFaultMiddleware(faults, { baseUrl }));
// so production bundles do not contain this file at all.

import type { Middleware } from 'openapi-fetch';
import { sleep as realSleep, type Sleep } from './backoff';

/** How often a fault fires: never, on the next matching request only, or on every one. */
export type Fire = 'off' | 'once' | 'always';

/**
 * The switches a dev panel edits. A plain mutable object: the middleware reads it on every
 * request, so a change applies to the next request. 'once' turns itself back to 'off' after firing.
 */
export interface FaultSettings {
  /** Wait this long before sending (0 = no wait). Cancelling the request ends the wait. */
  latencyMs: number;
  /** Answer 503 unavailable WITHOUT sending: the server never saw it, nothing happened. */
  failBefore: Fire;
  /** Send for real, then hand back 504 timeout instead of the answer: money may have moved. */
  loseAfter: Fire;
  /** Never answer; the request hangs until it is aborted (our time limit or the caller). */
  drop: Fire;
  /** For a 2xx JSON body with a numeric `version`, hand back version − 1 (an old read). */
  staleRead: Fire;
  /** Answer 401 session_expired WITHOUT sending, as when the token runs out. */
  expireSession: Fire;
  /**
   * Remember the answer to each Idempotency-Key; the next request with the same key gets
   * that stored answer with `Idempotent-Replayed: true`, without sending. Mimics the server.
   */
  duplicate: Fire;
  /**
   * Answer 503 payments_disabled WITHOUT sending: the server's kill switch as seen by a pay
   * POST that got past the config check (payments switched off between the two).
   */
  paused: Fire;
  /**
   * Whole app ('' = off): send this as X-App-Version instead of the real version, so the REAL
   * server refuses the pay POST with 426 app_version_unsupported. Never uses up a 'once'.
   */
  appVersion: string;
  /** Whole app (null = the server's value): `paymentsEnabled` in every GET /config answer. */
  paymentsEnabled: boolean | null;
  /** Whole app ('' = the server's value): `minAppVersion` in every GET /config answer. */
  minAppVersion: string;
}

/** Fault names that take a Fire value (all but the latency and the whole-app switches). */
type FireName = Exclude<
  keyof FaultSettings,
  'latencyMs' | 'appVersion' | 'paymentsEnabled' | 'minAppVersion'
>;

/** All faults off. */
export function createFaultSettings(): FaultSettings {
  return {
    latencyMs: 0,
    failBefore: 'off',
    loseAfter: 'off',
    drop: 'off',
    staleRead: 'off',
    expireSession: 'off',
    duplicate: 'off',
    paused: 'off',
    appVersion: '',
    paymentsEnabled: null,
    minAppVersion: '',
  };
}

export interface FaultOptions {
  /** Our server's root. Requests anywhere else are never touched. */
  baseUrl: string;
  /** Narrow the faults to some requests, e.g. only the pay POST. Default: all of ours. */
  match?: (request: Request) => boolean;
  /** For tests. Default: a real timer. */
  sleep?: Sleep;
}

/** A stored answer for the `duplicate` fault. Bodies can be read only once, so keep text. */
interface StoredAnswer {
  status: number;
  headers: [string, string][];
  body: string;
}

/**
 * Creates the middleware. `faults` is read on every request, so the dev panel edits the
 * same object it passed in.
 */
export function createFaultMiddleware(faults: FaultSettings, options: FaultOptions): Middleware {
  const sleep = options.sleep ?? realSleep;
  // Idempotency-Key → first answer, for `duplicate`. Dev only, so it is never cleared.
  const answers = new Map<string, StoredAnswer>();

  // Ours: the whole-app switches apply. Matches: the per-target faults apply too.
  const isOurs = (request: Request) => request.url.startsWith(options.baseUrl);
  const matches = (request: Request) => options.match?.(request) ?? true;

  return {
    async onRequest({ request }) {
      if (!isOurs(request)) return undefined;

      // Whole app, before anything else: the request still goes out, as from an older app.
      // This middleware runs after the standard headers (added later with `use`), so this
      // `set` replaces the real version they wrote.
      if (faults.appVersion !== '') request.headers.set('X-App-Version', faults.appVersion);
      if (!matches(request)) return undefined;

      if (faults.latencyMs > 0) {
        await sleep(faults.latencyMs, request.signal);
        // Cancelled while waiting: fail like fetch does, with the abort reason.
        if (request.signal.aborted) throw abortReason(request.signal);
      }
      if (fires(faults, 'expireSession')) return problemResponse(401, 'session_expired', false);
      if (fires(faults, 'failBefore')) return problemResponse(503, 'unavailable', true);
      // The server's own words for its kill switch; not retryable, so the client stops at once.
      if (fires(faults, 'paused')) {
        return problemResponse(503, 'payments_disabled', false, 'Payments are paused.');
      }
      if (fires(faults, 'drop')) return hangUntilAborted(request.signal);

      const key = request.headers.get('Idempotency-Key');
      const stored = key === null ? undefined : answers.get(key);
      if (stored !== undefined && fires(faults, 'duplicate')) return replayOf(stored);
      return undefined;
    },

    async onResponse({ request, response }) {
      if (!isOurs(request)) return undefined;

      // Whole app: the /config answer with our pretended switches (undefined = unchanged).
      const pretended = await pretendConfig(request, response, faults);
      if (!matches(request)) return pretended;

      // Remember the REAL answer first, so `duplicate` + `loseAfter` together play the
      // whole story offline: the answer is lost, the same-key retry gets it replayed.
      // Only a decision (2xx, 4xx) is remembered. The spec says a 503 comes "before anything
      // happens", and after a 502/504 the server keeps the real result, not the error; so a
      // stored 5xx would be replayed to every same-key retry, which could then never succeed.
      const key = request.headers.get('Idempotency-Key');
      if (
        key !== null &&
        faults.duplicate !== 'off' &&
        response.status < 500 &&
        !answers.has(key)
      ) {
        answers.set(key, {
          status: response.status,
          headers: [...response.headers.entries()],
          body: await response.clone().text(),
        });
      }

      if (fires(faults, 'loseAfter')) return problemResponse(504, 'timeout', true);
      if (faults.staleRead !== 'off') {
        const older = await olderVersion(pretended ?? response, faults);
        if (older !== undefined) return older;
      }
      return pretended;
    },
  };
}

/** True when the fault is on; a 'once' fault switches itself off as it fires. */
function fires(faults: FaultSettings, name: FireName): boolean {
  const value = faults[name];
  if (value === 'off') return false;
  if (value === 'once') faults[name] = 'off';
  return true;
}

/** A problem+json answer shaped exactly like the server's; the title is the code unless given. */
function problemResponse(
  status: number,
  code: string,
  retryable: boolean,
  title: string = code,
): Response {
  return new Response(JSON.stringify({ code, title, status, retryable, detail: null }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

/** The stored first answer, marked as a replay the way the server marks it. */
function replayOf(stored: StoredAnswer): Response {
  const headers = new Headers(stored.headers);
  headers.set('Idempotent-Replayed', 'true');
  return new Response(stored.body, { status: stored.status, headers });
}

/** A copy of a 2xx JSON answer with `version` one lower; any other answer unchanged. */
async function olderVersion(
  response: Response,
  faults: FaultSettings,
): Promise<Response | undefined> {
  const isJson = response.headers.get('Content-Type')?.includes('json') ?? false;
  if (!response.ok || !isJson) return undefined;
  const body: unknown = await response.clone().json();
  if (typeof body !== 'object' || body === null || !('version' in body)) return undefined;
  if (typeof body.version !== 'number' || !fires(faults, 'staleRead')) return undefined;

  const headers = new Headers(response.headers);
  // The body length changes; a stale Content-Length would make the reader cut it off.
  headers.delete('Content-Length');
  return new Response(JSON.stringify({ ...body, version: body.version - 1 }), {
    status: response.status,
    headers,
  });
}

/**
 * For a 2xx JSON answer to GET /config while a config switch is set: a copy with those fields
 * replaced. Anything else: undefined (the real answer stays). The path is matched on the URL
 * text, like matchesTarget: React Native's URL class is incomplete.
 */
async function pretendConfig(
  request: Request,
  response: Response,
  faults: FaultSettings,
): Promise<Response | undefined> {
  const pretending = faults.paymentsEnabled !== null || faults.minAppVersion !== '';
  if (!pretending || request.method !== 'GET' || !/\/config([?#]|$)/.test(request.url)) {
    return undefined;
  }
  const isJson = response.headers.get('Content-Type')?.includes('json') ?? false;
  if (!response.ok || !isJson) return undefined;
  const body: unknown = await response.clone().json();
  if (typeof body !== 'object' || body === null) return undefined;

  const headers = new Headers(response.headers);
  // The body length changes; a stale Content-Length would make the reader cut it off.
  headers.delete('Content-Length');
  return new Response(
    JSON.stringify({
      ...body,
      ...(faults.paymentsEnabled !== null && { paymentsEnabled: faults.paymentsEnabled }),
      ...(faults.minAppVersion !== '' && { minAppVersion: faults.minAppVersion }),
    }),
    { status: response.status, headers },
  );
}

/** A promise that only ends when the signal aborts, rejecting like fetch does. */
function hangUntilAborted(signal: AbortSignal): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener(
      'abort',
      () => {
        reject(abortReason(signal));
      },
      { once: true },
    );
  });
}

/** The signal's reason when it is an Error, else a plain Error named AbortError (Hermes-safe). */
function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}
