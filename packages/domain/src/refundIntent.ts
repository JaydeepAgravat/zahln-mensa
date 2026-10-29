// The till's "refund this payment" flow as a state machine (PLAN 4.2).
//
// Same rules as the pay flow: a pure reducer, one idempotency key per refund intent
// (created by the app, passed in REQUEST, never changed), and a lost answer is never
// "failed": we replay the same key and read the payment until the server tells us.
//
// What the app does in each state (no separate helper needed, the states say it):
// - entering:   show the form; validate with validateRefundAmount on every change.
// - requesting: POST the refund with the intent's key (after a backoff when attempt > 1);
//               if `outcomeUnknown`, also poll GET /payments/{id} to spot our refund.
// - pending:    poll GET /payments/{id} until our refund is completed or failed.

import { assertNever, type Problem } from './payIntent';
import type { Cents } from './money';
import { mergeNewest } from './version';

/** A refund as the API returns it (in the POST 201 body and in the payment's `refunds`). */
export interface RefundRead {
  id: string;
  status: 'pending' | 'completed' | 'failed';
  amountCents: Cents;
}

/** The payment detail fields this flow reads (GET /payments/{id}). */
export interface PaymentDetail {
  id: string;
  version: number;
  refundableAmountCents: Cents;
  refunds: readonly RefundRead[];
}

/** What the cashier asked for, under this key. Created once, on REQUEST, never changed. */
export interface RefundIntent {
  readonly key: string;
  readonly paymentId: string;
  readonly amountCents: Cents;
  /** Optional text for the API's `reason` field. Null: leave the field out. */
  readonly note: string | null;
}

/** The result of checking an amount before sending. */
export type RefundAmountCheck = 'ok' | 'zero' | 'exceeds';

/**
 * Checks a refund amount against what can still be refunded: more than 0 and at most
 * `refundableAmountCents`. Pure, so the form, the reducer and the tests use the same rule.
 * (Text that is not a number at all is caught earlier by parseMoneyInput.)
 */
export function validateRefundAmount(amount: Cents, refundable: Cents): RefundAmountCheck {
  if (amount === 0) return 'zero';
  if (amount > refundable) return 'exceeds';
  return 'ok';
}

/** Why a refund ended in `failed`, as the cashier should read it. */
export type RefundFailReason =
  | 'exceeds' // 409 refund_exceeds_payment: someone refunded part of it meanwhile
  | 'not_refundable' // 422 payment_not_refundable: only confirmed payments can be refunded
  | 'window_closed' // 422 refund_window_closed: older than 30 days
  | 'forbidden' // 403: the payment belongs to another till
  | 'mismatch' // 422 idempotency_mismatch: same key, different body (a bug on our side)
  | 'refund_failed' // the refund was accepted but the payment provider failed it
  | 'unknown'; // any other refusal; the raw code is shown

/** Every state of the refund sheet. */
export type RefundIntentState =
  | { kind: 'idle' }
  | { kind: 'entering'; payment: PaymentDetail; amountCents: Cents | null }
  | {
      kind: 'requesting';
      intent: RefundIntent;
      /** Number of the POST the app sends next (1 = first). Drives the backoff. */
      attempt: number;
      /** True once any answer was lost: an earlier POST may have created our refund. */
      outcomeUnknown: boolean;
      /** Refund ids that existed before we sent; a refund not in here can be ours. */
      existingRefundIds: readonly string[];
      payment: PaymentDetail;
    }
  | { kind: 'pending'; intent: RefundIntent; refund: RefundRead; payment: PaymentDetail }
  | { kind: 'completed'; intent: RefundIntent; refund: RefundRead }
  | { kind: 'failed'; paymentId: string; reason: RefundFailReason; code: string };

/** Everything that can happen to a refund intent. */
export type RefundIntentEvent =
  | { type: 'OPEN'; payment: PaymentDetail }
  | { type: 'AMOUNT_CHANGED'; amountCents: Cents | null }
  | { type: 'CANCEL' }
  | { type: 'REQUEST'; key: string; note: string | null }
  | { type: 'CREATED'; refund: RefundRead; replayed: boolean }
  | { type: 'PAYMENT_READ'; payment: PaymentDetail }
  | { type: 'RETRY_LATER' }
  | { type: 'LOST' }
  | { type: 'REJECTED'; reason: Exclude<RefundFailReason, 'refund_failed'>; code: string };

/** The refund sheet starts closed. */
export const initialRefundIntent: RefundIntentState = { kind: 'idle' };

/**
 * Turns an error answer of the refund POST into exactly one event.
 * Unknown 5xx or `retryable: true` → LOST (we cannot be sure nothing happened; replaying
 * the same key is safe). Any other unknown code → REJECTED 'unknown' with the code shown.
 */
