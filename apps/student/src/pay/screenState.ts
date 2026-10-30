// What the pay screen shows, decided by one pure function from three inputs:
// 1. the pay reducer's state (@mensa/domain), which knows the flow (review, someone else
//    paying, expired …),
// 2. the order query, which knows what the reducer never sees: a failed read (404 or no
//    connection), and an order this account has no price for, and
// 3. the config gate (GET /config): payments paused, or this app too old to pay.
// Keeping this out of the component makes the screen a plain `switch` over `screen.kind`,
// and lets Vitest check every case in Node without rendering anything.

import { isApiRequestError } from '@mensa/api';
import {
  assertNever,
  checkingPhase,
  STILL_CHECKING_AFTER_MS,
  type Cents,
  type CheckingPhase,
  type CheckingState,
  type OrderRead,
  type PayFailReason,
  type PayIntentState,
} from '@mensa/domain';
import type { ConfigGate } from './configGate';

/** The order query, as far as the screen cares. */
export interface OrderQueryView {
  /**
   * The order as the pay flow reads it: undefined = no answer yet, null = the server answered
   * but this account has no price for the order (toOrderRead's null: a cashier, say).
   */
  read: OrderRead | null | undefined;
  /** The query's error, if the last fetch failed (TanStack keeps it until a fetch succeeds). */
  error: unknown;
}

/** The config query, as far as the screen cares. */
export interface ConfigView {
  gate: ConfigGate;
  /** True when GET /config failed (as opposed to: still loading). */
  failed: boolean;
}

/**
 * What the Pay button may do in review:
 * - `ready`: enabled (the countdown can still disable it),
 * - `waitingForConfig`: disabled for the moment GET /config takes,
 * - `paused`: replaced by the "payments are paused" card.
 */
export type PayButton = 'ready' | 'waitingForConfig' | 'paused';

/** One entry per thing the pay screen can show. */
export type PayScreen =
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'loadFailed' }
  | { kind: 'cannotPay' }
  /** This app is older than the server's minAppVersion: the update screen. */
  | { kind: 'updateRequired' }
  /** `payTapped`: the student tapped Pay; the device prompt (or our own confirm) is open. */
  | { kind: 'review'; order: OrderRead; payTapped: boolean; payButton: PayButton }
  | { kind: 'orderBusy' }
  | { kind: 'expired' }
  | { kind: 'alreadyPaid' }
  /** The POST is out. `attempt` > 1: the server said "not now" before and we try again. */
  | { kind: 'sending'; attempt: number }
  /**
   * The outcome is not known yet: yellow, never green or red. `checking` is the reducer
   * state, for checkingView() to work out the phase at the current second.
   */
  | { kind: 'checking'; amountCents: Cents; checking: CheckingState }
  /** The server confirmed OUR payment. The only screen that ever says "Paid". */
  | { kind: 'paid'; amountCents: Cents }
  | { kind: 'declined'; amountCents: Cents }
  /** The pay POST answered 503 payments_disabled: ZAHLN switched payments off. */
  | { kind: 'paused' }
  /** 422 idempotency_mismatch: our key was reused with another body. A bug on our side. */
  | { kind: 'bug'; code: string }
  | { kind: 'failed'; code: string }
  /** Signed out or too old mid-flow: usePayIntent is navigating away; show nothing new. */
  | { kind: 'leaving' };

