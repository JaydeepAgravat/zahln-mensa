// The student's "pay this order" flow as a state machine (PLAN 4.1).
//
// One pure function, payIntentReducer(state, event) → new state, decides every step.
// It never fetches, waits, stores or creates random keys: the app does that and reports
// back with events. The app learns what to do next from the state itself (nextAction).
//
// The two rules this file exists for:
// 1. One idempotency key per pay intent. The app creates the key and passes it in SUBMIT;
//    from then on the reducer only ever copies the same `intent` object forward. A new key
//    can only enter through a new SUBMIT, which only exists before anything was sent.
// 2. A lost answer is "unknown", never "failed". Timeouts and dropped connections lead to
//    `checking` (replay the same key, read the server), and only a server answer that says
//    `confirmed` ever leads to `confirmed`.

import type { Cents } from './money';
import { mergeNewest } from './version';

/** Throws if reached. The `never` type makes TypeScript fail when a switch misses a case. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

/** The order fields this flow reads (from GET /orders/{id}). */
export interface OrderRead {
  id: string;
  status: 'open' | 'paying' | 'paid' | 'expired';
  amountCents: Cents;
  expiresAt: string;
  paymentId?: string;
  version: number;
}

/** The payment fields this flow reads (from the POST 201 body or GET /payments/{id}). */
export interface PaymentRead {
  id: string;
  orderId: string;
  status: 'pending' | 'confirmed' | 'declined';
  amountCents: Cents;
  version: number;
}

/** An error answer from the API (problem+json). */
export interface Problem {
  code: string;
  status: number;
  retryable: boolean;
}

/**
 * What the student agreed to pay: this order, this amount, under this key.
 * Created once, on SUBMIT, and never changed. Retries and resumes reuse this exact object.
 */
export interface PayIntent {
  readonly key: string;
  readonly orderId: string;
  readonly amountCents: Cents;
}

/** What the app writes to MMKV before the first POST, so a killed app can resume. */
export interface PersistedPayIntent extends PayIntent {
  readonly paymentId?: string;
}

/** After this many POSTs answered `unavailable`, we stop saying "sending" and switch to checking. */
export const MAX_SUBMIT_ATTEMPTS = 5;

/** Rejection codes from the pay POST that the reducer acts on. 'unknown' = a code we have never seen. */
export type PayRejectCode =
  | 'payments_disabled'
  | 'order_expired'
  | 'order_payment_in_progress'
  | 'order_already_paid'
  | 'amount_mismatch'
  | 'idempotency_mismatch'
  | 'not_found'
  | 'forbidden'
  | 'invalid_request'
  | 'unknown';

/** Why a pay intent ended in `failed`. The three codes left out have their own states. */
export type PayFailReason = Exclude<
  PayRejectCode,
  'order_expired' | 'order_payment_in_progress' | 'amount_mismatch'
>;

/**
 * The review screen. If the last attempt was refused for a reason that burns its key
 * (amount_mismatch, order_payment_in_progress), `requiresNewKey` is true and the old key is
 * kept as `retiredKey`, so a SUBMIT that reuses it is refused.
 */
export type ReviewState = { kind: 'review'; order: OrderRead } & (
  { requiresNewKey: false } | { requiresNewKey: true; retiredKey: string }
);

/** Outcome unknown: replay the same key and read the server until it gives a final answer. */
export interface CheckingState {
  kind: 'checking';
  intent: PayIntent;
  /** Number of the POST the app sends next (1 = first). Drives the replay backoff. */
  attempt: number;
  /** Server time (ms) when checking began. checkingPhase() measures from here. */
  checkingSince: number;
  /** Our payment's id, once a 201 told us. Null: we only have the key so far. */
  paymentId: string | null;
  /** Newest read of our payment, kept to compare versions. */
  payment: PaymentRead | null;
  /** Newest read of the order, kept to compare versions and to spot expiry. */
  order: OrderRead | null;
}

/** Every state the pay screen can be in. The screen renders `state.kind`, nothing else. */
export type PayIntentState =
  | { kind: 'loadingOrder'; orderId: string; retiredKey: string | null }
  | ReviewState
  | { kind: 'authenticating'; order: OrderRead; retiredKey: string | null }
  | { kind: 'submitting'; intent: PayIntent; attempt: number }
  | CheckingState
  | { kind: 'orderBusy'; orderId: string; order: OrderRead | null; retiredKey: string | null }
  | {
      kind: 'blocked';
      by: 'signed_out' | 'update_required';
      orderId: string;
      resume: PersistedPayIntent | null;
    }
  | { kind: 'confirmed'; intent: PayIntent; payment: PaymentRead }
  | { kind: 'declined'; intent: PayIntent; payment: PaymentRead }
  | { kind: 'expired'; orderId: string }
  | { kind: 'failed'; orderId: string; reason: PayFailReason; code: string };

