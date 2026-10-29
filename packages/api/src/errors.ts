// Every way an API call can fail, as plain data.
//
// A call ends in one of three ways (learning/06, "three outcomes"):
// 1. 2xx: the server answered and did it.
// 2. 4xx/5xx: the server (or a proxy in front of it) answered "no" or "not now".
//    openapi-fetch returns this as a value: { error, response }.
// 3. No answer at all: offline, connection reset, timed out, cancelled. fetch throws.
//
// This file turns cases 2 and 3 into one type, ApiFailure, so callers handle every failure
// in one switch. It is plain data, not an Error subclass: reducers and React state hold
// it, tests compare it with toEqual, and it can be logged or persisted as JSON.
// toProblem() then turns any ApiFailure into the { code, status, retryable } that the
// domain reducers (payProblemToEvent) already understand.

import type { Problem as ReducerProblem } from '@mensa/domain';
import type { Problem } from './types';

/** Why an API call failed. `kind` says whether the server answered. */
export type ApiFailure =
  /** The server (or a proxy) answered with an error status. `problem` is always filled. */
  | { kind: 'http'; problem: Problem }
  /** No answer: offline, DNS failure, connection reset. The request may or may not have arrived. */
  | { kind: 'network'; cause: unknown }
  /** We stopped waiting (our own time limit). The request may or may not have arrived. */
  | { kind: 'timeout' }
  /** The caller cancelled (screen closed, query cancelled). The request may or may not have arrived. */
  | { kind: 'aborted' };

/** Codes for the transport failures the server documents, by HTTP status. */
const TRANSPORT_CODES: Readonly<Record<number, string>> = {
  502: 'connection_dropped',
  503: 'unavailable',
  504: 'timeout',
};

/**
 * Reads an error answer into a Problem.
 *
 * `body` is what openapi-fetch put into `error`: the parsed JSON when the body was JSON,
 * the raw text when it was not (e.g. an HTML page from a proxy), or undefined when empty.
 * openapi-fetch has already read the body, so this takes the body, not the Response.
 *
 * A body that is not a problem (no string `code`) is replaced by one built from the status:
 * 502 → connection_dropped, 503 → unavailable, 504 → timeout (all retryable, as the server
 * documents them); any other status → `http_<status>`, retryable only for 5xx.
 */
export function parseProblem(status: number, body: unknown): Problem {
  if (isRecord(body) && typeof body.code === 'string') {
    return {
      code: body.code,
      status: typeof body.status === 'number' ? body.status : status,
      retryable: typeof body.retryable === 'boolean' ? body.retryable : status >= 500,
      title: typeof body.title === 'string' ? body.title : body.code,
      detail: typeof body.detail === 'string' ? body.detail : null,
    };
  }
  const transportCode = TRANSPORT_CODES[status];
  const code = transportCode ?? `http_${status}`;
  return {
    code,
    status,
    retryable: transportCode !== undefined || status >= 500,
    title: code,
    // A proxy's HTML page is not useful to show, and may be long: leave it out.
    detail: null,
  };
}

/** An error answer as an ApiFailure. Pass `error` and `response` from an openapi-fetch result. */
export function failureFromResponse(response: Response, body: unknown): ApiFailure {
  return { kind: 'http', problem: parseProblem(response.status, body) };
}

/**
 * What fetch threw, as an ApiFailure. Called in a `catch` around an openapi-fetch call.
 * Checks the error's `name` instead of `instanceof DOMException`, because React Native's
 * fetch may reject with a plain Error named 'AbortError'.
 * - 'TimeoutError' (from AbortSignal.timeout) → timeout
 * - 'AbortError' (from AbortController.abort()) → aborted
 * - anything else (TypeError 'Network request failed', ...) → network
 */
export function failureFromThrown(error: unknown): ApiFailure {
  const name = isRecord(error) && typeof error.name === 'string' ? error.name : '';
  if (name === 'TimeoutError') return { kind: 'timeout' };
  if (name === 'AbortError') return { kind: 'aborted' };
  return { kind: 'network', cause: error };
}

/**
 * Any failure as the { code, status, retryable } the domain reducers read.
 * Failures without an answer get the codes the server uses for the same situation, so
 * payProblemToEvent treats them alike: no answer = outcome unknown = check, replay the same key.
 * `status: 0` means "no HTTP status" (as in browsers' fetch for a network error).
 */
export function toProblem(failure: ApiFailure): ReducerProblem {
  switch (failure.kind) {
    case 'http':
      return {
        code: failure.problem.code,
        status: failure.problem.status,
        retryable: failure.problem.retryable,
      };
    case 'network':
      return { code: 'connection_dropped', status: 0, retryable: true };
    case 'timeout':
      return { code: 'timeout', status: 0, retryable: true };
    case 'aborted':
      // Not a server code. retryable: true makes payProblemToEvent read it as "lost"
      // (outcome unknown), which is right: the request may have reached the server.
      return { code: 'aborted', status: 0, retryable: true };
  }
}

/**
 * True when the server answered a repeated Idempotency-Key with the stored original answer
 * (response header `Idempotent-Replayed: true`). The body is then the ORIGINAL result, which
 * may be older than the payment's current state, so the caller should read it again.
 */
export function isReplayed(response: Response): boolean {
  return response.headers.get('Idempotent-Replayed')?.toLowerCase() === 'true';
}

/** One short line for logs, e.g. "http 503 unavailable (retryable)" or "network: TypeError". */
export function describeFailure(failure: ApiFailure): string {
  switch (failure.kind) {
    case 'http': {
      const { status, code, retryable } = failure.problem;
      return `http ${status} ${code}${retryable ? ' (retryable)' : ''}`;
    }
    case 'network': {
      const { cause } = failure;
      const name = isRecord(cause) && typeof cause.name === 'string' ? cause.name : typeof cause;
      return `network: ${name}`;
    }
    case 'timeout':
      return 'timeout';
    case 'aborted':
      return 'aborted';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