export function refundProblemToEvent(problem: Problem): RefundIntentEvent {
  switch (problem.code) {
    // The server said: nothing happened, try again later.
    case 'unavailable':
      return { type: 'RETRY_LATER' };
    // The answer got lost: the refund may or may not exist now.
    case 'connection_dropped':
    case 'timeout':
      return { type: 'LOST' };
    // Clear refusals, each with its own message for the cashier.
    case 'refund_exceeds_payment':
      return { type: 'REJECTED', reason: 'exceeds', code: problem.code };
    case 'payment_not_refundable':
      return { type: 'REJECTED', reason: 'not_refundable', code: problem.code };
    case 'refund_window_closed':
      return { type: 'REJECTED', reason: 'window_closed', code: problem.code };
    case 'forbidden':
      return { type: 'REJECTED', reason: 'forbidden', code: problem.code };
    case 'idempotency_mismatch':
      return { type: 'REJECTED', reason: 'mismatch', code: problem.code };
    default:
      return problem.status >= 500 || problem.retryable
        ? { type: 'LOST' }
        : { type: 'REJECTED', reason: 'unknown', code: problem.code };
  }
}

// Where a refund we know about sends us: wait, done, or failed.
function fromRefund(
  intent: RefundIntent,
  refund: RefundRead,
  payment: PaymentDetail,
): RefundIntentState {
  switch (refund.status) {
    case 'pending':
      return { kind: 'pending', intent, refund, payment };
    case 'completed':
      return { kind: 'completed', intent, refund };
    case 'failed':
      return {
        kind: 'failed',
        paymentId: intent.paymentId,
        reason: 'refund_failed',
        code: 'refund_failed',
      };
    default:
      return assertNever(refund.status);
  }
}

/**
 * The refund state machine: (state, event) → next state. Pure, no side effects.
 * Events that make no sense in the current state return the same state object.
 */
export function refundIntentReducer(
  state: RefundIntentState,
  event: RefundIntentEvent,
): RefundIntentState {
  switch (state.kind) {
    // Closed sheet, or a finished refund: OPEN starts a new intent (a new key comes later).
    case 'idle':
    case 'completed':
    case 'failed':
      return event.type === 'OPEN'
        ? { kind: 'entering', payment: event.payment, amountCents: null }
        : state;

    // The cashier types an amount. Only a valid amount can be requested.
    case 'entering':
      switch (event.type) {
        case 'AMOUNT_CHANGED':
          return { ...state, amountCents: event.amountCents };
        case 'CANCEL':
          return { kind: 'idle' };
        case 'PAYMENT_READ': {
          const payment = mergeNewest(state.payment, event.payment);
          return payment === state.payment ? state : { ...state, payment };
        }
        case 'REQUEST': {
          const amount = state.amountCents;
          if (amount === null) return state;
          if (validateRefundAmount(amount, state.payment.refundableAmountCents) !== 'ok') {
            return state;
          }
          return {
            kind: 'requesting',
            intent: {
              key: event.key,
              paymentId: state.payment.id,
              amountCents: amount,
              note: event.note,
            },
            attempt: 1,
            outcomeUnknown: false,
            existingRefundIds: state.payment.refunds.map((refund) => refund.id),
            payment: state.payment,
          };
        }
        case 'OPEN':
        case 'CREATED':
        case 'RETRY_LATER':
        case 'LOST':
        case 'REJECTED':
          return state;
        default:
          return assertNever(event);
      }

    // The POST is in flight or will be replayed with the same key.
    case 'requesting':
      switch (event.type) {
        case 'CREATED':
          return fromRefund(state.intent, event.refund, state.payment);
        // Nothing happened: send again later, same key.
        case 'RETRY_LATER':
          return { ...state, attempt: state.attempt + 1 };
        // Unknown: send again later, same key, and start reading the payment.
        case 'LOST':
          return { ...state, attempt: state.attempt + 1, outcomeUnknown: true };
        // After a lost answer an 'unknown' refusal proves nothing about the earlier POST;
        // the named refusals are checks on the payment, which a replay of a refund that
        // landed would never reach (the server would return the stored 201).
        case 'REJECTED':
          if (event.reason === 'unknown' && state.outcomeUnknown) {
            return { ...state, attempt: state.attempt + 1 };
          }
          return {
            kind: 'failed',
            paymentId: state.intent.paymentId,
            reason: event.reason,
            code: event.code,
          };
        // Adopt: a refund that was not there before we sent, with our amount, is ours.
        case 'PAYMENT_READ': {
          const payment = mergeNewest(state.payment, event.payment);
          if (payment === state.payment) return state; // stale read
          const ours = payment.refunds.find(
            (refund) =>
              !state.existingRefundIds.includes(refund.id) &&
              refund.amountCents === state.intent.amountCents,
          );
          return ours === undefined
            ? { ...state, payment }
            : fromRefund(state.intent, ours, payment);
        }
        case 'OPEN':
        case 'AMOUNT_CHANGED':
        case 'CANCEL':
        case 'REQUEST':
          return state;
        default:
          return assertNever(event);
      }

    // Our refund exists and is pending: follow it in the payment's refund list.
    case 'pending': {
      if (event.type !== 'PAYMENT_READ') return state;
      const payment = mergeNewest(state.payment, event.payment);
      if (payment === state.payment) return state; // stale read
      const refund = payment.refunds.find((r) => r.id === state.refund.id);
      if (refund === undefined) return { ...state, payment };
      return fromRefund(state.intent, refund, payment);
    }

    default:
      return assertNever(state);
  }
}
