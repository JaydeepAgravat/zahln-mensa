# Day 2: Friday 30 October 2026, student app

First commit `e376ca4` at 11:40, last commit `52ea318` at 16:03; 16 commits (F1 3, F2 1, F3 1, F4 1, F5 2, F6 4, F7 2, F8 1, F9 1). End of day: the student app signs in, scans, reviews, pays with a persisted key, survives lost answers and a kill, shows History and announces state changes to TalkBack. Tests: domain 199, api 151, tokens 53, i18n 26, student 293 (722 in all); `pnpm check` runs 19 Turbo tasks, green.

At about 11:40 I changed the plan: both Expo apps must run on Android **and** iOS. Daily work stayed on the Android emulator; every commit with native code or app config was also built and launched on the iPhone 17 Pro simulator.

How the work was done, as on day 1: Claude wrote the code and the walk-throughs from my decisions and briefs (Fable 5.1 as the session model, Opus as a background implementer per commit). I reviewed every diff before it was committed, decided every commit, studied a question-and-answer walk-through for each one, and rebuild every commit by hand in a separate practice repo. Commits carry no AI trailer.

## What we built

| Task | Commit    | What it does                                                                                                             | Tests (+)  |
| ---- | --------- | ------------------------------------------------------------------------------------------------------------------------ | ---------- |
| F1   | `e376ca4` | `@mensa/tokens`: Material 3 light and dark colours from one seed, spacing, type, status styles, contrast tests           | 53         |
| F1   | `d9031b5` | `apps/student`: Expo SDK 58, Router, dev client, `app.config.ts` (Android and iOS), `eas.json`, light theme provider     |            |
| F1   | `88d0e16` | Rozenite DevTools panels (TanStack Query, network, performance, MMKV storage) only with `WITH_ROZENITE=true`             |            |
| F2   | `c0e5ebf` | `@mensa/i18n`: German and English with typed keys, device language with English fallback, in-app switch                  | i18n 22    |
| F3   | `9a09171` | Pick a seeded user, token in memory, username in SecureStore, silent re-login, `Stack.Protected` route guard             | 28, i18n 2 |
| F4   | `355a129` | Scan the till QR (`expo-camera`, scan-once lock), `zahln://pay?order=` deep link, typed-code fallback, permission states | 29         |
| F5   | `50b717e` | Review: the order with my price, server-time countdown, expired / not found / someone else paying                        | 37         |
| F5   | `3fb5367` | `GET /config`: payments paused card, update-required screen                                                              | 25         |
| F6   | `97ebdf9` | Pay: device confirm (or in-app confirm), key in encrypted MMKV before the POST, reducer-driven `/pay`, haptics           | 58         |
| F6   | `28ea576` | Lost answers: same-key replay with backoff while polling, checking phases, dev fault switch via `EXPO_PUBLIC_FAULTS`     | 19         |
| F6   | `eb121cf` | Resume an unfinished payment after a kill, for its owner only                                                            | 8          |
| F6   | `45e310c` | Remember the chosen language in MMKV                                                                                     | 6          |
| F7   | `63c3d6c` | History: cursor pages, version merge, polling while a row is pending, cached first page, "still being checked" banner    | 49, i18n 2 |
| F7   | `dc3fe25` | Payment detail with refunds and the history timeline                                                                     | 19         |
| F8   | `a690872` | Accessibility: announce state changes once, focus on results, labels, headings, large text                               | 15         |
| F9   | `52ea318` | `extra.eas.projectId` from `eas init`, so EAS Build finds the project                                                    |            |

Decisions are written up in [ADR-003](../decisions/ADR-003-pay-flow-as-a-reducer.md) and [ADR-004](../decisions/ADR-004-on-device-storage.md).

## Decisions and the alternative we rejected

| Decision                                                   | Rejected                                  | Why                                                                                                     |
| ---------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Android **and** iOS from the same `app.config.ts`          | Android only                              | My decision at 11:40; the JavaScript is the same, and every native module we use supports iOS           |
| Expo with our own dev client                               | Expo Go; bare React Native                | Expo Go cannot load MMKV or our scheme; Expo still gives config plugins and EAS                         |
| `Stack.Protected` route guard                              | Redirect effects on each screen           | Signed-out screens do not exist in the navigator; no flash of the wrong screen                          |
| Two API clients (a plain one for logins)                   | One client for everything                 | A login through the main client could start a re-login that waits for itself                            |
| One reducer-driven `/pay` route                            | Screens per step; TanStack mutations      | One state per moment, every transition tested in Node (ADR-003)                                         |
| In-app "Confirm payment" when the phone has no screen lock | Block paying; skip confirmation silently  | The system prompt cannot appear without a lock; an explicit button with a notice still asks the student |
| Encrypted MMKV, key in SecureStore; token in memory        | AsyncStorage; storing the token           | Synchronous write before the POST; no working credential on disk (ADR-004)                              |
| One pay-intent slot                                        | A list of open intents                    | The student pays one order at a time at a till; a second slot is a product decision                     |
| `@mensa/api` query options reused as plain objects         | Query hooks inside `@mensa/api`           | No TanStack dependency in the package; the app spreads the options and adds `refetchInterval`           |
| History merged by `version` in `structuralSharing`         | Merge in `select`; take the newest answer | Every write to the cache passes it, so an old read never replaces a newer row                           |
| Cache only page 1 of History (six fields, with the owner)  | Cache every page; no cache                | Shown at once offline, little personal data on the phone, little to validate on read                    |
| Announce a text once, when it changes                      | Live region on the ticking chip           | The checking screen re-renders every second; a screen reader would talk without pause                   |
| Fault switch read from `EXPO_PUBLIC_FAULTS` at bundle time | A dev panel screen now                    | One small file (`src/devtools/faults.ts`); a panel can come on Sunday                                   |
| iOS builds for the simulator only                          | Device builds                             | A physical iPhone needs a paid Apple Developer account, which is not assumed                            |

