// One API call with a time limit, and retries for calls that are safe to repeat.
//
// openapi-fetch sends one request and waits as long as the network lets it. Around that,
// `performCall` adds:
// - a time limit per attempt (8 s by default; the pay POST passes 20 s), so a dead
//   connection ends as `timeout` instead of a spinner that never stops;
// - the caller's own cancel signal (a closed screen, a cancelled query);
// - retries with full-jitter backoff, but ONLY when the caller says the call is safe to
//   repeat (`safe: true`): GETs, and POSTs that resend the same Idempotency-Key and whose
//   caller does not count attempts itself. The pay POST is not retried here: the pay
//   reducer counts its attempts and decides (PLAN 4.1), so a second counter would hide them.
// - one silent re-login when the server no longer takes our token (401 session_expired or
//   401 unauthorized, see needsReLogin), then the same request once more. Same
//   Idempotency-Key, same body, so repeating it is always safe; the replay does not use up
//   a retry attempt.
// - one answer type, ApiResult, for every outcome.
//
// Apps call it through `api.call(...)` (see client.ts), not directly.

import { backoffMs, type Random, type Sleep } from './backoff';
import { failureFromResponse, failureFromThrown, isReplayed, type ApiFailure } from './errors';

/**
 * What an openapi-fetch call resolves to, reduced to what we read: `data` for 2xx,
 * `error` (the parsed body) otherwise, and always the Response.
 */
export type RawResult<T> =
  | { data: T; error?: never; response: Response }
  | { data?: never; error: unknown; response: Response };

/** The outcome of `api.call`: the typed body and the Response, or one ApiFailure. */
export type ApiResult<T> =
  | {
      ok: true;
      data: T;
      response: Response;
      /** The server answered a repeated Idempotency-Key with the stored original answer. */
      replayed: boolean;
    }
  | { ok: false; failure: ApiFailure };

/** Per-call choices. All optional. */
export interface CallOptions {
  /** Time limit for EACH attempt, in ms. Default 8000. The pay POST passes 20000. */
  timeoutMs?: number;
  /**
   * The caller's cancel signal. When it aborts, the call ends as `aborted`, never retried.
   * `| undefined` so helpers can pass on an optional signal of their own as it is.
   */
  signal?: AbortSignal | undefined;
  /** True when sending the request again cannot do harm: retries up to 3 attempts. */
  safe?: boolean;
  /** Overrides the number of attempts (1 = no retry). Default 3 when `safe`, else 1. */
  attempts?: number;
}

/** What performCall needs from the client, injected so tests control time and chance. */
export interface CallDeps {
  random: Random;
  sleep: Sleep;
  /**
   * Logs in again and stores the new token; true when that worked. Shared by all calls of
   * one client, so several calls that expire together cause one login. Absent: no re-login.
   */
  reLogin?: () => Promise<boolean>;
}

export const DEFAULT_TIMEOUT_MS = 8000;
export const SAFE_ATTEMPTS = 3;

/**
 * Runs `run` up to `attempts` times. `run` receives the signal to pass to openapi-fetch,
 * e.g. `(signal) => api.raw.GET('/config', { signal })`. A fresh signal per attempt.
 */
export async function performCall<T>(
  run: (signal: AbortSignal) => Promise<RawResult<T>>,
  options: CallOptions,
  deps: CallDeps,
): Promise<ApiResult<T>> {
  const attempts = options.attempts ?? (options.safe === true ? SAFE_ATTEMPTS : 1);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const callerSignal = options.signal;

  let attempt = 1;
  let reLoggedIn = false;
  for (;;) {
    const result = await attemptOnce(run, timeoutMs, callerSignal);
    if (result.ok) return result;
    const { failure } = result;

    // Token no longer taken: log in again once, then send the same request again. Not
    // counted as an attempt. At most ONE login per call (`reLoggedIn`): if the replay with
    // the fresh token is refused too, that refusal is real and goes back to the caller.
    // If the login fails we return the ORIGINAL 401: createSessionApi signs out on
    // `unauthorized`, and the pay reducer maps both codes to "signed out" and keeps the
    // intent for after the next login.
    if (needsReLogin(failure) && !reLoggedIn && deps.reLogin !== undefined) {
      reLoggedIn = true;
      if (!(await deps.reLogin())) return result;
      if (isAborted(callerSignal)) return { ok: false, failure: { kind: 'aborted' } };
      continue;
    }

    if (attempt >= attempts || !isRetryable(failure)) return result;
    await deps.sleep(backoffMs(attempt, { random: deps.random }), callerSignal);
    if (isAborted(callerSignal)) return { ok: false, failure: { kind: 'aborted' } };
    attempt += 1;
  }
}

