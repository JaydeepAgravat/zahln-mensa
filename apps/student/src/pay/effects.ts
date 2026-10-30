// The small decisions usePayIntent makes around the reducer, as pure functions so Vitest can
// check them without React Native: when an effect must restart, what to keep on disk, which
// buzz to give, and what a biometric prompt's answer means.
import { pollDelayMs, type Random } from '@mensa/api';
import {
  assertNever,
  intentToPersist,
  type PayAction,
  type PayIntentState,
  type PersistedPayIntent,
} from '@mensa/domain';
import type { LocalAuthenticationResult } from 'expo-local-authentication';
import type { SavedIntent } from '../storage/intentStore';

/**
 * A string that changes exactly when the effect for this action must start again.
 *
 * Why not the action object itself: nextAction() builds a new object on every state change,
 * and in `checking` an order read changes the state without changing what we should do.
 * Restarting the effect then would ABORT the POST in flight and send it again: a lost answer
 * we caused ourselves. So only what defines the work goes in: the kind, the key and the
 * attempt for a POST, the payment id for polling, the target for leave.
 */
export function actionKey(action: PayAction): string {
  switch (action.kind) {
    case 'fetchOrder':
      return `fetchOrder:${action.orderId}`;
    case 'postPayment':
    case 'replayAndPollOrder':
      return `${action.kind}:${action.intent.key}:${action.attempt}`;
    case 'pollPayment':
      return `pollPayment:${action.paymentId}`;
    case 'leave':
      return `leave:${action.to}`;
    case 'waitForUser':
    case 'authenticate':
    case 'done':
      return action.kind;
    default:
      return assertNever(action);
  }
}

/** How often the order is read again while someone else's payment holds it. */
export const ORDER_BUSY_POLL_MS = 2000;

/**
 * The order query's refetchInterval (ms), or false for "do not poll":
 * - orderBusy: every 2 s, until someone else's payment settles;
 * - checking without a payment id (replayAndPollOrder): 1 s → 2 s → 4 s → 5 s with jitter,
 *   counted by the reads so far. The order tells the reducer when it expired with no payment
 *   on it (then nothing of ours can be holding it);
 * - anything else: no polling.
 */
export function orderPollMs(
  state: PayIntentState,
  readsSoFar: number,
  random: Random = Math.random,
): number | false {
  if (state.kind === 'orderBusy') return ORDER_BUSY_POLL_MS;
  if (state.kind === 'checking' && state.paymentId === null) {
    return pollDelayMs(readsSoFar + 1, random);
  }
  return false;
}

/** What to do with the stored intent after a state change. */
export type StoreUpdate =
  { kind: 'write'; intent: PersistedPayIntent } | { kind: 'clear' } | { kind: 'none' };

/**
 * Keeps the disk in step with the reducer (intentToPersist says what to keep):
 * - something to keep → write it (again: cheap, and it adds the payment id once known);
 * - nothing to keep, and the stored intent is for THIS order → clear it: the server gave a
 *   final answer, or a refusal proved our key never landed (amount changed, someone else paying);
 * - nothing to keep, and the stored intent is another order's → leave it alone. Opening an
 *   expired order must not wipe a different payment that is still being checked.
 */
export function storeUpdate(
  state: PayIntentState,
  orderId: string,
  saved: SavedIntent | null,
): StoreUpdate {
  const keep = intentToPersist(state);
  if (keep !== null) return { kind: 'write', intent: keep };
  if (saved !== null && saved.intent.orderId === orderId) return { kind: 'clear' };
  return { kind: 'none' };
}

/** The buzz for a result the student waited for: success for paid, error for not paid. */
export function resultHaptic(state: PayIntentState): 'success' | 'error' | null {
  if (state.kind === 'confirmed') return 'success';
  // Declined, or a payment that was sent and refused (paused, bug, not allowed …).
  if (state.kind === 'declined' || state.kind === 'failed') return 'error';
  return null;
}

/** What the student's answer to the device prompt means for the pay flow. */
export type AuthOutcome = 'confirmed' | 'cancelled' | 'noScreenLock';

/**
 * Reads expo-local-authentication's answer:
 * - success → confirmed: create the key and send;
 * - the phone has no screen lock after all (not_enrolled, passcode_not_set, not_available)
 *   → noScreenLock: show our own explicit confirm button instead (PLAN risk table);
 * - anything else (cancel, too many tries, the system closed it) → cancelled: back to review,
 *   nothing was sent.
 */
export function authOutcome(result: LocalAuthenticationResult): AuthOutcome {
  if (result.success) return 'confirmed';
  const { error } = result;
  if (error === 'not_enrolled' || error === 'passcode_not_set' || error === 'not_available') {
    return 'noScreenLock';
  }
  return 'cancelled';
}
