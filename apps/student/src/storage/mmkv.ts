// Opens the app's MMKV file, encrypted with a key that only this app on this phone can read.
//
// MMKV is a key-value store from WeChat: values live in a memory-mapped file, so a read or a
// write is a plain synchronous function call (no await, no bridge round trip). That is why
// it holds the pay intent: the write is finished before the next line, the POST, runs.
//
// Encryption: the file sits in the app's private folder, which other apps cannot read. On a
// rooted phone, or in a device backup, it could be read; so the file is AES-encrypted. The
// key must not sit next to the file, so it lives in SecureStore (Android Keystore / iOS
// Keychain), readable only by this app, only while the phone is unlocked, never copied to
// another device. Reading SecureStore is async; that is the one reason the app has to wait
// for "storage ready" at start (app/_layout.tsx).
import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createMMKV, type MMKV } from 'react-native-mmkv';

// SecureStore keys may contain only letters, digits, '.', '-' and '_'.
const ENCRYPTION_KEY_NAME = 'storage.mmkvKey';

// The same options as the username (secureStoreCredentials.ts): only while unlocked, this
// device only. On iOS the accessibility class is part of how the item is found, so every
// call passes the same options.
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/**
 * Reads the encryption key from SecureStore, creating it on the first start, and opens the
 * MMKV instance `mensa` with it. Rejects if SecureStore cannot be used (appStorage.ts decides
 * what happens then).
 */
export async function openEncryptedMmkv(): Promise<MMKV> {
  let key = await SecureStore.getItemAsync(ENCRYPTION_KEY_NAME, OPTIONS);
  if (key === null) {
    // 16 random bytes from the OS's secure random source, written as 32 hex characters.
    // AES-256 takes a key of up to 32 bytes; 32 hex characters are exactly that (128 bits of
    // randomness, which is what AES-128 would use as its whole key).
    const bytes = await getRandomBytesAsync(16);
    key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(ENCRYPTION_KEY_NAME, key, OPTIONS);
  }
  return createMMKV({ id: 'mensa', encryptionKey: key, encryptionType: 'AES-256' });
}