/** Everything that can happen to a pay intent: user taps, server answers, reads. */
export type PayIntentEvent =
  | { type: 'ORDER_READ'; order: OrderRead }
  | { type: 'PAY_TAPPED' }
  | { type: 'AUTH_CANCELLED' }
  | { type: 'SUBMIT'; key: string }
  | { type: 'SUBMITTED'; payment: PaymentRead; replayed: boolean; nowMs: number }
  | { type: 'PAYMENT_READ'; payment: PaymentRead }
  | { type: 'RETRY_LATER'; nowMs: number }
  | { type: 'LOST'; nowMs: number }
  | { type: 'REJECTED'; code: PayRejectCode; rawCode: string }
  | { type: 'BLOCKED'; by: 'signed_out' | 'update_required' };

/** Where a pay flow starts: the student scanned a QR code with this order id. */
export function initialPayIntent(orderId: string): PayIntentState {
  return { kind: 'loadingOrder', orderId, retiredKey: null };
}

/**
 * Where the app resumes after it was killed mid-payment. We cannot know what happened,
 * so we start in `checking` with the saved key: the next POST is a same-key replay.
 * `nowMs` is server time; the checking phases restart from here.
 */
export function resumePayIntent(saved: PersistedPayIntent, nowMs: number): CheckingState {
  return {
    kind: 'checking',
    intent: { key: saved.key, orderId: saved.orderId, amountCents: saved.amountCents },
    attempt: 1,
    checkingSince: nowMs,
    paymentId: saved.paymentId ?? null,
    payment: null,
    order: null,
  };
}

/**
 * What the app must keep in MMKV for this state. Null means "clear it": either nothing
 * was sent yet, or the server gave a final answer. Kept while the outcome is open.
 */
export function intentToPersist(state: PayIntentState): PersistedPayIntent | null {
  switch (state.kind) {
    // Something may have been sent and has no final answer yet: keep the key.
    case 'submitting':
      return state.intent;
    case 'checking':
      return state.paymentId === null
        ? state.intent
        : { ...state.intent, paymentId: state.paymentId };
    // Signed out or update required: keep whatever was open, to resume afterwards.
    case 'blocked':
      return state.resume;
    // Nothing sent yet, or the server answered for good: nothing to keep.
    case 'loadingOrder':
    case 'review':
    case 'authenticating':
    case 'orderBusy':
    case 'confirmed':
    case 'declined':
    case 'expired':
    case 'failed':
      return null;
    default:
      return assertNever(state);
  }
}

/** True when no event can change this state any more: the flow is over for this screen. */
export function isFinal(state: PayIntentState): boolean {
  switch (state.kind) {
    case 'blocked':
    case 'confirmed':
    case 'declined':
    case 'expired':
    case 'failed':
      return true;
    case 'loadingOrder':
    case 'review':
    case 'authenticating':
    case 'submitting':
    case 'checking':
    case 'orderBusy':
      return false;
    default:
      return assertNever(state);
  }
}

/** What the app should do now, read from the state. The app's effect hook runs this. */
export type PayAction =
  | { kind: 'fetchOrder'; orderId: string }
  | { kind: 'waitForUser' }
  | { kind: 'authenticate' }
  | { kind: 'postPayment'; intent: PayIntent; attempt: number }
  | { kind: 'replayAndPollOrder'; intent: PayIntent; attempt: number }
  | { kind: 'pollPayment'; paymentId: string }
  | { kind: 'leave'; to: 'sign_in' | 'update' }
  | { kind: 'done' };

/** Maps a state to the one thing the app should do next. Pure; the app does the doing. */
export function nextAction(state: PayIntentState): PayAction {
  switch (state.kind) {
    // Read the order: first load, or wait until someone else's payment settles.
    case 'loadingOrder':
    case 'orderBusy':
      return { kind: 'fetchOrder', orderId: state.orderId };
    case 'review':
      return { kind: 'waitForUser' };
    case 'authenticating':
      return { kind: 'authenticate' };
    // Send the POST; when attempt > 1, wait the backoff for that attempt first.
    case 'submitting':
      return { kind: 'postPayment', intent: state.intent, attempt: state.attempt };
    // Without a payment id the same-key replay is how we find our payment;
    // once we know the id, reading it is enough.
    case 'checking':
      return state.paymentId === null
        ? { kind: 'replayAndPollOrder', intent: state.intent, attempt: state.attempt }
        : { kind: 'pollPayment', paymentId: state.paymentId };
    case 'blocked':
      return { kind: 'leave', to: state.by === 'signed_out' ? 'sign_in' : 'update' };
    case 'confirmed':
    case 'declined':
    case 'expired':
    case 'failed':
      return { kind: 'done' };
    default:
      return assertNever(state);
  }
}