## Trade-offs

- **Two layers for the pay flow.** The reducer is pure and tested; the hook does the work. Reading one payment means reading both.
- **One intent slot.** Paying a second order while the first is unfinished overwrites the first; its result is then only in History.
- **The order poll cannot name our payment.** In `checking` only the same-key replay identifies it; the order only tells us it expired with nothing on it.
- **Offline is slow to notice.** About 30 s (three 8 s attempts) before the list says it could not refresh, and nothing refetches when the network returns; `@react-native-community/netinfo` would fix both, as a new native dependency.
- **A History refetch re-reads every loaded page.** Consistent pages at the cost of a few small requests; `maxPages` could cap it.
- **The fault module ships as dead code.** `@mensa/api/faults` is imported statically in `src/devtools/faults.ts`; in a release build `__DEV__` is false and nothing is installed, but the code is in the bundle.
- **The shared re-login can log in twice** for a request already in flight, and **`once` faults mutate the settings object** (both from ADR-002, still open).
- **The detail screen does not poll a final payment,** so a refund made at the till while it is open appears on the next open.

## Gaps closed

1. **F1, F6: slicing a workspace into commits.** I thought each slice could be committed while later files sat untracked. → The git hooks run `pnpm exec`, which checks the install against every `package.json` on disk, tracked or not; an untracked app needing catalog entries from a later slice failed the hook. → For the first F1 commit the untracked folder was parked outside the repo. In F6 a `git add <folder>` pulled two files of a later slice into the first commit; amended before push. Stage files, not folders.
2. **F1, colour generator.** `@material/material-color-utilities` 0.4.0 cannot be imported under Node (an import without the `.js` extension). → Pinned 0.3.0, which reproduces every token exactly.
3. **F1, Expo SDK 58 changes.** `expo install --check` wants TypeScript ~6.0.3; we keep 5.9.3 (ADR-001) and exclude it in `expo.install.exclude`. `newArchEnabled` and the top-level `splash` key are gone in SDK 58: the New Architecture is the only one, the splash comes from the `expo-splash-screen` plugin.
4. **F1, two Reacts.** Rozenite's prebuilt DevTools page declares React 19.2.3; expo-doctor reported a second React. → pnpm `overrides` force the catalog's React 19.3.0, the version React Native 0.88.1 was built against.
5. **F1, iOS build on this Mac.** CocoaPods crashed without a UTF-8 locale. → `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8`. Expo's "bring Simulator to front" step needs macOS Automation permission; the app was launched with `xcrun simctl launch`.
6. **F2, German on the emulator.** `setprop persist.sys.locale` did nothing: the image is not debuggable (`ro.debuggable=0`). → Changed through the Settings screens over adb.
7. **F3, the client and the session store need each other.** → A second plain client for logins breaks the loop: a login never carries a token (live: the server ignores a token on `/sessions`) and can never start a re-login.
8. **F4, native config not applied.** `expo run:android` did not apply a new config plugin to the existing `android/` folder. → `expo prebuild --platform android` first. Also: Metro started with `CI=1` does not watch files.
9. **F4, `zahln://` is not ours.** On the iOS simulator another installed app ("Zahln", `de.zahln.app`) claims the scheme and opened instead. → Custom schemes are not exclusive; production should use universal links / App Links (planned ADR-007). iOS deep-link tests used the bundle-id scheme.
10. **F4, a real QR scan without a phone.** → Generate a QR PNG, set it as the virtual scene's wall poster (`adb emu virtualscene-image`, `Toren1BD.posters`), start the emulator with `-camera-back virtualscene`. The scanner navigated once.
11. **F6, abort reasons on device.** React Native's fetch rejects with a generic `AbortError` whatever reason is passed. → Confirmed on the emulator; timeout versus cancel stays decided by our own flags (ADR-002).
12. **F6, an effect that aborts its own POST.** An effect keyed on the action object would restart on every state change in `checking` and abort the POST in flight. → Effects are keyed on `actionKey` (kind, key, attempt; payment id for polling) with `useEffectEvent`, so we never cause a lost answer ourselves.
13. **F6, `order.paymentId` in `checking`.** I expected the order poll to tell us our payment. → It may be someone else's payment, so the reducer ignores it by design; only the same-key replay identifies ours, and the order only shows that it expired with nothing on it.
14. **F5, a second home screen.** `router.replace('/')` on the update-required screen stacked a second home. → `router.dismissTo('/')`. The pay screen's "Done" still uses `replace('/')` and stacks a second home after a resumed payment (open, see below).
15. **F7, `GET /payments` facts.** A payer sees only their own payments, newest first; `limit` defaults to 50, max 200; the cursor is a keyset (base64 of `createdAt` + id); `status=pending` works; `version` grows with refunds.
16. **F7, refetch cost and offline.** A refetch of an infinite query re-reads every loaded page: accepted, `maxPages` could cap it. Offline detection takes about 30 s and nothing refetches when the network returns (netinfo deferred).
17. **F8, what TalkBack really did.** A plain wrapper View with `accessibilityLiveRegion` is flattened by Android, so nothing was spoken until the wrapper was an accessible element. A countdown label with seconds made TalkBack talk every second → whole minutes. TalkBack read the edit box's placeholder, not its label → `accessibilityLabelledBy`. The native header title was not a heading → a custom heading title. Google TTS crashes on this emulator image, so speech was checked in TalkBack's log, not by ear.
18. **F7, iOS dev client and deep links.** `zahln://history/<id>` made the iOS dev client try to load it as a bundle ("Unable to resolve module ./index"); Android routes it. → Open; recheck on a real build.
19. **F6, which confirm path ran.** The emulator has no screen lock and no enrolled biometrics, so the in-app confirm ran there; the iOS simulator showed the passcode prompt. → A real fingerprint match is untested until the phone test.
20. **F9, `eas init`.** It cannot write to a TypeScript app config. → The project id was pasted into `app.config.ts` by hand. The Android keystore was generated remotely in non-interactive mode.

