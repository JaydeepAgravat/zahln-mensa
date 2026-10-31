// Where the unfinished pay intent lives on the phone, so a killed app can finish the payment.
//
// The rule it serves (PLAN 4.1): the idempotency key is written to disk BEFORE the first POST.
// If the app dies while the request is out, the next start finds the key and replays it, and
// the server answers with the payment that request made (or makes it now, once). Without the
// key on disk, the next start would have to mint a new one, and a second POST with a new key
// is a second payment attempt.
//
// One slot, one JSON value under the key `payIntent`: the app only ever has one payment open.
// Plain TypeScript with no React Native import, so Vitest tests it in Node.
import { cents, type PersistedPayIntent } from '@mensa/domain';
import type { KeyValueStorage } from '@mensa/ui/storage';

/** The storage key of the open pay intent. */
export const INTENT_KEY = 'payIntent';

/**
 * What is stored: the intent, and who made it. `owner` is the username that was signed in.
 * An intent is only resumed for its owner: another account replaying it would send someone
 * else's key with its own token (see resume.ts).
 */
export interface SavedIntent {
  owner: string;
  intent: PersistedPayIntent;
}

export interface IntentStore {
  /** The saved intent, or null when there is none or what is stored cannot be read. */
  read(): SavedIntent | null;
  /** Saves (or replaces) the intent. Synchronous: done when it returns. */
  write(intent: PersistedPayIntent, owner: string): void;
  /** Forgets the intent: the server gave a final answer, or nothing was ever sent. */
  clear(): void;
}

/** The IntentStore on top of MMKV (or any KeyValueStorage). */
export function mmkvIntentStore(storage: KeyValueStorage): IntentStore {
  return {
    read: () => parseSavedIntent(storage.getString(INTENT_KEY)),
    write: (intent, owner) => {
      // Only the fields we need, in a fixed shape: the domain object may carry nothing else
      // today, but a spread would silently store whatever is added to it later.
      const saved: SavedIntent = {
        owner,
        intent: {
          key: intent.key,
          orderId: intent.orderId,
          amountCents: intent.amountCents,
          ...(intent.paymentId === undefined ? {} : { paymentId: intent.paymentId }),
        },
      };
      storage.set(INTENT_KEY, JSON.stringify(saved));
    },
    clear: () => {
      storage.remove(INTENT_KEY);
    },
  };
}

/** An IntentStore in memory, for tests. */
export function memoryIntentStore(): IntentStore {
  let saved: SavedIntent | null = null;
  return {
    read: () => saved,
    write: (intent, owner) => {
      saved = { owner, intent };
    },
    clear: () => {
      saved = null;
    },
  };
}

/**
 * Reads the stored text back into a SavedIntent, checking every field. Anything else
 * (nothing stored, broken JSON, a missing field, a wrong type, a fractional amount) is null.
 * Why so strict: this value decides which key the app replays and how much it says it pays.
 * A half-read intent is worse than none; with none, the payment still shows up in History.
 */
export function parseSavedIntent(text: string | undefined): SavedIntent | null {
  if (text === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.owner !== 'string' || !isRecord(value.intent)) return null;
  const { key, orderId, amountCents, paymentId } = value.intent;
  if (typeof key !== 'string' || key === '') return null;
  if (typeof orderId !== 'string' || orderId === '') return null;
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents < 0) {
    return null;
  }
  if (paymentId !== undefined && typeof paymentId !== 'string') return null;
  const intent: PersistedPayIntent = {
    key,
    orderId,
    // cents() is the domain's only way to make a Cents value; the checks above mean it cannot throw.
    amountCents: cents(amountCents),
    ...(paymentId === undefined ? {} : { paymentId }),
  };
  return { owner: value.owner, intent };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