/** The three things the checking screen says, by how long it has been checking. */
export type CheckingPhase = 'checking' | 'taking_longer' | 'still_checking';

/** 0–10 s "Checking…", 10–45 s "Taking longer than usual", from 45 s "Still being checked". */
export const TAKING_LONGER_AFTER_MS = 10_000;
export const STILL_CHECKING_AFTER_MS = 45_000;

/**
 * Which phase the checking screen shows at server time `nowMs`. No timer inside: the
 * screen calls this on each render or tick, and the answer depends only on the inputs.
 */
export function checkingPhase(state: CheckingState, nowMs: number): CheckingPhase {
  const elapsed = nowMs - state.checkingSince;
  if (elapsed >= STILL_CHECKING_AFTER_MS) return 'still_checking';
  if (elapsed >= TAKING_LONGER_AFTER_MS) return 'taking_longer';
  return 'checking';
}

/**
 * Turns an error answer of the pay POST into exactly one event.
 * Known codes follow the PLAN 4.1 table. A code we have never seen:
 * - 5xx or `retryable: true` → LOST: we cannot be sure nothing happened, so we check and
 *   replay the same key (always safe, the key prevents a second charge);
 * - other 4xx → REJECTED 'unknown': the server refused; we show the raw code.
 */
export function payProblemToEvent(problem: Problem, nowMs: number): PayIntentEvent {
  switch (problem.code) {
    // The server said: nothing happened, try again later.
    case 'unavailable':
      return { type: 'RETRY_LATER', nowMs };
    // The answer got lost on the way: money may or may not have moved.
    case 'connection_dropped':
    case 'timeout':
      return { type: 'LOST', nowMs };
    // The client re-logs in on session_expired; if it still reaches us, the login failed.
    case 'session_expired':
    case 'unauthorized':
      return { type: 'BLOCKED', by: 'signed_out' };
    case 'app_version_unsupported':
      return { type: 'BLOCKED', by: 'update_required' };
    // Clear refusals, each handled on its own in the reducer.
    case 'payments_disabled':
    case 'order_expired':
    case 'order_payment_in_progress':
    case 'order_already_paid':
    case 'amount_mismatch':
    case 'idempotency_mismatch':
    case 'not_found':
    case 'forbidden':
    case 'invalid_request':
      return { type: 'REJECTED', code: problem.code, rawCode: problem.code };
    default:
      return problem.status >= 500 || problem.retryable
        ? { type: 'LOST', nowMs }
        : { type: 'REJECTED', code: 'unknown', rawCode: problem.code };
  }
}

/**
 * True when a refusal proves that our key never created a payment. These are checks on
 * the order that the server only reaches for a key it has no payment for: had an earlier
 * attempt with our key landed, the server would replay its 201 instead.
 * Other refusals (auth, version, kill switch, validation) can come before that lookup,
 * so after a lost answer they prove nothing about an earlier attempt.
 */
function provesKeyUnused(code: PayRejectCode): boolean {
  switch (code) {
    case 'order_expired':
    case 'order_payment_in_progress':
    case 'order_already_paid':
    case 'amount_mismatch':
      return true;
    case 'payments_disabled':
    case 'idempotency_mismatch':
    case 'not_found':
    case 'forbidden':
    case 'invalid_request':
    case 'unknown':
      return false;
    default:
      return assertNever(code);
  }
}

// Builds the review state, setting requiresNewKey when there is a burnt key.
function reviewOf(order: OrderRead, retiredKey: string | null): ReviewState {
  return retiredKey === null
    ? { kind: 'review', order, requiresNewKey: false }
    : { kind: 'review', order, requiresNewKey: true, retiredKey };
}

// Decides where a freshly read order sends us, before the student has paid anything.
function fromOrder(order: OrderRead, retiredKey: string | null): PayIntentState {
  switch (order.status) {
    case 'open':
      return reviewOf(order, retiredKey);
    case 'paying':
      return { kind: 'orderBusy', orderId: order.id, order, retiredKey };
    case 'paid':
      return {
        kind: 'failed',
        orderId: order.id,
        reason: 'order_already_paid',
        code: 'order_already_paid',
      };
    case 'expired':
      return { kind: 'expired', orderId: order.id };
    default:
      return assertNever(order.status);
  }
}