## Devices and builds

| Target           | Details                                                                           | Used for                                     |
| ---------------- | --------------------------------------------------------------------------------- | -------------------------------------------- |
| Android emulator | `Small_Phone`, 1 GB, 720×1280, Android 15 (API 35); no screen lock, no biometrics | Daily work, faults, TalkBack, font scale 2.0 |
| iPhone simulator | iPhone 17 Pro, Xcode 26.6, CocoaPods 1.16.2                                       | Every commit with native code or app config  |
| EAS preview APK  | Project `zahln-mensa-student` under my personal Expo account                      | Installing on my Android phone               |

The first preview APK (`eas build -p android --profile preview`) took about 20 minutes: [build b0195978](https://expo.dev/accounts/jaydeepagravat/projects/zahln-mensa-student/builds/b0195978-f1f6-430c-a701-b06df5fdf976). It was built from `main` at `dc3fe25`, so it does not contain F8. The phone test is pending tonight: scan the till QR with the real camera, and confirm with a fingerprint.

`eas.json` iOS profiles build for the simulator (`ios.simulator: true`). A physical iPhone needs a paid Apple Developer account, which is not assumed.

Still open from today: a deep link that arrives while signed out loses the order (resume covers only a saved intent); the chosen language is not applied to the phone's own per-app language setting; iOS Keychain items survive an uninstall, so a reinstall signs the old user in silently; the pay screen's "Done" after a resumed payment leaves two home screens in the stack.

## What I would do differently

- **Start the EAS build earlier.** The plan said before F7; it ran after F7, so the APK lacks F8 and the phone test slipped to the evening.
- **Stage files, not folders,** whenever one working tree becomes several commits.
- **Fix small navigation bugs when found.** The second home after "Done" was noticed in F7 and left for later; it is a one-line change.
- **Get a device with a fingerprint into the loop on day 2.** The emulator only ever ran the in-app confirm, so the main confirm path waits for the phone.

## Tomorrow

Saturday is the till and the dashboard (PLAN S1 to S12). The till is a second Expo app for a tablet, landscape, kept awake and also built for the web: a cashier logs in, sees the mensa's menu with the three price columns, rings up an order with a persisted key and shows its QR with a server-time countdown, then polls the order until it is paid or expired and shows the payment. Refunds in full or in part go through the same intent pattern, with every 409 and 422 code turned into a sentence. The dashboard is a Vite and React app with the Material 3 tokens as CSS variables and a finance login: daily totals per mensa and till, a "needs attention" list and payment search with cursor pages, a payment detail with its history, a CSV export that walks every page, and a deploy to Cloudflare Pages from CI. The day ends with ADR-005 (dashboard without a component library) and the day-3 journal.
