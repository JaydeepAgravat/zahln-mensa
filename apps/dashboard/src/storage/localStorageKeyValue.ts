// The KeyValueStorage from @mensa/ui/storage over the browser's localStorage, so the shared
// readLanguage/saveLanguage work on the web exactly as they do on MMKV in the Expo apps.
//
// Every access is wrapped in try/catch, because localStorage can throw where the apps' MMKV
// never does: reading `window.localStorage` itself throws a SecurityError when the browser
// blocks site data (some privacy settings, some embedded frames), and setItem throws a
// QuotaExceededError when the origin's storage is full (Safari's private mode used to give a
// quota of 0). In those cases the dashboard keeps working with a copy in memory: the language
// choice then lasts until the next reload, which is the most it can do.
//
// Only the language is stored today. The session is deliberately NOT (see src/api/index.ts).
import { memoryKeyValue, type KeyValueStorage } from '@mensa/ui/storage';

/** Every key gets this prefix, so our keys are recognisable among others on the same origin. */
export const KEY_PREFIX = 'mensa-dashboard.';

/**
 * @param getStorage returns the browser's localStorage. A function, because reading the
 *   property is what can throw; tests pass a fake.
 */
export function localStorageKeyValue(
  getStorage: () => Storage = () => window.localStorage,
): KeyValueStorage {
  // Mirrors every write, and answers whenever localStorage cannot.
  const memory = memoryKeyValue();

  function storage(): Storage | null {
    try {
      return getStorage();
    } catch {
      return null;
    }
  }

  return {
    getString: (key) => {
      try {
        const value = storage()?.getItem(KEY_PREFIX + key);
        if (value !== null && value !== undefined) return value;
      } catch {
        // Fall through to the copy in memory.
      }
      return memory.getString(key);
    },
    set: (key, value) => {
      memory.set(key, value);
      try {
        storage()?.setItem(KEY_PREFIX + key, value);
      } catch {
        // Full or blocked: the copy in memory keeps the value for this page load.
      }
    },
    remove: (key) => {
      const inMemory = memory.remove(key);
      try {
        const stored = storage();
        if (stored === null) return inMemory;
        const existed = stored.getItem(KEY_PREFIX + key) !== null;
        stored.removeItem(KEY_PREFIX + key);
        return existed || inMemory;
      } catch {
        return inMemory;
      }
    },
  };
}
