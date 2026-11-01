// Typed helpers for the calls that change something: log in, create an order, pay, refund.
//
// Each one fixes the two choices that must not be left to every screen:
// - whether `call` may retry it (only when nobody else counts attempts), and
// - the time limit (20 s for the pay POST: the server may take longer to decide).
// And each takes the Idempotency-Key as a plain `string`. The spec types the header as
// `string | null` (a quirk of the generator), so with raw calls a null key would compile;
// here a missing key is a compile error.
//
// GETs are in queries.ts (TanStack Query options); they all retry.

import type { Api } from './client';
import type { ApiResult } from './call';
import type {
  CreateOrder,
  CreatePayment,
  CreateRefund,
  LoginRequest,
  Order,
  Payment,
  Refund,
  Session,
} from './types';

/** The pay POST may take this long before we call the answer lost (PLAN T5). */
export const PAY_TIMEOUT_MS = 20_000;

/**
 * POST /sessions. Safe to retry: a second login only issues a second token.
 * Wrong credentials are a 401 `invalid_credentials`, which never triggers a re-login.
 */
export function login(
  api: Api,
  credentials: LoginRequest,
  signal?: AbortSignal,
): Promise<ApiResult<Session>> {
  return api.call((s) => api.raw.POST('/sessions', { body: credentials, signal: s }), {
    safe: true,
    signal,
  });
}

/**
 * POST /orders (till). Retried here: the same key returns the same order
 * (`Idempotent-Replayed`), and the till's order screen does not count attempts.
 */
export function createOrder(
  api: Api,
  input: { idempotencyKey: string; body: CreateOrder; signal?: AbortSignal },
): Promise<ApiResult<Order>> {
  return api.call(
    (s) =>
      api.raw.POST('/orders', {
        params: { header: { 'Idempotency-Key': input.idempotencyKey } },
        body: input.body,
        signal: s,
      }),
    { safe: true, signal: input.signal },
  );
}

/**
 * POST /orders/{orderId}/payments (student). ONE attempt, 20 s limit: the pay reducer
 * counts attempts and waits backoffMs(attempt) itself (PLAN 4.1), so retrying here too
 * would multiply the attempts and hide them from the state machine.
 * A 401 session_expired or unauthorized is still logged in again and replayed once (same
 * key, safe).
 */
export function payOrder(
  api: Api,
  input: { orderId: string; idempotencyKey: string; body: CreatePayment; signal?: AbortSignal },
): Promise<ApiResult<Payment>> {
  return api.call(
    (s) =>
      api.raw.POST('/orders/{orderId}/payments', {
        params: {
          path: { orderId: input.orderId },
          header: { 'Idempotency-Key': input.idempotencyKey },
        },
        body: input.body,
        signal: s,
      }),
    { timeoutMs: PAY_TIMEOUT_MS, attempts: 1, signal: input.signal },
  );
}

/**
 * POST /payments/{paymentId}/refunds (till). One attempt: the refund reducer counts
 * attempts itself, like the pay reducer.
 */
export function requestRefund(
  api: Api,
  input: { paymentId: string; idempotencyKey: string; body: CreateRefund; signal?: AbortSignal },
): Promise<ApiResult<Refund>> {
  return api.call(
    (s) =>
      api.raw.POST('/payments/{paymentId}/refunds', {
        params: {
          path: { paymentId: input.paymentId },
          header: { 'Idempotency-Key': input.idempotencyKey },
        },
        body: input.body,
        signal: s,
      }),
    { attempts: 1, signal: input.signal },
  );
}
