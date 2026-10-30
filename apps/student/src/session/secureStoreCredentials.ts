// The CredentialStore the app uses: expo-secure-store, i.e. the iOS Keychain and, on Android,
// values encrypted with a key that lives in the Android Keystore.
//
// A username is not very secret, but it is what lets the app sign someone in without asking, so
// it gets the strictest storage the platform has. Production would keep a refresh token here.
import * as SecureStore from 'expo-secure-store';
import type { CredentialStore } from './credentials';

// SecureStore keys may contain only letters, digits, '.', '-' and '_'.
const USERNAME_KEY = 'session.username';

// Readable only while the phone is unlocked, and never copied to another device (not in iCloud
// Keychain, not in an iTunes/Finder backup). The same options on every call: on iOS the
// accessibility class is part of how the Keychain item is found.
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const secureStoreCredentials: CredentialStore = {
  getUsername: () => SecureStore.getItemAsync(USERNAME_KEY, OPTIONS),
  setUsername: (username) => SecureStore.setItemAsync(USERNAME_KEY, username, OPTIONS),
  clear: () => SecureStore.deleteItemAsync(USERNAME_KEY, OPTIONS),
};
