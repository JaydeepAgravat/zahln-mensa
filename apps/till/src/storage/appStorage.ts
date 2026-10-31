// The till's on-device storage: one plain MMKV instance, opened once at start.
//
// Not encrypted, and no key in SecureStore, unlike the student app, for two reasons:
// - the till keeps no personal data of a student: the language, the cashier's username, the
//   order being rung up (item ids, quantities, the order id and its idempotency key) and, from
//   S5, the refund intents: the cashier's own work, worthless without the cashier's login;
// - expo-secure-store does not exist on the web target, and the till runs in a browser too.
//
// On Android and iOS MMKV is a memory-mapped file in the app's private folder. On the web
// react-native-mmkv ships a small stand-in over the browser's localStorage: each key is stored
// as `till\<key>` (the id, a backslash, the key), reads and writes stay synchronous, and it
// refuses an encryption key. So the same calls work on all three targets.
import { memoryKeyValue, type KeyValueStorage } from '@mensa/ui/storage';
import { createMMKV, type MMKV } from 'react-native-mmkv';
import { mmkvOrderIntentStore, type OrderIntentStore } from '../order/intentStore';
import { mmkvRefundIntentStore, type RefundIntentStore } from '../refunds/intentStore';

let mmkv: MMKV | null = null;
let keyValue: KeyValueStorage = memoryKeyValue();

/**
 * Opens the storage. Synchronous (no key to fetch first), and safe to call more than once.
 * If MMKV cannot be opened (e.g. a browser that blocks storage), the till still runs with
 * memory only: just the saved language is lost for this run.
 */
export function prepareStorage(): void {
  if (mmkv !== null) return;
  try {
    mmkv = createMMKV({ id: 'till' });
    keyValue = mmkv;
  } catch (error) {
    console.warn('Storage could not be opened; keeping data in memory for this run.', error);
  }
}

/** The key-value storage (the saved language). Call after prepareStorage(). */
export function keyValueStorage(): KeyValueStorage {
  return keyValue;
}

/**
 * The order being rung up (key `orderIntent`, see order/intentStore.ts). Built on each call
 * over the current storage, so it always writes where keyValueStorage() does.
 */
export function orderIntentStore(): OrderIntentStore {
  return mmkvOrderIntentStore(keyValue);
}

/**
 * The refund being sent (key `refundIntent`, see refunds/intentStore.ts). Built on each call,
 * like orderIntentStore().
 */
export function refundIntentStore(): RefundIntentStore {
  return mmkvRefundIntentStore(keyValue);
}

/** The MMKV instance (for the Rozenite storage panel later); null without disk. */
export function mmkvInstance(): MMKV | null {
  return mmkv;
}