// What a refusal leads to, once we know it is trustworthy for this intent.
function afterRejection(intent: PayIntent, code: PayRejectCode, rawCode: string): PayIntentState {
  switch (code) {
    case 'order_expired':
      return { kind: 'expired', orderId: intent.orderId };
    // Someone else's payment holds the order. Our key is burnt (the server may have
    // stored this 409 under it), so a later try needs a new key.
    case 'order_payment_in_progress':
      return { kind: 'orderBusy', orderId: intent.orderId, order: null, retiredKey: intent.key };
    // The price changed. Reload the order; the student must confirm the new amount,
    // which is a new intent with a new key (the old key is tied to the old amount).
    case 'amount_mismatch':
      return { kind: 'loadingOrder', orderId: intent.orderId, retiredKey: intent.key };
    case 'order_already_paid':
    case 'payments_disabled':
    case 'idempotency_mismatch':
    case 'not_found':
    case 'forbidden':
    case 'invalid_request':
    case 'unknown':
      return { kind: 'failed', orderId: intent.orderId, reason: code, code: rawCode };
    default:
      return assertNever(code);
  }
}

// Our payment was read (201 body or a poll). Merge by version, then decide.
// `checking` is null when we come from `submitting` (first read we have); `nowMs` starts
// the checking clock only then. `attempt` is carried over unchanged.
function applyPayment(
  intent: PayIntent,
  checking: CheckingState | null,
  incoming: PaymentRead,
  nowMs: number,
  attempt: number,
): PayIntentState {
  const payment = mergeNewest(checking?.payment ?? undefined, incoming);
  if (checking !== null && payment === checking.payment) return checking; // stale read: no change
  switch (payment.status) {
    case 'confirmed':
      return { kind: 'confirmed', intent, payment };
    case 'declined':
      return { kind: 'declined', intent, payment };
    case 'pending':
      return {
        kind: 'checking',
        intent,
        attempt,
        checkingSince: checking?.checkingSince ?? nowMs,
        paymentId: payment.id,
        payment,
        order: checking?.order ?? null,
      };
    default:
      return assertNever(payment.status);
  }
}

/**
 * The pay state machine: (state, event) → next state. Pure, no side effects.
 * An event that makes no sense in the current state returns the same state object,
 * so duplicates, late answers and double taps change nothing.
 */
