# ADR-004: On-device storage (MMKV with a SecureStore key, token in memory)

- **Status:** Accepted
- **Date:** 2026-10-30

## Context

The student app keeps three kinds of data on the phone, with different rules:

- **Must survive a kill:** the open pay intent (`key`, `orderId`, `amountCents`, later the payment id). If the app dies while the POST is out, the next start must replay the same key (ADR-003). The write must be finished before the POST leaves, or a crash in between loses the key.
- **Must not leak:** the access token, and anything that would let another person or device act as the student.
- **Convenience:** the first page of History (shown at once, even offline) and the language chosen with the in-app switch. Losing these costs a refetch or a tap.

Who was signed in must also survive a restart, so the app can sign in again silently. The seeded test users all share one published password.

## Decision

**MMKV, encrypted, with its key in SecureStore** (`apps/student/src/storage/mmkv.ts`). `react-native-mmkv` 4 keeps values in a memory-mapped file, so a read or write is a synchronous call. The instance `mensa` is opened with `encryptionType: 'AES-256'`. Its key is created on the first start (16 random bytes from `expo-crypto`, written as 32 hex characters) and stored with `expo-secure-store` (Android Keystore / iOS Keychain) under `storage.mmkvKey`, with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`: readable only while the phone is unlocked, never copied to another device.

**What lives where:**

| Data                  | Where                                                                                               | Notes                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Access token          | memory only (`@mensa/api`, `session/store.ts`)                                                      | Expires after about 5 min; never written to disk. A restart signs in again.               |
| Username              | SecureStore `session.username`                                                                      | Same options as the MMKV key; cleared on sign-out.                                        |
| Password              | the constant `TEST_PASSWORD` (`apps/student/src/session/seededUsers.ts`), in memory while signed in | ZAHLN's seeded test environment; see below.                                               |
| Pay intent            | MMKV `payIntent`                                                                                    | One slot, with `owner`; written before the POST, cleared on a final answer for its order. |
| First page of History | MMKV `history.firstPage`                                                                            | Six row fields, `owner` and `savedAt`; cleared on sign-out.                               |
| Chosen language       | MMKV `language`                                                                                     | `de` or `en`; anything else reads as "no choice".                                         |

**The test password is a constant** because every seeded user of ZAHLN's test environment has the same published password; there is nothing to protect. A production app would never embed a password: it would ask for it once, and better keep a device-bound, revocable refresh token in SecureStore.

**Small interfaces, a memory fallback.** The stores take a three-method `KeyValueStorage` slice (`getString`, `set`, `remove`), so they run in Node tests and could move to another store without changes (`keyValue.ts`). `IntentStore` has `read`, `write`, `clear` (`intentStore.ts`). If SecureStore cannot be used at start, `prepareStorage` (`appStorage.ts`) logs a warning and keeps everything in memory for that run: paying still works; resume after a kill and the saved language do not.

**Validated reads, an owner on every record.** `parseSavedIntent` and `parseCachedHistory` check every field and return null for anything broken: a half-read intent would decide which key is replayed and what amount is shown. Only the intent's owner resumes it (`resumeTarget`): another account replaying it would send the owner's key with its own token. History's cache is shown only to its owner, because an offline start can show the start screen without a sign-out. Sign-out clears the cache on disk (`onSignOut` in `createSessionApi`) and TanStack's memory (`queryClient.clear()`).

**No Android cloud backup:** `allowBackup: false` in `app.config.ts`, so the session and intents are never restored onto another phone.

## Alternatives considered

| Option                      | Why not                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| AsyncStorage                | Asynchronous and plain text: "on disk before the POST" becomes an `await` a crash can overtake, and the intent would sit unencrypted.       |
| `expo-sqlite/kv-store`      | Has a synchronous API but no encryption. Kept as the fallback (PLAN risks): it fits `KeyValueStorage` without touching the stores.          |
| `react-native-keychain`     | Does what `expo-secure-store` does, as a third-party native module; SecureStore is part of the Expo SDK and enough for two small values.    |
| Storing the token           | It expires in about 5 minutes, so a stored token is rarely useful, and a copied backup or a rooted phone would hold a working credential.   |
| Persisting a typed password | Only the constant exists here; in production a stored password is the worst thing to leak. A refresh token is revocable, a password is not. |

## Consequences

Good:

- The intent write is one synchronous call before `payOrder`; when it returns, the key is stored.
- No working credential is ever on disk; the username alone signs nobody in outside this test environment.
- The stores are tested in Node with `memoryKeyValue`; nothing in them imports React Native.

Bad, accepted:

- **The async key read gates start-up.** SecureStore is async, so `app/_layout.tsx` shows the start screen until `prepareStorage()` finishes; every screen after that reads synchronously.
- **iOS Keychain items survive an uninstall.** A reinstall finds the old username and signs that user in silently. Acceptable for test accounts; production would clear the Keychain on the first run after an install (a flag in MMKV, which is deleted with the app).
- **MMKV 4 needs `react-native-nitro-modules`**, a second native dependency, and a dev client (no Expo Go).
- **One intent slot** (ADR-003): a second order overwrites the first unfinished intent.
- **iOS has no `allowBackup`-like switch in this config.** The MMKV file is encrypted and its key is this-device-only; how MMKV behaves when a restored file meets a new key was not tested.

## How to verify

```sh
pnpm --filter @mensa/student test   # 293 tests, no device
```

Tests to read: `storage/intentStore.test.ts` (round trip, survives a restart, a corrupt or incomplete value reads as null), `storage/historyCache.test.ts` (owner check, validation), `storage/language.test.ts`, `packages/api/src/session/store.test.ts` (token in memory, username stored and cleared), `pay/effects.test.ts` (`storeUpdate`: write, clear only for this order), `pay/resume.test.ts` (only the owner resumes).

On a dev build with Rozenite (`pnpm --filter @mensa/student dev:rozenite`), the storage panel or its command-line agent shows the intent being written before the POST and removed after the final answer. On the Android emulator, with `EXPO_PUBLIC_FAULTS="drop=once"` holding the POST open:

```sh
npx rozenite@2.5.0 agent storage list-storages      # mmkv / mensa
npx rozenite@2.5.0 agent storage read-entry --adapterId mmkv --storageId mensa --key payIntent
```

`read-entry` printed `{"owner":"student","intent":{"key":"…","orderId":"…","amountCents":820}}` while the POST was out; `list-entries` afterwards showed `total: 0` (see COMMANDS.md, F6).

Not checked: reading the raw MMKV file from the device to see that it is ciphertext.
