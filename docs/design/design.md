# Design document: ZAHLN Mensa

This document explains how the three apps are built and why, for an engineer who has not read the code. Every claim points at a file, a decision record (`docs/decisions/`) or a number we measured. Where something is a plan and not built, the text says "would".

Contents:

1. [What was built and what was left out](#1-what-was-built-and-what-was-left-out)
2. [Frontend architecture and what is shared](#2-frontend-architecture-and-what-is-shared)
3. [How a payment moves through its states](#3-how-a-payment-moves-through-its-states)
4. [Shipping releases for an app that cannot be hotfixed](#4-shipping-releases-for-an-app-that-cannot-be-hotfixed)
5. [Security and data on the device](#5-security-and-data-on-the-device)
6. [Technology choices, and what I would change about theirs](#6-technology-choices-and-what-i-would-change-about-theirs)
7. [What the API is missing](#7-what-the-api-is-missing)
8. [Numbers](#8-numbers)

## 1. What was built and what was left out

Built (the full list and the share links are in the [README](../../README.md)):

- **Student app** (`apps/student`, Expo, Android and iOS): sign in as a seeded user, scan the till's QR code (or type the code), review the order with my price, confirm with the phone's lock, pay with an idempotency key that is on disk before the request, survive lost answers and a killed app, History with payment details.
- **Till app** (`apps/till`, Expo, Android tablet, iPad and the browser): cashier login, the mensa's menu with three prices, ring up an order and show its QR code, follow it until paid or expired, refunds in full or in part.
- **Finance dashboard** (`apps/dashboard`, Vite and React): daily totals, payments that need attention, search, payment detail with history, CSV export.
- **Shared packages** (`packages/*`): money, versions and the pay and refund reducers (`domain`), the API client and session store (`api`), German and English (`i18n`), Material 3 design tokens (`tokens`), React Native components (`ui`), tool config (`config`).

`pnpm check` runs 1326 tests on 1 Nov (domain 228, api 240, tokens 55, i18n 40, ui 27, student 271, till 251, dashboard 214).

Left out, on purpose:

- **No crash reporting SDK.** Sentry was planned on 29 Oct and dropped on 1 Nov to keep the last day for verification. Section 4 and [ADR-006](../decisions/ADR-006-crash-reporting-deferred.md) say how it would be wired and what would never be sent.
- **No refund rules beyond the API's.** The till checks that an amount is above 0 and at most `refundableAmountCents`; the server decides the rest (30 days, only confirmed payments, only the cashier's own till).
- **iOS was verified on the simulator only** (iPhone 17 Pro, iPad Pro 11-inch). A physical iPhone needs a paid Apple Developer account.
- **No push notifications.** Every status comes from polling (section 7 explains why).
- **No offline queue.** The only thing kept for later is the one open intent (a payment, an order or a refund) with its key. Nothing is queued to be sent when the network comes back.
- **No component or end-to-end tests.** Screens are tested through pure functions (`screenState.ts`, `effects.ts`, `resume.ts` and others); there is no `*.test.tsx` in the repo. The flows were run by hand on the emulator and the iOS simulator.
- **The till does not read `/config`.** The kill switch and the forced update are shown in the student app only (section 4).

## 2. Frontend architecture and what is shared

One pnpm workspace with Turborepo ([ADR-001](../decisions/ADR-001-monorepo-layout.md)). Packages export their TypeScript source directly ("just in time" packages): Metro, Vite and Vitest compile them together with the app, so there is no build step and no `dist/`. The arrows below are the runtime `dependencies` in each `package.json`.

```mermaid
flowchart TD
  subgraph appsLayer["apps/ (screens, navigation, storage, native modules)"]
    student["apps/student (Expo)"]
    till["apps/till (Expo, also web)"]
    dashboard["apps/dashboard (Vite + React)"]
  end

  subgraph packagesLayer["packages/ (shared, no screens)"]
    api["@mensa/api"]
    faults["@mensa/api/faults (dev builds only)"]
    ui["@mensa/ui"]
    uistorage["@mensa/ui/storage"]
    i18n["@mensa/i18n"]
    tokens["@mensa/tokens"]
    domain["@mensa/domain"]
  end

  student --> api
  student --> domain
  student --> i18n
  student --> tokens
  student --> ui
  student -. dev only .-> faults
  till --> api
  till --> domain
  till --> i18n
  till --> tokens
  till --> ui
  till -. dev only .-> faults
  dashboard --> api
  dashboard --> domain
  dashboard --> i18n
  dashboard --> tokens
  dashboard --> uistorage

  api --> domain
  i18n --> domain
  ui --> tokens
  ui --> i18n
  ui --> domain
  ui --- uistorage
  api --- faults
```

`@mensa/config` (TypeScript, ESLint and Prettier settings) is a dev dependency of every package and app; it is left out of the picture. Three test-only dev dependencies point sideways and form no cycle (listed in ADR-001's 31 Oct update). Nothing imports an app.

**What each package owns, and what it must never know:**

- **`@mensa/domain`**: money as integer cents (`Cents`, checked arithmetic, `formatCents`), the version merge (`mergeNewest`: a lower `version` never replaces a higher one, an equal one is accepted), the server clock from the `Date` header (`createServerClock`), the Berlin day, and the two pure reducers `payIntent.ts` and `refundIntent.ts`. It has no runtime dependencies. Its `tsconfig.json` has `"types": []` and no DOM library, so it cannot even name `fetch` or `setTimeout`. It never knows HTTP, React, storage or the device clock; time comes in as a number.
- **`@mensa/api`**: the typed client (`openapi-fetch` over `schema.d.ts`, generated from ZAHLN's `openapi.json` and committed), `call.ts` (time limit per attempt, retries with jitter for safe calls, one shared re-login), errors as plain data (`errors.ts`), mappers to the domain's read shapes, query option factories for every GET (`queries.ts`, no TanStack dependency) and the session store (`session/`). It knows HTTP and never knows a screen. It imports no native module: where the username is kept is passed in as a `CredentialStore`.
- **`@mensa/i18n`**: German and English texts with typed keys, the i18next setup, the formatting of Berlin days and the labels of payment history events. The device languages are passed in, so it imports nothing from Expo.
- **`@mensa/tokens`**: Material 3 colours generated from one seed (`#0B57D0`), spacing and type, as TypeScript objects (`m3.ts`) for React Native and as CSS custom properties (`m3.css`) for the web. `generate:check` fails when either file drifts from the generator.
- **`@mensa/ui`**: the React Native pieces both Expo apps share (theme provider, `Button`, `StatusChip`, `StateMessage`, the language switch, server-time countdown hooks, accessibility hooks). Its second entry, `@mensa/ui/storage`, is the React-Native-free key-value interface and the saved language; it is the only part the dashboard uses ([ADR-005](../decisions/ADR-005-dashboard-without-a-component-library.md)).
- **The apps** own screens, navigation, native modules, the storage adapters (encrypted MMKV, plain MMKV, `localStorage`) and the effect hooks that run the reducers (`usePayIntent.ts`, `useOrderIntent.ts`).

Components are not shared between the Expo apps and the dashboard (React Native versus DOM). What is shared is the layer below: tokens, texts, domain rules and the API client with its session store.

### One client, one session store, one server clock

Each app creates exactly one of each, once, in its `src/api/index.ts`: `createServerClock()` and `createSessionApi(...)`, which returns `api` and `sessionStore`. Every request goes through that one client, so:

- every request carries the same headers (`X-Candidate-Id`, `X-App-Version`, `Accept`, `Authorization`), set by one middleware (`standardHeaders` in `client.ts`);
- every answer's `Date` header updates the one clock, and every countdown and checking phase reads `serverClock.now()`, never the phone's clock (the phone's clock may be wrong; the order expires by the server's);
- a token that is no longer accepted causes one login, shared by every request that needs it at that moment (`shareInFlight` in `client.ts`), then each request is sent again.

```mermaid
flowchart LR
  screen["Screen"] --> hook["Effect hook + pure reducer"]
  hook --> tq["TanStack Query (reads)"]
  hook --> post["api.call (POSTs)"]
  tq --> post
  post --> mw["standardHeaders middleware: headers, Date to clock"]
  mw --> fm["fault middleware (dev builds only)"]
  fm --> net["fetch to dev.zahln.de"]
  post <--> store["SessionStore: token, re-login"]
  mw --> clock["ServerClock"]
```

**Where the dev-only fault middleware sits.** `@mensa/api/faults` is its own entry point, not exported from `@mensa/api`. Each Expo app calls `installDevFaults(api, baseUrl)` in `src/api/index.ts`; inside, only a `__DEV__` branch adds the middleware with `api.raw.use(...)`, after the standard headers, so it sees the finished request. The student app edits the switches on a dev-only faults screen (`app/faults.tsx`); the till reads them from `?faults=` on the web and from `EXPO_PUBLIC_FAULTS` on a device. The dashboard has none. The code under test is the production code: the same client, the same `call`, the same reducers; only the answers change ([ADR-002](../decisions/ADR-002-api-client.md)). Known gap: the module is imported at the top of `src/devtools/faults.ts`, so it is in release bundles as dead code; it installs nothing there.

## 3. How a payment moves through its states

Two rules decide whether a student is charged twice or told something untrue ([ADR-003](../decisions/ADR-003-pay-flow-as-a-reducer.md)):

1. **Lost is not failed.** A timeout or a dropped connection after the request left the phone means "we do not know". The app never says "failed" then; it checks.
2. **"Paid" only from the server, about our payment.** The pay screen says "Paid" only in the reducer state `confirmed`, which is reached only from a server answer about our own payment id that says `confirmed` (`screenState.ts`: "The only screen that ever says Paid").

They rest on two invariants in the code:

- **The key is on disk before the first byte is sent.** `sendPayment` in `apps/student/src/pay/usePayIntent.ts` calls `intentStore().write(intent, owner)` and only then `payOrder(...)`. MMKV writes synchronously, so when the write returns, the key is stored. The till does the same for `POST /orders` (`useOrderIntent.ts`) and for refunds. A killed app finds the key on the next start and sends the same key again; a new key would be a new payment.
- **One intent, one key.** The key is created in one place (`submit()`, `randomUUID()`), enters the reducer only through `SUBMIT`, and from then on the reducer only copies the same `intent` object forward. A key burnt by `amount_mismatch` or `order_payment_in_progress` is kept as `retiredKey`, and a `SUBMIT` that reuses it is ignored.

### 3a. The student's pay intent

`packages/domain/src/payIntent.ts`, `payIntentReducer(state, event)`, 85 tests in `payIntent.test.ts`. The reducer never fetches, waits or stores; `nextAction(state)` tells the hook what to do, and `usePayIntent.ts` turns every answer into exactly one event (`payProblemToEvent`). An event that does not fit the current state returns the same state, so a double tap or a late answer changes nothing.

Before anything is sent:

```mermaid
stateDiagram-v2
  direction LR
  [*] --> loadingOrder: scan, typed code or link
  loadingOrder --> review: order open
  loadingOrder --> orderBusy: order paying
  loadingOrder --> expired: order expired
  loadingOrder --> failed: order paid, 404, 403
  review --> authenticating: Pay tapped
  review --> orderBusy: newer read says paying
  review --> expired: newer read says expired
  authenticating --> review: prompt cancelled
  authenticating --> submitting: SUBMIT with a new key
  orderBusy --> review: order open again
  orderBusy --> expired: order expired
  orderBusy --> failed: paid by someone else
  submitting --> [*]: see the next diagram
```

After the POST has left (or may have left):

```mermaid
stateDiagram-v2
  direction LR
  [*] --> submitting: key on disk, then POST
  [*] --> checking: resume after a kill, same key
  state refused <<choice>>
  submitting --> submitting: 503 unavailable, attempts 2 to 5
  submitting --> checking: 201 pending, a lost answer, or the 5th 503
  submitting --> confirmed: 201 confirmed
  submitting --> declined: 201 declined
  submitting --> refused: 409
  submitting --> failed: 503 payments_disabled, 422, 404, 403, 400
  checking --> checking: lost, 503, or a refusal that proves nothing
  checking --> confirmed: OUR payment read says confirmed
  checking --> declined: OUR payment read says declined
  checking --> refused: 409 that proves our key never landed
  checking --> expired: order expired with no payment on it
  refused --> expired: order_expired
  refused --> orderBusy: order_payment_in_progress
  refused --> loadingOrder: amount_mismatch, new key needed
  refused --> failed: order_already_paid
  confirmed --> [*]
  declined --> [*]
```

Not drawn, because it applies to every state that is not final: a 401 that the client's one re-login could not fix moves to `blocked` (`signed_out`), and 426 moves to `blocked` (`update_required`). Both keep the saved intent on disk (`intentToPersist`), so the payment is resumed after the sign-in or the update. `blocked`, `confirmed`, `declined`, `expired` and `failed` are final: no event moves them.

The rule for each failure, and why:

| Answer to the pay POST                                                                    | Event         | Next state                                                                                                                      | Why                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 201 (first answer or `Idempotent-Replayed: true`)                                         | `SUBMITTED`   | `confirmed` / `declined` / `checking` with the payment id                                                                       | A replayed body is the ORIGINAL answer (still `pending` after the payment was confirmed; day-1 probe), so a pending body always leads to polling `GET /payments/{id}`.                                                                                                       |
| 503 `unavailable`                                                                         | `RETRY_LATER` | `submitting`, attempt + 1, same key, wait `backoffMs` (full jitter, 0–0.5 s up to 0–8 s); after attempt 5 → `checking`          | The server says nothing happened, so the screen may say "Trying again (n/5)". After five we stop saying "sending" but never say "failed": the next attempt could still land.                                                                                                 |
| 502 `connection_dropped`, 504 `timeout`, our 20 s time limit, no answer, unknown 5xx      | `LOST`        | `checking` with the SAME key                                                                                                    | The payment may exist. The same key makes a repeat safe: the server answers a key it knows with the payment it already made.                                                                                                                                                 |
| 409 `order_expired`, `order_payment_in_progress`, `order_already_paid`, `amount_mismatch` | `REJECTED`    | `expired`, `orderBusy` (key retired), `failed`, `loadingOrder` (key retired, the student confirms the new price with a new key) | In `checking` these are believed because they prove our key never created a payment (`provesKeyUnused`): the server looks the key up before it checks the order, so a key it knew would have been answered with a replay (day-1 probe).                                      |
| 503 `payments_disabled`, 422, 404, 403, 400, an unknown 4xx                               | `REJECTED`    | `failed` from `submitting`; stays in `checking`                                                                                 | These can come before the key lookup, so after a lost answer they prove nothing about the earlier attempt. From `submitting` (every earlier answer was 503 `unavailable`) they are trusted; `payments_disabled` shows the "payments are paused, nothing was charged" screen. |
| 426 `app_version_unsupported`                                                             | `BLOCKED`     | `blocked` (`update_required`), intent kept                                                                                      | The app goes to the update screen; the intent stays on disk and is resumed after the update.                                                                                                                                                                                 |
| 401 after the client's one re-login failed                                                | `BLOCKED`     | `blocked` (`signed_out`), intent kept                                                                                           | The client already logged in again once and replayed (`needsReLogin` in `call.ts`). If that did not help, the user signs in again and the intent is resumed for its owner only.                                                                                              |

**Reads.** In `checking`, the hook polls our payment with `pollDelayMs` (about 1 s, 2 s, 4 s, then every 5 s, half fixed and half random) once it knows the payment id; before that it replays the POST with the same key and reads the order. Every read is merged by `version`: a lower one is dropped, an equal one is accepted, because an expired order keeps its version (day-1 probe). A read of a different payment id is ignored. The screen shows "Checking…" for 10 s, "Taking longer than usual" until 45 s, then "Still being checked" with "Continue in History" and "Keep waiting"; polling never stops while the screen is open (`checkingPhase`, measured in server time). History keeps polling a fresh pending payment at 5 s, 10 s, then 15 s (`history/pending.ts`).

**Resume after a kill.** `resumePayIntent(saved, now)` starts the saved intent in `checking` with the saved key and attempt 1. `initialStateFor` (`apps/student/src/pay/resume.ts`) does this whenever the pay screen opens for the saved order of the signed-in owner, however it was opened (the restart redirect in `app/_layout.tsx`, a deep link, scanning the same QR again), so Pay is never offered twice for an order that may already be paid. The intent is cleared only when the reducer reaches a final answer for that order (`storeUpdate` in `effects.ts`).

### 3b. The till's order intent

`apps/till/src/order/intent.ts`, `orderIntentReducer`, 80 tests in `intent.test.ts`. Same pattern: pure reducer, `useOrderIntent.ts` does the work.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> idle
  idle --> creating: Ring up, key on disk, then POST
  idle --> creating: restart finds an unsent intent
  idle --> resuming: restart finds a saved order id
  creating --> open: 201, first answer or replay
  creating --> failed: lost answer or refusal
  failed --> creating: Try again, same key
  failed --> idle: Discard
  resuming --> open: first read decides
  open --> paying: read says paying
  paying --> open: payment declined, notice
  paying --> paid: read says paid
  open --> expired: countdown at 0, or read says expired
  expired --> paying: late read says paying
  expired --> paid: late read says paid
  paid --> idle: Next order
  open --> idle: Cancel, local only
  expired --> idle: New order
```

`resuming` goes to whichever of `open`, `paying`, `paid` or `expired` the first read says; only `open` is drawn. While `paying`, the screen has no Cancel button (somebody's money is on the way), but the top bar's "New order" still leaves, locally, for a payment that hangs for minutes.

- **Creating.** "Ring up" makes a key; `useOrderIntent.ts` writes `{ owner, key, items, createdAt }` to MMKV, then sends `POST /orders`. A lost answer (no answer, 502, 504) goes to `failed` with the key kept; "Try again" sends the same key and body, and the server answers with the order it already made. Only `idempotency_mismatch` takes a fresh key. The 201 adds the order id on disk, puts the body into the TanStack cache under the order's query key and opens the QR screen.
- **Open → paying → paid.** The QR screen polls `GET /orders/{id}` 5 times at about 2 s after every change of status, then every 5 s, each ±20 % at random (`poll.ts`), and stops at `paid` or `expired`. Reads go through `keepNewest` (the version merge) before they are stored. The order's own status decides the state; the till adds only `TIMED_OUT` (its server-time countdown reached 0, only from `open`) and the "declined" notice (a `paying` order that comes back `open`). While `paying` or `paid` it also reads the payment for the amount, price group and payer.
- **Resume after a reload or kill** (`resume.ts`, `app/_layout.tsx`): an intent with an order id reopens that order's screen (`resuming`, then the first read decides); an unsent intent younger than 5 minutes is sent again with its key; an older one is dropped (`REPLAY_MAX_AGE_MS`), because a replay whose first POST never arrived would create an order nobody waits for. Only the cashier who rang it up resumes it. On the web, a reload of `/order/<id>` restores the same screen.
- **Cancel is local only.** The API has no endpoint to cancel an order; "Cancel order" forgets it on the till, and the order stays `open` on the server until it expires 5 minutes after it was made (`endOrder` in `useOrderIntent.ts`).

Refunds (`packages/domain/src/refundIntent.ts`, `apps/till/src/refunds/`) follow the same rules: key on disk before the POST, a lost answer replays the same key, the payment is read until our refund is `completed` or `failed`.

### 3c. The happy path, phone, server and till

```mermaid
sequenceDiagram
  autonumber
  participant T as Till
  participant S as ZAHLN server
  participant P as Student phone
  participant D as Phone disk (MMKV)
  T->>T: write order key K1 to disk
  T->>S: POST /orders, Idempotency-Key K1
  S-->>T: 201 order open, qrPayload
  T->>T: show QR, poll GET /orders/id every 2 s
  P->>S: scan QR, GET /orders/id
  S-->>P: 200 open, amountCents for my price group
  P->>P: student confirms (fingerprint, PIN or in-app button)
  P->>D: write intent K2, order id, amount
  P->>S: POST /orders/id/payments, Idempotency-Key K2
  S-->>P: 201 payment pending
  T->>S: GET /orders/id
  S-->>T: 200 paying, paymentId
  P->>S: GET /payments/id (1 s, 2 s, 4 s, then 5 s)
  S-->>P: 200 confirmed
  P->>D: clear intent
  P->>P: show Paid
  T->>S: GET /orders/id
  S-->>T: 200 paid
  T->>T: show the payment result
```

### 3d. The lost answer

The case the whole design exists for: the server took the money, and the phone never heard. Produced on the emulator with the dev fault `loseAfter=once,duplicate=always` (section 8).

```mermaid
sequenceDiagram
  autonumber
  participant P as Student phone
  participant D as Phone disk (MMKV)
  participant S as ZAHLN server
  P->>D: write intent K2 before sending
  P->>S: POST /orders/id/payments, key K2
  Note over S: payment created, pending
  S--xP: answer lost, phone sees 504 timeout
  P->>P: LOST, state checking, screen says Checking (yellow)
  P->>P: wait backoffMs, then replay
  P->>S: POST /orders/id/payments, SAME key K2
  alt the first POST landed
    S-->>P: 201 Idempotent-Replayed true, ORIGINAL body (pending)
  else it never arrived
    S-->>P: 201 a new payment, created now, once
  end
  P->>P: now knows the payment id, polls it
  loop until final
    P->>S: GET /payments/id
    S-->>P: 200 pending, then confirmed
  end
  P->>D: clear intent
  P->>P: show Paid
```

If the phone dies at any point after step 1, the next start finds K2 on disk and continues at the replay (section 3a, resume). The replayed body is never shown as a result: it may say `pending` for a payment that is long confirmed, so the phone always reads the payment after a replay.

## 4. Shipping releases for an app that cannot be hotfixed

A payment app in the stores cannot be fixed in minutes: a native fix needs a build, a store review and every student to update, and old versions stay installed for weeks. So a release plan needs ways to act without a new binary: switches on the server, over-the-air updates for JavaScript, and staged rollouts.

### What exists today

- **EAS Build, by hand.** Both Expo apps have `eas.json` with three profiles: `development` (dev client, internal APK, iOS simulator), `preview` (internal APK, iOS simulator) and `production` (Android App Bundle; never built). The shared APKs come from `eas build -p android --profile preview` (student build `b23d391c`, till build `6ec2bc91`, links in the README). Each app has its own EAS project id in `app.config.ts` (`extra.eas.projectId`).
- **Versions.** `version: '1.0.0'` in each `app.config.ts`, sent as `X-App-Version` on every request. `appVersionSource` is `local`; `android.versionCode` is not set, so builds carry Expo's default. Before a store release this would be `appVersionSource: remote` with `autoIncrement` in the production profile, so no two uploads share a version code.
- **`runtimeVersion: { policy: 'appVersion' }`** is set in both `app.config.ts` files. An over-the-air update is only offered to builds with the same runtime version, so JavaScript can never run against native code it was not built with.
- **EAS Update is NOT configured.** `expo-updates` is not installed, there is no `updates.url`, and the build profiles have no `channel`. The runtime version policy is there so that adding it later is safe.
- **CI builds nothing native.** `.github/workflows/ci.yml` runs `pnpm format:check`, `pnpm check` and `pnpm build` on every push; on `main` it deploys the dashboard and the till's web build to Cloudflare Pages, only when `.github/scripts/affected-sites.sh` says the site changed ([ADR-008](../decisions/ADR-008-hosting-the-dashboard-on-cloudflare-pages.md)). A web rollback is "Rollback to this deployment" in Cloudflare, then a `git revert` through CI.

### The two server switches, built and tested

Both come from `GET /config` (`AppConfig`: `paymentsEnabled`, `minAppVersion`), and the server enforces both again on the pay POST. The app only saves the student a useless try; a failed `/config` read never blocks paying (`payButton` in `screenState.ts`), because the server checks anyway.

| Switch                     | Read from `/config` (`configGate.ts`)                                                                                      | Enforced by the server                                                                                                           | Verified on 1 Nov (emulator, dev faults)                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `paymentsEnabled: false`   | Home shows a "Payments are paused" card (Scan and History still work); the pay screen shows the paused card, no Pay button | Pay POST answers 503 `payments_disabled` (`retryable: false`, not retried) → the "paused, nothing was charged" screen            | `paymentsEnabled=false`, `paused=once`                                    |
| `minAppVersion` above ours | Home shows "An app update is required to pay"; Scan and deep links lead to the update screen                               | Pay POST answers 426 `app_version_unsupported` → `blocked: update_required`, update screen, the intent kept for after the update | `minAppVersion=99.0.0`, `appVersion=0.9.0` (the real server answered 426) |

Home reads `/config` with a 60 s `staleTime`, so it reads again when it mounts or the app returns to the foreground (TanStack's focus manager) once the last answer is older than a minute; it does not poll. A switch flipped while a student stares at Home shows at the next of those, or on the pay screen. The update screen has no store button because the app is in no store; a real one would open the store page. The till does not read `/config`; only the pay POST is gated by the server.

### Which path for which bug

```mermaid
flowchart TD
  bug["A bug in a released app"] --> money{"Can it lose or double money now?"}
  money -- yes --> kill["Set paymentsEnabled false on the server"]
  kill --> fix
  money -- no --> fix{"Is the fix JavaScript only?"}
  fix -- yes --> ota["EAS Update to the same runtimeVersion, staged"]
  fix -- no --> store["New build, store staged rollout"]
  store --> old{"Are old builds unsafe to keep?"}
  old -- yes --> minv["Raise minAppVersion once the new build is live"]
  old -- no --> done["Let old builds age out"]
  ota --> watch["Watch errors, roll back by republishing the previous update"]
```

The plan (none of this is configured today):

1. **JS-only fixes over the air.** `npx expo install expo-updates`, then `eas update:configure` (writes `updates.url` and a `channel` per build profile). A fix ships with `eas update --channel production`, first to a share of users (EAS Update's rollout percentage), then to everyone. A bad update is undone by republishing the previous update group. Updates only reach builds with the same `runtimeVersion`, so a native change always needs a new binary.
2. **Native changes through the stores, in stages.** Google Play's staged rollout (for example 5 %, 20 %, 50 %, 100 %, halted on a crash spike) and the App Store's phased release. A release with native changes must bump `version`; with the `appVersion` policy that is also a new runtime version, so no older update can reach it.
3. **Force the upgrade only when the old build is unsafe.** Raise `minAppVersion` after the new build is available in both stores; the old app then shows the update screen and keeps any open intent.
4. **Stop money first.** If a bug can charge twice or show an untrue result, switch payments off on the server before anything else; the app shows "paused, nothing was charged" and History keeps working.

### Crash reporting (deferred)

There is no crash reporting in the apps ([ADR-006](../decisions/ADR-006-crash-reporting-deferred.md)). How it would be wired:

- `@sentry/react-native` in both Expo apps and `@sentry/react` in the dashboard, one project per app, in Sentry's EU data region; the ingest host would be added to `connect-src` in both `_headers` files.
- `beforeSend` would drop request and response headers (the `Authorization` token, the candidate id), request bodies, the idempotency key, payer names and ids, and amounts. Breadcrumbs would be the pay reducer's state names only (`submitting → checking`), never bodies.
- Source maps uploaded by Sentry's Expo plugin during EAS Build, so a release stack trace points at our TypeScript.
- Tags: app version, runtime version, platform. That is what a staged rollout needs to decide "halt" or "continue".

## 5. Security and data on the device

What is kept where ([ADR-004](../decisions/ADR-004-on-device-storage.md)):

| Datum                                                                                                               | Where                                                                                      | Why                                                                                                           | Cleared when                                                             |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Access token (all apps)                                                                                             | Memory only, in the session store (`packages/api/src/session/store.ts`)                    | Needed on every request; expires after about 5 minutes; a copy on disk would be a working credential to steal | Sign-out, app exit, page reload                                          |
| Password (all apps)                                                                                                 | Memory only, a closure variable in `store.ts`, not in the state screens read               | The silent re-login when the token expires                                                                    | Sign-out, app exit, page reload                                          |
| Username, student                                                                                                   | SecureStore `session.username` (Keystore / Keychain, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`)     | Silent sign-in on the next start                                                                              | Sign-out; a restore the server refuses                                   |
| MMKV encryption key, student                                                                                        | SecureStore `storage.mmkvKey`, same options                                                | AES-256 key for the MMKV file; must not sit next to the file                                                  | Uninstall (on iOS the Keychain item survives an uninstall)               |
| Pay intent, student: owner, key, order id, amount, payment id once known                                            | Encrypted MMKV `payIntent`                                                                 | Resume after a kill with the same key                                                                         | A final answer for that order. NOT on sign-out: it is kept for its owner |
| History page 1, student: owner, `savedAt`, per row id, status, amount, created, version, mensa name, attention flag | Encrypted MMKV `history.firstPage`                                                         | History appears at once, also offline; no payer name, no items                                                | Sign-out (`onSignOut`); shown only to its owner                          |
| Language                                                                                                            | MMKV `language` (student encrypted, till plain); `localStorage` `mensa-dashboard.language` | The in-app language choice                                                                                    | Never (not personal)                                                     |
| Username, till                                                                                                      | Plain MMKV `session.username`; on the web `localStorage` `till\session.username`           | Silent sign-in; it names a till, not a person, and is printed on the login screen                             | Sign-out                                                                 |
| Order intent, till: owner, key, item ids and quantities, `createdAt`, order id                                      | Plain MMKV `orderIntent`; on the web `localStorage`                                        | Resume after a kill or reload                                                                                 | Next order, Discard, Cancel, expiry                                      |
| Refund intent, till: owner, key, payment id, amount, note                                                           | Plain MMKV `refundIntent`; on the web `localStorage`                                       | Resume after a kill or reload                                                                                 | Refund completed or failed                                               |
| Dashboard session                                                                                                   | Memory only (`memoryCredentials()` in `apps/dashboard/src/api/index.ts`)                   | A finance tool on shared office PCs must not stay signed in across reloads                                    | Reload shows the login form; sign-out clears the query cache             |

Notes on the table:

- **The till is not encrypted, on purpose.** It keeps no student data (no payer, no student id), only the cashier's own work, worthless without the cashier's login. And `expo-secure-store` does not exist on the web, where the till also runs. On the web, `react-native-mmkv` is a small stand-in over `localStorage` (`apps/till/src/storage/appStorage.ts`).
- **Validated reads.** Every stored intent is parsed field by field (`parseSavedIntent`, `parseSavedOrderIntent`) and anything broken reads as nothing: a half-read intent would decide which key is sent with which body.
- **Only the owner resumes.** Another account replaying an intent would send the owner's key with its own token (`resumeTarget`, `resumeDecision`).
- **No Android backup.** `allowBackup: false` in both `app.config.ts` files, so intents and the username are never restored onto another device.
- **If SecureStore fails** at start, the student app keeps everything in memory for that run (`prepareStorage` in `appStorage.ts`): paying works, resume after a kill does not.

**Transport.** Every request goes to `https://dev.zahln.de` over TLS (the default base URL; `EXPO_PUBLIC_API_URL` / `VITE_API_URL` can point a dev build elsewhere). Every request carries `X-Candidate-Id` (not a secret: it ships inside the APK and only names our sandbox), `X-App-Version`, and, when signed in, `Authorization: Bearer`. POSTs that change money or orders carry an `Idempotency-Key`. There is no certificate pinning.

**Web headers.** Both sites send a Content Security Policy from `public/_headers` with `script-src 'self'`, `connect-src 'self' https://dev.zahln.de`, `frame-ancestors 'none'`, plus `X-Frame-Options: DENY`, `nosniff`, a strict `Referrer-Policy` and a `Permissions-Policy` that denies camera, microphone and location. The dashboard's `style-src` is `'self'` only (nothing inline in its build); the till's needs `'unsafe-inline'`, because Expo's `index.html` and react-native-web add `<style>` elements at run time. Injected CSS can restyle the till, not run code.

**What is NOT protected, and why:**

- **The test password is in both Expo apps** (`TEST_PASSWORD` in `seededUsers.ts` and `seededCashiers.ts`). Every seeded user of ZAHLN's test server has the same published password; there is nothing to protect. A production app would never embed a password: it would keep a device-bound, revocable refresh token in SecureStore (the API has none, section 7).
- **A rooted or jailbroken phone.** Root can read the app's memory (the token, the password) and ask the Keystore for the MMKV key as the app. Encryption at rest protects a copied file or a backup, not a compromised device. There is no root detection.
- **The till's data on the web** is in `localStorage`, readable by any script on that origin; the CSP limits which scripts can run.
- **Dev builds.** The dev client loads JavaScript from Metro, has the faults screen and can show Rozenite panels (only with `WITH_ROZENITE=true`). The shared APKs are `preview` builds without these, but the fault module is in their bundle as inert code (section 2).
- **Screenshots are not blocked.** `FLAG_SECURE` is not set, so the pay and History screens can be captured or shown in the app switcher.
- **Not checked:** that the raw MMKV file on a device is ciphertext (ADR-004).

## 6. Technology choices, and what I would change about theirs

Versions are the exact pins in `pnpm-workspace.yaml`'s catalog.

| Library                             | Version                                   | Why                                                                                                                                        |
| ----------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Expo SDK, React Native, React       | 58.0.21, 0.88.1, 19.3.0                   | Config plugins, dev client and EAS Build without hand-kept native projects; the New Architecture is the only one in SDK 58                 |
| Expo Router                         | 58.0.28                                   | File routes, the `zahln://` deep link mapped to `/pay`, `Stack.Protected` route guards, and a web target for the till                      |
| TanStack Query                      | 5.105.0                                   | Polling with a function `refetchInterval`, `structuralSharing` as the place where an older version is dropped, the same code on RN and web |
| openapi-fetch + openapi-typescript  | 0.17.0, 7.13.0                            | Every path, body and header checked against ZAHLN's spec; HTTP errors returned as values, so "refused" and "no answer" stay apart          |
| react-native-mmkv (+ nitro-modules) | 4.3.2 (0.37.1)                            | Synchronous writes ("on disk before the POST" is one call, not an `await`), AES-256 encryption, a `localStorage` stand-in on the web       |
| expo-secure-store                   | 58.0.2                                    | Keystore / Keychain for the MMKV key and the username                                                                                      |
| expo-local-authentication           | 58.0.2                                    | Fingerprint or face with the device PIN as fallback in one call; an explicit in-app button when the phone has no lock                      |
| expo-camera                         | 58.0.14                                   | QR-only scanning with a scan-once lock                                                                                                     |
| expo-crypto                         | 58.0.7                                    | `randomUUID()` for keys and random bytes for the MMKV key                                                                                  |
| i18next + react-i18next             | 26.5.11, 17.1.9                           | Typed keys, plurals, the same texts in all three apps                                                                                      |
| react-native-performance + Rozenite | 7.0.0, 2.5.0                              | Marks and measures for start, scan and pay; Rozenite's DevTools panels (Query, network, storage, performance) in dev builds only           |
| Vite + react-router (dashboard)     | 8.3.5, 8.5.1                              | A static app behind a login; declarative routes, no server rendering                                                                       |
| Vitest                              | 5.0.5                                     | One test runner for pure packages and app logic, in Node                                                                                   |
| pnpm + Turborepo                    | 12.6.0, 2.11.10                           | Strict `node_modules`, one version per dependency (`catalog:`), a cached task graph; `pnpm check` is the same locally, in hooks and CI     |
| TypeScript                          | 5.9.3                                     | Not 7: Expo 58, typed ESLint rules and Vite state support for 5.x                                                                          |
| Cloudflare Pages + wrangler         | wrangler 4.156.0 (pinned in `deploy.yml`) | Static hosting with our own headers, deployed by our CI only after the checks pass                                                         |
| EAS Build                           | eas-cli 27.2.0                            | Signed APKs from the cloud                                                                                                                 |

Rejected, with the record: axios, orval and a hand-rolled fetch (ADR-002); XState, TanStack mutations and Redux sagas for the pay flow (ADR-003); AsyncStorage, `expo-sqlite/kv-store` and storing the token (ADR-004); MUI, shadcn/ui with Tailwind and TanStack Table on the dashboard (ADR-005); Nx, npm/Yarn workspaces and built packages (ADR-001); Vercel, Netlify, GitHub Pages and Cloudflare's own Git builder (ADR-008).

**What I would change about theirs.** The given stack (Expo, React Native, TypeScript, a REST API with OpenAPI) was a good fit and I kept all of it. What shaped the client most is the API, listed in section 7. The three changes I would ask for first, in this order:

1. **A way to learn a payment's outcome without polling** (server-sent events or a push on status change). Today every phone at the till polls; at the lunch rush that is most of the server's traffic.
2. **A replay that answers with the current state,** or a `GET` by idempotency key. Today a replay returns the original body, so the client must always make a second request, and nothing can tell a client which payment its key made without a POST.
3. **`Retry-After` on 503 and a refresh token on `/sessions`.** The first would let clients back off as the server wants instead of guessing; the second would let the apps keep no password in memory.

## 7. What the API is missing

Each point is checked against `packages/api/openapi.json` or a probe recorded in the journals, with what the client does today because of it.

| Missing                                                                                                                    | Evidence                                                                                                                 | What the client does today                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No push of a status change (no WebSocket, server-sent events or webhook)                                                   | The spec has only request and response operations; it says "poll `GET /payments/{paymentId}` or `GET /orders/{orderId}`" | Polling: the phone reads its payment at about 1, 2, 4, then 5 s (`pollDelayMs`); the till reads the order 5 times at about 2 s after each change, then every 5 s, ±20 % (`poll.ts`); History 5, 10, 15 s                                                                     |
| A replay returns the ORIGINAL body, not the current state                                                                  | Spec: "returns the original payment with `Idempotent-Replayed: true`"; day-1 probe: still `pending` after `confirmed`    | Never trust a replayed body as a result; always read `GET /payments/{id}` after it                                                                                                                                                                                           |
| No way to find a payment by its idempotency key, and a payment read carries no key                                         | No such operation; `Payment` has no key field                                                                            | Only our own 201 or a same-key replay gives our payment id. The spec says a payer sees only their own `paymentId` on the order, so it could be used too; the reducer keeps the conservative rule and uses the order read only to see it expired with nothing on it (ADR-003) |
| An expired order keeps its version                                                                                         | Day-1 probe: status is computed on read                                                                                  | The version merge accepts an EQUAL version (`mergeNewest`, `isStale`), or "expired" would be dropped as not newer                                                                                                                                                            |
| The token's end is not reliable, there is no refresh token, and only the first request after expiry says `session_expired` | Spec: "lasts 5 minutes and can end sooner"; 1 Nov probe: first request `session_expired`, later ones `unauthorized`      | One shared re-login with the password kept in memory on `session_expired` OR `unauthorized`, then the same request again; `invalid_credentials` never re-logs in (ADR-002)                                                                                                   |
| No cancel or void for an open order                                                                                        | No such operation                                                                                                        | The till's Cancel only forgets the order locally; it stays `open` on the server until it expires after 5 minutes                                                                                                                                                             |
| No `Retry-After` on 503 (or anywhere)                                                                                      | Not in the spec                                                                                                          | Full-jitter backoff we chose ourselves: 0–0.5 s doubling up to 0–8 s                                                                                                                                                                                                         |
| No `ETag` / `If-None-Match`                                                                                                | Not in the spec                                                                                                          | Every poll and every menu read downloads the full body; TanStack's structural sharing avoids a re-render when nothing changed                                                                                                                                                |
| `/payments` pages only forward                                                                                             | `PaymentPage` has only `nextCursor`                                                                                      | History and the dashboard search load more pages downward; a refetch of the student's History re-reads every loaded page                                                                                                                                                     |
| Refunds count on the day they complete; totals have no pending-refund figure                                               | Spec of `/reports/daily-totals` and `DailyTotals`                                                                        | A refund of yesterday's payment lands in today's totals; the dashboard shows pending payments apart from gross and says nothing about refunds still in progress                                                                                                              |
| One `minAppVersion` for every client, and only the pay POST checks it                                                      | `AppConfig` has two fields; 426 is listed only on `POST /orders/{orderId}/payments`                                      | Only the student app reads the switches; the till and the dashboard send `X-App-Version` but cannot be forced to update. No store URL or message comes with the config, so the texts are the app's own                                                                       |
| `qrPayload` is a custom scheme (`zahln://pay?order=…`)                                                                     | Spec: "Show this as a QR code"; DAY-2 gap: another installed app claimed `zahln://` on the iOS simulator                 | We show it unchanged; moving to universal links or App Links would need the server to send an `https://` link (ADR-007)                                                                                                                                                      |

## 8. Numbers

Measured on 1 Nov 2026 unless stated. Emulators run on an Apple-silicon Mac; they are not a real low-end phone, so these are indications, not promises.

| Measure                     | Result                                                                   | Conditions                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cold start, release APK     | 0.68–0.70 s to a fully drawn first screen; 149–274 ms to the first frame | Preview APK (EAS build `b23d391c`) on the `Pixel_5` AVD (Android 11); `adb shell am start -W` TotalTime and screenshot hashes every ~100 ms; no remembered user (no login on start) |
| Cold start, dev client      | 9.5–10.0 s                                                               | `Small_Phone` AVD (1 GB RAM, Android 15), bundle from Metro, unminified, including a real login. Shows the marks work; not a release number                                         |
| Scan to review              | 285–374 ms                                                               | Code typed on the scan screen until the review with the price is on screen; includes `GET /orders/{id}`                                                                             |
| Confirm to result           | 3.2–3.7 s                                                                | In-app confirm to "Paid"; mostly the server's pending time                                                                                                                          |
| History list                | 77 rows over 4 pages, scrolled smoothly                                  | Every payment the seeded `student` has; a 500-row check was not reachable with this account                                                                                         |
| Server latency              | median about 190 ms                                                      | 478 probe requests on 29 Oct; none answered 502, 503 or 504                                                                                                                         |
| Payment pending → confirmed | 1.4–5.7 s (25 of 25 confirmed)                                           | Day-1 probe, 29 Oct                                                                                                                                                                 |
| Token lifetime              | about 5 minutes                                                          | Day-1 probe (expired at about 5 min 16 s); 1 Nov probe for the `session_expired` / `unauthorized` shape                                                                             |
| Dashboard bundle            | one JS chunk of 449 kB (140 kB gzip), CSS 27 kB (5.5 kB gzip)            | `pnpm --filter @mensa/dashboard build` on 31 Oct (ADR-005)                                                                                                                          |

The performance marks are in `apps/student/src/perf/marks.ts` (`cold-start`, `js-start`, `scan-to-review`, `confirm-to-result`, `history:rows`); dev builds log them as `[perf]` lines, release builds mark the same moments without logging.

**Failure paths run on 1 Nov**, on the `Small_Phone` emulator (student dev client) against the real server, with the till's web build ringing up the orders. Every order ended Paid on both sides unless stated. The switch names are the fault settings in `packages/api/src/faults.ts`.

| Switches                                                     | What happened                                                                                                                                                     |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `on=pay,loseAfter=once,duplicate=always`                     | Pending, "Checking your payment…", then Paid in about 8 s; one real POST reached the server (ADR-003)                                                             |
| `on=pay,failBefore=once`                                     | Nothing visible: the same-key retry absorbed the single 503                                                                                                       |
| `on=pay,failBefore=always`                                   | "Trying again (5/5)", then checking ("Taking longer than usual"), never "failed"; after Reset and the deep link, the resumed intent replayed its key and was Paid |
| `on=pay,expireSession=once`                                  | Nothing visible: silent re-login, then Paid                                                                                                                       |
| `on=pay,drop=once`                                           | "Sending…" for 20 s (the pay time limit), then checking, then Paid                                                                                                |
| `on=all,latencyMs=5000,staleRead=always`                     | Two 5 s waits, then Paid; the `version − 1` reads changed nothing                                                                                                 |
| Till web `?faults=on=order,loseAfter=always`                 | "No answer… Try again sends the same request again"; a reload without faults resumed the intent and opened the order the server had created on the "lost" attempt |
| Till web `?faults=on=refund,loseAfter=once,duplicate=always` | "Refund requested, checking…", then refunded                                                                                                                      |
| `paymentsEnabled=false`                                      | Home: "Payments are paused" card; pay screen: paused card, no Pay button                                                                                          |
| `minAppVersion=99.0.0`                                       | Home: "An app update is required to pay"; Scan and the deep link lead to the update screen                                                                        |
| `appVersion=0.9.0`                                           | The real server answered the pay POST with 426; update screen; the intent stayed on disk as `blocked`                                                             |
| `paused=once`                                                | Pay → "Payments are paused… Nothing was charged"                                                                                                                  |
| No fault: token left to expire                               | Student app and till web, tokens 6–7 minutes old: both kept working after one re-login (before the `unauthorized` fix, both signed out)                           |