export function payIntentReducer(state: PayIntentState, event: PayIntentEvent): PayIntentState {
  // Signed out or an old app version: stop here, keep whatever is open for a resume.
  if (event.type === 'BLOCKED' && !isFinal(state)) {
    return {
      kind: 'blocked',
      by: event.by,
      orderId: orderIdOf(state),
      resume: intentToPersist(state),
    };
  }

  switch (state.kind) {
    // Waiting for the first read of the order.
    case 'loadingOrder':
      if (event.type === 'ORDER_READ') return fromOrder(event.order, state.retiredKey);
      if (event.type === 'REJECTED') {
        return {
          kind: 'failed',
          orderId: state.orderId,
          reason: toFailReason(event.code),
          code: event.rawCode,
        };
      }
      return state;

    // The student sees the price and can tap Pay. A newer order read refreshes what is
    // shown; if it says the order is no longer open (expired, or someone else is paying),
    // the screen must leave review, or it would offer Pay on an order that cannot be paid.
    case 'review': {
      if (event.type === 'PAY_TAPPED') {
        const retiredKey = state.requiresNewKey ? state.retiredKey : null;
        return { kind: 'authenticating', order: state.order, retiredKey };
      }
      if (event.type === 'ORDER_READ') {
        const order = mergeNewest(state.order, event.order);
        if (order === state.order) return state;
        const retiredKey = state.requiresNewKey ? state.retiredKey : null;
        return order.status === 'open' ? { ...state, order } : fromOrder(order, retiredKey);
      }
      return state;
    }

    // Biometric prompt is open. SUBMIT carries the fresh key the app just created.
    // An order read that is no longer open leaves this state too: the app must dismiss
    // the prompt rather than let a confirmed biometric send a POST for a dead order.
    case 'authenticating':
      if (event.type === 'AUTH_CANCELLED') return reviewOf(state.order, state.retiredKey);
      if (event.type === 'SUBMIT') {
        if (event.key === state.retiredKey) return state; // a burnt key must never be reused
        const intent: PayIntent = {
          key: event.key,
          orderId: state.order.id,
          amountCents: state.order.amountCents,
        };
        return { kind: 'submitting', intent, attempt: 1 };
      }
      if (event.type === 'ORDER_READ') {
        const order = mergeNewest(state.order, event.order);
        if (order === state.order) return state;
        return order.status === 'open' ? { ...state, order } : fromOrder(order, state.retiredKey);
      }
      return state;

    // A POST is in flight or about to be sent. Every earlier attempt was answered
    // `unavailable` (nothing happened), so every refusal here can be trusted.
    case 'submitting':
      switch (event.type) {
        case 'SUBMITTED':
          return applyPayment(state.intent, null, event.payment, event.nowMs, state.attempt);
        case 'RETRY_LATER':
          return state.attempt < MAX_SUBMIT_ATTEMPTS
            ? { ...state, attempt: state.attempt + 1 }
            : startChecking(state.intent, state.attempt + 1, event.nowMs);
        case 'LOST':
          return startChecking(state.intent, state.attempt + 1, event.nowMs);
        case 'REJECTED':
          return afterRejection(state.intent, event.code, event.rawCode);
        case 'ORDER_READ':
        case 'PAY_TAPPED':
        case 'AUTH_CANCELLED':
        case 'SUBMIT':
        case 'PAYMENT_READ':
        case 'BLOCKED':
          return state;
        default:
          return assertNever(event);
      }

    // Outcome unknown. Only a server answer about OUR payment, or a refusal that proves our
    // key never landed, may end this. Everything else keeps us checking.
    case 'checking':
      switch (event.type) {
        case 'SUBMITTED':
          return applyPayment(state.intent, state, event.payment, event.nowMs, state.attempt);
        case 'PAYMENT_READ':
          if (event.payment.id !== state.paymentId) return state; // not the payment we follow
          return applyPayment(
            state.intent,
            state,
            event.payment,
            state.checkingSince,
            state.attempt,
          );
        case 'ORDER_READ': {
          const order = mergeNewest(state.order ?? undefined, event.order);
          if (order === state.order) return state; // stale read
          // Expired with no payment on it: nothing of ours can be holding it.
          if (
            order.status === 'expired' &&
            order.paymentId === undefined &&
            state.paymentId === null
          ) {
            return { kind: 'expired', orderId: state.intent.orderId };
          }
          return { ...state, order };
        }
        case 'RETRY_LATER':
        case 'LOST':
          return { ...state, attempt: state.attempt + 1 };
        case 'REJECTED':
          return provesKeyUnused(event.code)
            ? afterRejection(state.intent, event.code, event.rawCode)
            : { ...state, attempt: state.attempt + 1 };
        case 'PAY_TAPPED':
        case 'AUTH_CANCELLED':
        case 'SUBMIT':
        case 'BLOCKED':
          return state;
        default:
          return assertNever(event);
      }

    // Someone else is paying this order. Watch the order until it settles.
    case 'orderBusy': {
      if (event.type !== 'ORDER_READ') return state;
      const order = mergeNewest(state.order ?? undefined, event.order);
      if (order === state.order) return state;
      return order.status === 'paying' ? { ...state, order } : fromOrder(order, state.retiredKey);
    }

    // Final states: nothing moves them. The app leaves the screen or starts a new intent.
    case 'blocked':
    case 'confirmed':
    case 'declined':
    case 'expired':
    case 'failed':
      return state;

    default:
      return assertNever(state);
  }
}

// Enters checking: the answer to POST number `attempt - 1` was lost (or kept failing).
function startChecking(intent: PayIntent, attempt: number, nowMs: number): CheckingState {
  return {
    kind: 'checking',
    intent,
    attempt,
    checkingSince: nowMs,
    paymentId: null,
    payment: null,
    order: null,
  };
}

// A refusal seen while loading the order (e.g. 404, 403). Codes that only make sense
// for a POST become 'unknown'; the raw code is still shown.
function toFailReason(code: PayRejectCode): PayFailReason {
  switch (code) {
    case 'order_expired':
    case 'order_payment_in_progress':
    case 'amount_mismatch':
      return 'unknown';
    case 'payments_disabled':
    case 'order_already_paid':
    case 'idempotency_mismatch':
    case 'not_found':
    case 'forbidden':
    case 'invalid_request':
    case 'unknown':
      return code;
    default:
      return assertNever(code);
  }
}

// The order id, whichever state we are in.
function orderIdOf(state: PayIntentState): string {
  switch (state.kind) {
    case 'loadingOrder':
    case 'orderBusy':
    case 'blocked':
    case 'expired':
    case 'failed':
      return state.orderId;
    case 'review':
    case 'authenticating':
      return state.order.id;
    case 'submitting':
    case 'checking':
    case 'confirmed':
    case 'declined':
      return state.intent.orderId;
    default:
      return assertNever(state);
  }
}
