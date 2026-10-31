import { LANGUAGE_KEY, readLanguage, saveLanguage } from '@mensa/ui/storage';
import { describe, expect, it } from 'vitest';
import { KEY_PREFIX, localStorageKeyValue } from './localStorageKeyValue';

/** A Storage in a Map, like the browser's (getItem answers null for a missing key). */
function fakeStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
    clear: () => values.clear(),
  };
}

/** What a browser that blocks site data does: reading window.localStorage throws. */
const blocked = (): Storage => {
  throw new DOMException('The operation is insecure.', 'SecurityError');
};

describe('localStorageKeyValue', () => {
  it('reads and writes localStorage under the prefix', () => {
    const storage = fakeStorage();
    const kv = localStorageKeyValue(() => storage);
    kv.set('language', 'de');
    expect(storage.getItem(`${KEY_PREFIX}language`)).toBe('de');
    expect(kv.getString('language')).toBe('de');
  });

  it('reads what an earlier page load saved', () => {
    const kv = localStorageKeyValue(() => fakeStorage({ [`${KEY_PREFIX}language`]: 'en' }));
    expect(kv.getString('language')).toBe('en');
  });

  it('answers undefined for a key that was never set', () => {
    expect(localStorageKeyValue(() => fakeStorage()).getString('language')).toBeUndefined();
  });

  it('removes a key and says whether it was there', () => {
    const storage = fakeStorage({ [`${KEY_PREFIX}language`]: 'de' });
    const kv = localStorageKeyValue(() => storage);
    expect(kv.remove('language')).toBe(true);
    expect(storage.getItem(`${KEY_PREFIX}language`)).toBeNull();
    expect(kv.getString('language')).toBeUndefined();
    expect(kv.remove('language')).toBe(false);
  });

  it('keeps working in memory when the browser blocks localStorage', () => {
    const kv = localStorageKeyValue(blocked);
    expect(kv.getString('language')).toBeUndefined();
    kv.set('language', 'de');
    expect(kv.getString('language')).toBe('de');
    expect(kv.remove('language')).toBe(true);
    expect(kv.getString('language')).toBeUndefined();
  });

  it('keeps the value in memory when localStorage is full', () => {
    const full = fakeStorage();
    full.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    const kv = localStorageKeyValue(() => full);
    kv.set('language', 'en');
    expect(kv.getString('language')).toBe('en');
  });

  it('works with the shared language helpers', () => {
    const storage = fakeStorage();
    const kv = localStorageKeyValue(() => storage);
    expect(readLanguage(kv)).toBeNull();
    saveLanguage(kv, 'de');
    expect(storage.getItem(KEY_PREFIX + LANGUAGE_KEY)).toBe('de');
    // A new page load: a fresh adapter over the same localStorage.
    expect(readLanguage(localStorageKeyValue(() => storage))).toBe('de');
  });
});
