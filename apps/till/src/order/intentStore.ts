// Where the till keeps the order it is ringing up, so a killed app finishes it instead of
// forgetting it (the same rule as the student's pay intent, PLAN 4.1 / 4.2).
//
// The idempotency key is written to disk BEFORE POST /orders leaves. If the tablet dies while
// the request is out, the next start finds the key and sends it again: the server answers with
// the order that request made (or makes it now, once). Without the key on disk, the next start
// would need a new key, and a second POST with a new key is a second order. Once the 201
// arrives, the order id is added, so a restart reopens the QR screen of that order.
//
// One slot, one JSON value under the key `orderIntent`: a till shows one order at a time.
// Cleared on "Discard", "New order" / "Cancel order", and when the order has expired.
// Plain TypeScript with no React Native import, so Vitest tests it in Node.
import type { KeyValueStorage } from '@mensa/ui/storage';
import type { OrderItem, OrderItems } from './intent';

/** The storage key of the order intent. */
export const ORDER_INTENT_KEY = 'orderIntent';

/** What is stored. */
export interface SavedOrderIntent {
  /** The cashier who rang it up. Only they resume it: another account would send their key. */
  owner: string;
  /** The idempotency key of POST /orders. */
  key: string;
  /** The body's lines, so a replay sends exactly the same body (another body = 422). */
  items: OrderItems;
  /** When the intent was made (ISO, server time): a very old unsent intent is not replayed. */
  createdAt: string;
  /** Set once the 201 arrived: the order to show again after a restart. */
  orderId?: string;
}

export interface OrderIntentStore {
  /** The saved intent, or null when there is none or what is stored cannot be read. */
  read(): SavedOrderIntent | null;
  /** Saves (or replaces) the intent. Synchronous: done when it returns. */
  write(saved: SavedOrderIntent): void;
  /** Forgets it. */
  clear(): void;
}

/** The store on top of MMKV (or any KeyValueStorage). */
export function mmkvOrderIntentStore(storage: KeyValueStorage): OrderIntentStore {
  return {
    read: () => parseSavedOrderIntent(storage.getString(ORDER_INTENT_KEY)),
    write: (saved) => {
      // Only the known fields, in a fixed shape: a spread would store whatever is added later.
      const value: SavedOrderIntent = {
        owner: saved.owner,
        key: saved.key,
        items: saved.items.map(({ itemId, quantity }) => ({ itemId, quantity })),
        createdAt: saved.createdAt,
        ...(saved.orderId === undefined ? {} : { orderId: saved.orderId }),
      };
      storage.set(ORDER_INTENT_KEY, JSON.stringify(value));
    },
    clear: () => {
      storage.remove(ORDER_INTENT_KEY);
    },
  };
}

/**
 * Reads the stored text back, checking every field; anything else is null. Strict because this
 * value decides which key and which body are sent to the server: a half-read intent could send
 * the key with another body (422 idempotency_mismatch) or replay an empty order.
 */
export function parseSavedOrderIntent(text: string | undefined): SavedOrderIntent | null {
  if (text === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { owner, key, items, createdAt, orderId } = value;
  if (typeof owner !== 'string' || owner === '') return null;
  if (typeof key !== 'string' || key === '') return null;
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null;
  if (orderId !== undefined && (typeof orderId !== 'string' || orderId === '')) return null;
  if (!Array.isArray(items) || items.length === 0) return null;
  const lines: OrderItem[] = [];
  for (const item of items) {
    if (!isRecord(item)) return null;
    const { itemId, quantity } = item;
    if (typeof itemId !== 'string' || itemId === '') return null;
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1) {
      return null;
    }
    lines.push({ itemId, quantity });
  }
  return { owner, key, items: lines, createdAt, ...(orderId === undefined ? {} : { orderId }) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
