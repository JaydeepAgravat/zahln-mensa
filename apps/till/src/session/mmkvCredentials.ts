// The till's CredentialStore (see @mensa/api): the signed-in cashier's username in the till's
// MMKV, under `session.username`. On the web, MMKV's stand-in keeps it in localStorage.
//
// Not SecureStore, unlike the student app, for three reasons:
// - expo-secure-store does not exist on the web, and the till runs in a browser too;
// - the username (cashier-campus-1) names the till, not a person, and is printed on the login
//   screen for anyone at the counter to see;
// - the password is never stored at all (the session store keeps it in memory; after a
//   restart the till uses the seeded test password).
// So S2 needs no new native module and no rebuild of the dev client.
// Production would do better: on Android and iOS a device-bound refresh token in SecureStore
// (Keystore / Keychain), on the web an HttpOnly session cookie set by the server, which
// JavaScript cannot read at all.
import type { CredentialStore } from '@mensa/api';
import type { KeyValueStorage } from '@mensa/ui/storage';

export const USERNAME_KEY = 'session.username';

/**
 * A CredentialStore over a key-value storage. `storage` is a function, read on every call:
 * the store is created when src/api is first imported, and the till's MMKV is opened (or
 * falls back to memory) by the root layout; reading it late always gets the current one.
 */
export function mmkvCredentials(storage: () => KeyValueStorage): CredentialStore {
  return {
    // The store's interface is async (SecureStore is); MMKV answers at once.
    getUsername: () => Promise.resolve(storage().getString(USERNAME_KEY) ?? null),
    setUsername: (username) => {
      storage().set(USERNAME_KEY, username);
      return Promise.resolve();
    },
    clear: () => {
      storage().remove(USERNAME_KEY);
      return Promise.resolve();
    },
  };
}
