// What the pay screen shows, decided by one pure function from two inputs:
// 1. the pay reducer's state (@mensa/domain), which knows the flow (review, someone else
//    paying, expired …), and
// 2. the order query, which knows what the reducer never sees: a failed read (404 or no
//    connection), and an order this account has no price for.
// Keeping this out of the component makes the screen a plain `switch` over `screen.kind`,
// and lets Vitest check every case in Node without rendering anything.

import { isApiRequestError } from '@mensa/api';
import { assertNever, type OrderRead, type PayIntentState } from '@mensa/domain';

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

/** One entry per thing the pay screen can show. */
export type PayScreen =
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'loadFailed' }
  | { kind: 'cannotPay' }
  /** `payTapped`: the student tapped Pay; F6 opens the biometric prompt here. */
  | { kind: 'review'; order: OrderRead; payTapped: boolean }
  | { kind: 'orderBusy' }
  | { kind: 'expired' }
  | { kind: 'alreadyPaid' }
  | { kind: 'failed'; code: string }
  /** Sending, checking, the result, signed out: reachable only once F6 sends payments. */
  | { kind: 'notWiredYet' };

/** Decides what the pay screen shows. */
export function toScreenState(state: PayIntentState, query: OrderQueryView): PayScreen {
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
      return { kind: 'review', order: state.order, payTapped: false };
    case 'authenticating':
      return { kind: 'review', order: state.order, payTapped: true };
    case 'orderBusy':
      return { kind: 'orderBusy' };
    case 'expired':
      return { kind: 'expired' };
    case 'failed':
      // In F5 only one road leads here: the first read found the order already paid.
      return state.reason === 'order_already_paid'
        ? { kind: 'alreadyPaid' }
        : { kind: 'failed', code: state.code };
    case 'submitting':
    case 'checking':
    case 'confirmed':
    case 'declined':
    case 'blocked':
      return { kind: 'notWiredYet' };
    default:
      return assertNever(state);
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
