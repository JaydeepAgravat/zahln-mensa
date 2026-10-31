// The app's on-device storage, opened once at start: the MMKV instance and the two stores on
// top of it (the pay intent, the cached first page of History). app/_layout.tsx calls
// prepareStorage() and shows the start screen until it has finished; every screen after that
// reads intentStore() and historyCache() synchronously.
//
// If SecureStore cannot be used (it happens on some broken Keystores), the app still runs,
// but with storage in memory only: paying works, only "resume after a kill" and the saved
// language are lost for this run. Refusing to start would be worse for the student at the till.
import { memoryKeyValue, type KeyValueStorage } from '@mensa/ui/storage';
import type { MMKV } from 'react-native-mmkv';
import { mmkvHistoryCache, type HistoryCache } from './historyCache';
import { mmkvIntentStore, type IntentStore } from './intentStore';
import { openEncryptedMmkv } from './mmkv';

let mmkv: MMKV | null = null;
let keyValue: KeyValueStorage = memoryKeyValue();
let intents: IntentStore = mmkvIntentStore(keyValue);
let history: HistoryCache = mmkvHistoryCache(keyValue);
let preparing: Promise<void> | null = null;

async function open(): Promise<void> {
  try {
    mmkv = await openEncryptedMmkv();
    keyValue = mmkv;
    intents = mmkvIntentStore(mmkv);
    history = mmkvHistoryCache(mmkv);
  } catch (error) {
    console.warn('Storage could not be opened; keeping data in memory for this run.', error);
  }
}

/** Opens the storage. Safe to call more than once: later calls get the first call's promise. */
export function prepareStorage(): Promise<void> {
  return (preparing ??= open());
}

/** The pay intent store. Call after prepareStorage() has finished. */
export function intentStore(): IntentStore {
  return intents;
}

/** The cached first page of History. Call after prepareStorage() has finished. */
export function historyCache(): HistoryCache {
  return history;
}

/** The raw key-value storage (the saved language). Call after prepareStorage(). */
export function keyValueStorage(): KeyValueStorage {
  return keyValue;
}

/** The MMKV instance for the Rozenite storage panel; null before start or without disk. */
export function mmkvInstance(): MMKV | null {
  return mmkv;
}