/** Decides what the pay screen shows. */
export function toScreenState(
  state: PayIntentState,
  query: OrderQueryView,
  config: ConfigView,
): PayScreen {
  // Too old to pay: say so before anything else, while nothing has been sent yet. (Once F6
  // has sent a payment, its outcome matters more; those states are not touched here.)
  const beforePaying =
    state.kind === 'loadingOrder' || state.kind === 'review' || state.kind === 'authenticating';
  if (beforePaying && config.gate === 'updateRequired') return { kind: 'updateRequired' };

  switch (state.kind) {
    // Before the first good read the reducer only knows "loading". Whether that is still
    // true, or the read failed, or the order cannot be paid by us, the query knows.
    case 'loadingOrder':
      if (query.read === null) return { kind: 'cannotPay' };
      if (query.error !== null && query.error !== undefined) {
        return isNotFound(query.error) ? { kind: 'notFound' } : { kind: 'loadFailed' };
      }
      return { kind: 'loading' };
    case 'review':
      return { kind: 'review', order: state.order, payTapped: false, payButton: payButton(config) };
    case 'authenticating':
      return { kind: 'review', order: state.order, payTapped: true, payButton: payButton(config) };
    case 'orderBusy':
      return { kind: 'orderBusy' };
    case 'expired':
      return { kind: 'expired' };
    case 'failed':
      return failedScreen(state.reason, state.code);
    case 'submitting':
      return { kind: 'sending', attempt: state.attempt };
    case 'checking':
      return { kind: 'checking', amountCents: state.intent.amountCents, checking: state };
    // Green only here: the reducer reaches `confirmed` only from a server read of OUR payment
    // that says confirmed (PLAN 4.1). The amount is the one we sent, from the intent.
    case 'confirmed':
      return { kind: 'paid', amountCents: state.payment.amountCents };
    case 'declined':
      return { kind: 'declined', amountCents: state.payment.amountCents };
    case 'blocked':
      return { kind: 'leaving' };
    default:
      return assertNever(state);
  }
}

/** A `failed` state's screen, by reason. */
function failedScreen(reason: PayFailReason, code: string): PayScreen {
  switch (reason) {
    // Found paid on the first read, or our POST was refused because someone else paid first.
    case 'order_already_paid':
      return { kind: 'alreadyPaid' };
    case 'payments_disabled':
      return { kind: 'paused' };
    case 'idempotency_mismatch':
      return { kind: 'bug', code };
    // Not found, forbidden, invalid request, a code we have never seen: show the raw code.
    case 'not_found':
    case 'forbidden':
    case 'invalid_request':
    case 'unknown':
      return { kind: 'failed', code };
    default:
      return assertNever(reason);
  }
}

/** What the checking screen shows at one moment. */
export interface CheckingView {
  /** 0–10 s checking, 10–45 s taking_longer, from 45 s still_checking (domain checkingPhase). */
  phase: CheckingPhase;
  /** Offer "Continue in History" / "Keep waiting". */
  offerChoice: boolean;
}

/**
 * The checking screen at server time `nowMs`. The phase comes from the reducer's
 * checkingSince, so it survives re-renders and is the same on every screen that asks.
 * `keptWaitingAt`: when the student last tapped "Keep waiting" (null: never). The choice
 * then goes away and comes back after another STILL_CHECKING_AFTER_MS (45 s), so the
 * student is asked again rather than left with a spinner forever.
 * Polling is not affected by any of this: it runs until the server gives a final answer.
 */
export function checkingView(
  checking: CheckingState,
  nowMs: number,
  keptWaitingAt: number | null,
): CheckingView {
  const phase = checkingPhase(checking, nowMs);
  const waitedEnough = keptWaitingAt === null || nowMs - keptWaitingAt >= STILL_CHECKING_AFTER_MS;
  return { phase, offerChoice: phase === 'still_checking' && waitedEnough };
}

/**
 * The Pay button from the config gate. A FAILED config fetch does not block: the server
 * checks the same two switches on the payment itself (503 payments_disabled, 426), and the
 * reducer handles those answers. Blocking on a failed /config would stop every payment
 * whenever that one endpoint has a bad moment, for no gain.
 */
function payButton(config: ConfigView): PayButton {
  switch (config.gate) {
    case 'paymentsDisabled':
      return 'paused';
    case 'unknown':
      return config.failed ? 'ready' : 'waitingForConfig';
    case 'ok':
    case 'updateRequired': // handled before the switch; listed so every case is decided
      return 'ready';
    default:
      return assertNever(config.gate);
  }
}

/** True for the server's 404 `not_found`: the order id does not exist (or never did). */
function isNotFound(error: unknown): boolean {
  return (
    isApiRequestError(error) &&
    error.failure.kind === 'http' &&
    error.failure.problem.code === 'not_found'
  );
}