/**
 * True for the 401s that a new login may fix: our token is no longer taken.
 *
 * Both codes, because of how the server answers an expired token (probe, 1 Nov): ONLY the
 * first request that arrives with it gets `session_expired`; every later request with the
 * same token gets `unauthorized` ("Log in first."). The apps send several requests at once
 * (the pay screen's order poll, Home's /config, History), so after ~5 min one of them gets
 * `session_expired` and its neighbours `unauthorized`. Treating only the first as "expired"
 * signed the user out while the re-login was already renewing the token.
 *
 * Never `invalid_credentials`: that is the answer to a login with a wrong password, and
 * logging in again with the same password would only ask the same question again.
 */
export function needsReLogin(failure: ApiFailure): boolean {
  return (
    failure.kind === 'http' &&
    failure.problem.status === 401 &&
    (failure.problem.code === 'session_expired' || failure.problem.code === 'unauthorized')
  );
}

/**
 * True for failures where the same request may work a moment later: no answer (network,
 * timeout), or an answer the server marks `retryable` (503 unavailable, 502, 504 ...).
 * parseProblem already marks 502/503/504 without a problem body as retryable, so a
 * problem that says `retryable: false` (e.g. 503 payments_disabled) is believed.
 * Never `aborted`: the caller asked us to stop.
 */
export function isRetryable(failure: ApiFailure): boolean {
  switch (failure.kind) {
    case 'network':
    case 'timeout':
      return true;
    case 'http':
      return failure.problem.retryable;
    case 'aborted':
      return false;
  }
}

/**
 * Reads `signal.aborted` through a function call. Written inline, TypeScript remembers an
 * earlier `false` and refuses a later check, not knowing that an await can change it.
 */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** An Error with a name, as fetch rejects with. Plain Error, so it works on Hermes too. */
function namedError(name: 'TimeoutError' | 'AbortError', message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** One attempt: its own AbortController, its own timer, both cleaned up before returning. */
async function attemptOnce<T>(
  run: (signal: AbortSignal) => Promise<RawResult<T>>,
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
): Promise<ApiResult<T>> {
  if (isAborted(callerSignal)) return { ok: false, failure: { kind: 'aborted' } };

  // One controller per attempt: an aborted signal stays aborted, so it cannot be reused.
  const controller = new AbortController();
  let timedOut = false;
  // Forward the caller's cancel to this attempt (AbortSignal.any would do this, but
  // React Native does not have it yet).
  const forwardAbort = () => {
    controller.abort(namedError('AbortError', 'The call was cancelled.'));
  };
  callerSignal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(namedError('TimeoutError', `No answer within ${timeoutMs} ms.`));
  }, timeoutMs);

  try {
    const raw = await run(controller.signal);
    // Branch on the status, not on `error`: an error answer with an empty body has
    // neither `data` nor `error`.
    if (!raw.response.ok) {
      return { ok: false, failure: failureFromResponse(raw.response, raw.error) };
    }
    // openapi-fetch types `data` only on its 2xx branch; we checked the status ourselves.
    return {
      ok: true,
      data: raw.data as T,
      response: raw.response,
      replayed: isReplayed(raw.response),
    };
  } catch (error) {
    // We know why we aborted, so we say it ourselves. Some fetch versions (React Native's)
    // reject with a generic AbortError whatever reason we gave, so the name alone is not enough.
    if (isAborted(callerSignal)) return { ok: false, failure: { kind: 'aborted' } };
    if (timedOut) return { ok: false, failure: { kind: 'timeout' } };
    return { ok: false, failure: failureFromThrown(error) };
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', forwardAbort);
  }
}
