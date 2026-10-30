// Resume after a kill (PLAN 4.1): if the app died while a payment was out, the next start
// finds the intent on disk and continues it, with the same key, instead of forgetting it.
//
// Two pure decisions, tested in Node:
// - resumeTarget: at start (and after a sign-in), is there a payment to go back to?
// - initialStateFor: when the pay screen opens for an order, does it start fresh (load the
//   order, review, confirm) or continue the saved intent (checking, same key)?
import { initialPayIntent, resumePayIntent, type PayIntentState } from '@mensa/domain';
import type { SavedIntent } from '../storage/intentStore';

/**
 * The order to reopen, or null. Only the owner resumes: another account would send the
 * owner's key with its own token. A stranger's intent stays on disk for the owner.
 */
export function resumeTarget(saved: SavedIntent | null, username: string): string | null {
  return saved !== null && saved.owner === username ? saved.intent.orderId : null;
}

/**
 * The pay screen's first state. A saved intent of this user for THIS order means a payment
 * may already be out: we must not show Pay again (a new tap would mint a new key and could pay
 * twice), so we continue in `checking` with the saved key; the next step replays it (or polls
 * the payment, when its id was saved). This holds however the screen was opened: the restart
 * redirect, a deep link, or the student scanning the same QR code again.
 * Anything else starts fresh. `nowMs` is server time: the checking phases restart from it.
 */
export function initialStateFor(
  orderId: string,
  saved: SavedIntent | null,
  username: string,
  nowMs: number,
): PayIntentState {
  if (resumeTarget(saved, username) === orderId && saved !== null) {
    return resumePayIntent(saved.intent, nowMs);
  }
  return initialPayIntent(orderId);
}
