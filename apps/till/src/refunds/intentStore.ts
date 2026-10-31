// Where the till keeps the refund it is sending, so a killed app finishes it instead of
// forgetting it: the same rule as the order intent (order/intentStore.ts) and the student's
// pay intent (PLAN 4.1 / 4.2).
//
// The idempotency key is written to disk BEFORE POST /payments/{id}/refunds leaves. If the
// tablet dies while the request is out, the next start finds the key and sends it again: the
// server answers a key it knows with the refund that request made (201, Idempotent-Replayed),
// or makes it now, once. Without the key on disk, the next start would need a new key, and a
// second POST with a new key is a second refund: the customer would get the money twice.
//
// One slot, one JSON value under the key `refundIntent`: a till sends one refund at a time.
// Cleared when the refund is completed or failed, or when a resume finds it settled.
// Plain TypeScript with no React Native import, so Vitest tests it in Node.
import { cents, type Cents } from '@mensa/domain';
import type { KeyValueStorage } from '@mensa/ui/storage';

/** The storage key of the refund intent. */
export const REFUND_INTENT_KEY = 'refundIntent';

/** The longest `reason` the API accepts (CreateRefund.reason, maxLength 200). */
export const REASON_MAX = 200;

/** What is stored. */
export interface SavedRefundIntent {
  /** The cashier who sent it. Only they resume it: another account would send their key. */
  owner: string;
  /** The idempotency key of the refund POST. */
  key: string;
  paymentId: string;
  /** The body's amount: a replay must send exactly the same body (another body = 422). */
  amountCents: Cents;
  /** The body's reason, or null when the cashier gave none (the field is left out). */
  note: string | null;
  /** When the intent was first written (ISO, server time): finds our refund after a restart. */
  createdAt: string;
}

export interface RefundIntentStore {
  /** The saved intent, or null when there is none or what is stored cannot be read. */
  read(): SavedRefundIntent | null;
  /** Saves (or replaces) the intent. Synchronous: done when it returns. */
  write(saved: SavedRefundIntent): void;
  /** Forgets it. */
  clear(): void;
}

/** The store on top of MMKV (or any KeyValueStorage). */
export function mmkvRefundIntentStore(storage: KeyValueStorage): RefundIntentStore {
  return {
    read: () => parseSavedRefundIntent(storage.getString(REFUND_INTENT_KEY)),
    write: (saved) => {
      // Only the known fields, in a fixed shape: a spread would store whatever is added later.
      const value: SavedRefundIntent = {
        owner: saved.owner,
        key: saved.key,
        paymentId: saved.paymentId,
        amountCents: saved.amountCents,
        note: saved.note,
        createdAt: saved.createdAt,
      };
      storage.set(REFUND_INTENT_KEY, JSON.stringify(value));
    },
    clear: () => {
      storage.remove(REFUND_INTENT_KEY);
    },
  };
}

/**
 * Reads the stored text back, checking every field; anything else is null. Strict because this
 * value decides which key and which body are sent: a half-read intent could send the key with
 * another amount (422 idempotency_mismatch) or, worse, a wrong amount under a fresh key.
 */
export function parseSavedRefundIntent(text: string | undefined): SavedRefundIntent | null {
  if (text === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { owner, key, paymentId, amountCents, note, createdAt } = value as Record<string, unknown>;
  if (typeof owner !== 'string' || owner === '') return null;
  if (typeof key !== 'string' || key === '') return null;
  if (typeof paymentId !== 'string' || paymentId === '') return null;
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null;
  if (note !== null && (typeof note !== 'string' || note.length > REASON_MAX)) return null;
  // A refund of 0 (or a fraction, or a negative) was never sent: refuse it rather than replay it.
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
    return null;
  }
  return { owner, key, paymentId, amountCents: cents(amountCents), note, createdAt };
}
