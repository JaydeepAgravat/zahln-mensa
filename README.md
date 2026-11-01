# ZAHLN Mensa take-home

A pnpm + Turborepo monorepo for the ZAHLN Mensa payment apps: a student app, a till app and a web dashboard.

Start with the design document: [`docs/design/design.md`](docs/design/design.md) (architecture, the payment states, releases, security, the API's gaps, numbers).

## Share

| What                  | Link                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Student app (Android) | [APK](https://github.com/JaydeepAgravat/zahln-mensa/releases/download/v1.0.0/zahln-mensa-student-1.0.0.apk) 1.0.0 (versionCode 2) from [EAS build d227ec4a](https://expo.dev/accounts/jaydeepagravat/projects/zahln-mensa-student/builds/d227ec4a-a492-408b-b6ae-3179185a79f4), also on [Release v1.0.0](https://github.com/JaydeepAgravat/zahln-mensa/releases/tag/v1.0.0) (`student`, `staff` or `guest`) |
| Till app (Android)    | [APK](https://github.com/JaydeepAgravat/zahln-mensa/releases/download/v1.0.0/zahln-mensa-till-1.0.0.apk) 1.0.0 (versionCode 2) from [EAS build 4ed09add](https://expo.dev/accounts/jaydeepagravat/projects/zahln-mensa-till/builds/4ed09add-90cc-453c-9173-b9467c89f35f), also on [Release v1.0.0](https://github.com/JaydeepAgravat/zahln-mensa/releases/tag/v1.0.0) (a tablet in landscape; pick a till)  |
| Till in the browser   | <https://zahln-mensa-till.pages.dev> (pick a till; no password to type)                                                                                                                                                                                                                                                                                                                                     |
| Finance dashboard     | <https://zahln-mensa-dashboard.pages.dev> (`finance` / `test1234`)                                                                                                                                                                                                                                                                                                                                          |

All four talk to ZAHLN's test server (`https://dev.zahln.de`) with the seeded test accounts. The APKs are the release builds of 1 Nov from `main` at af12471; the web sites are deployed by CI from every push to `main` and carry the same code.

## Test logins

All accounts are seeded on ZAHLN's test server: no real money, no personal data. The password is `test1234` for every one.

| App               | Accounts                                                                                                               | How                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Student app       | `student`, `staff`, `guest` (one per price group)                                                                      | Pick one on the start screen; the app enters the password itself                |
| Till (app or web) | `cashier-campus-1`, `cashier-campus-2`, `cashier-campus-3`, `cashier-nord-1`, `cashier-nord-2`, `cashier-bibliothek-1` | Pick one on the login screen; the app enters the password itself                |
| Finance dashboard | `finance`                                                                                                              | Type the username and the password; other accounts are refused by the dashboard |

## What is built

- **Student app** (`apps/student`, Expo, Android and iOS): sign in, scan the till's QR code, review the order, pay with a persisted idempotency key that survives lost answers and a kill, History with payment details.
- **Till app** (`apps/till`, Expo, Android tablet, iPad and the browser): cashier login, the mensa's menu with three prices, ring up an order and show its QR code, follow it until it is paid or expired, refunds in full or in part. The web build is live at <https://zahln-mensa-till.pages.dev>.
- **Finance dashboard** (`apps/dashboard`, Vite + React): daily totals per mensa and till, payments that need attention, payment search, payment detail with its history, CSV export. Live at <https://zahln-mensa-dashboard.pages.dev>.
- **Shared packages** (`packages/`): `domain` (money, versions, the pay and refund reducers, the Berlin day), `api` (typed client, retries, session store), `i18n` (German and English), `tokens` (Material 3 colours, spacing and type), `ui` (React Native components for both Expo apps), `config`.
- **Fault switches for testing failures** (dev builds only, [ADR-002](docs/decisions/ADR-002-api-client.md)): a faults screen in the student app (Home → "Faults (dev)") and `?faults=` on the till's local web build. They lose answers, drop connections, send 503s, stale reads and expired sessions through the real client and the real server.
- **Two server switches** from `GET /config`: `paymentsEnabled: false` shows a "Payments are paused" card on Home and the pay screen; a `minAppVersion` above ours leads to the update screen. The server enforces both again on the pay POST (503 `payments_disabled`, 426), so a failed `/config` read never blocks paying ([design §4](docs/design/design.md#4-shipping-releases-for-an-app-that-cannot-be-hotfixed)).
- **Performance marks** in the student app (`react-native-performance`) for cold start, scan to review and confirm to result, shown in Rozenite's Performance Monitor in dev builds ([design §8](docs/design/design.md#8-numbers)).
- **Silent re-login on both 401 codes**: `session_expired` and `unauthorized` each get at most one shared re-login and the same request again; `invalid_credentials` never does ([ADR-002](docs/decisions/ADR-002-api-client.md), update of 1 Nov).

`pnpm check` runs 1326 tests (domain 228, api 240, tokens 55, i18n 40, ui 27, student 271, till 251, dashboard 214), all in Vitest. How each day went is in [`docs/journal/`](docs/journal/).

## What was left out, and why

- **No crash reporting SDK.** Sentry was planned and dropped on 1 Nov to keep the last day for verification; [ADR-006](docs/decisions/ADR-006-crash-reporting-deferred.md) and [design §4](docs/design/design.md#4-shipping-releases-for-an-app-that-cannot-be-hotfixed) say how it would be wired and what would never be sent.
- **iOS verified on the simulator only.** A physical iPhone needs a paid Apple Developer account; the `eas.json` iOS profiles build for the simulator (DAY-2 journal).
- **No EAS Update (over-the-air updates).** `runtimeVersion: { policy: 'appVersion' }` is set so adding it later is safe, but `expo-updates` is not installed and no channel exists ([design §4](docs/design/design.md#4-shipping-releases-for-an-app-that-cannot-be-hotfixed)).
- **No push notifications or server events.** The API has none, so every status comes from polling ([design §7](docs/design/design.md#7-what-the-api-is-missing)).
- **No offline queue.** Only the one open intent (payment, order or refund) with its key is kept and resumed; nothing is queued to be sent when the network returns ([ADR-004](docs/decisions/ADR-004-on-device-storage.md)).
- **No component (jest-expo) or end-to-end tests.** The first item on the plan's cut list. The logic sits in pure functions and reducers tested in Vitest (1326 tests); the flows were run by hand on the emulator, the simulator and in the browser.
- **No refund rules beyond the API's.** Full and partial refunds are built; the till only checks that an amount is above 0 and at most what is still refundable, and the server decides the rest (30 days, confirmed payments only, the cashier's own till).
- **The till does not read `/config`.** Only the student app shows the pause and the forced update; the server still refuses the pay POST (design §4).
- **Light theme only.** A product decision of 29 Oct; the dark tokens are generated but not used ([ADR-005](docs/decisions/ADR-005-dashboard-without-a-component-library.md)).

### Known limitations

- **One order intent on the till.** A till shows one order at a time; a second order replaces the unfinished intent ([ADR-004](docs/decisions/ADR-004-on-device-storage.md)).
- **A deep link that arrives while signed out is lost.** After sign-in the student lands on Home, not on the order ([ADR-007](docs/decisions/ADR-007-deep-links.md)).
- **The iOS dev client treats some `zahln://` links as a bundle URL** (`zahln://history/<id>`); Android routes them. Not rechecked on an iOS release build, because there is none (DAY-2 journal, gap 18).
- **A History refetch re-reads every loaded page** (an infinite query; `maxPages` could cap it; DAY-2 journal).
- **The update screen has no store button,** because the app is in no store.

## Verified on

| Where                                             | What                                                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Android emulator `Small_Phone` (1 GB, Android 15) | Daily work, every fault path against the real server, the server switches, TalkBack, font scale 2.0        |
| Android emulator `Pixel_5` (Android 11, arm64)    | Cold start of the release (preview) APK                                                                    |
| iPhone 17 Pro and iPad Pro 11-inch simulators     | Every commit with native code or app config (student on the iPhone, till on the iPad)                      |
| Chrome                                            | The till's web build (also the till side of every payment test) and the dashboard, local and on Cloudflare |

The preview APKs in the Share table are for a real Android phone; the review call runs on one. Release APK: a usable first screen in about 0.7 s; scan to review about 0.3 s; confirm to "Paid" 3–4 s, mostly the server's pending time. Conditions and the rest are in [design §8](docs/design/design.md#8-numbers).

## Docs

- [`docs/design/design.md`](docs/design/design.md): the design document, with diagrams; the place to start.
- [`docs/decisions/`](docs/decisions/): architecture decision records (ADRs), one per decision, with the alternatives we rejected.
- [`docs/journal/`](docs/journal/): a journal per day (what was built, decisions, gaps closed) and [`COMMANDS.md`](docs/journal/COMMANDS.md), every command used with its meaning.

## AI usage

I built this with Claude Code (Anthropic) in the desktop app. Fable 5.1 was the session model: it turned my decisions into briefs, reviewed every diff, ran the device checks (emulator, simulator, browser) and committed only when I said so. Opus background subagents implemented each commit from a brief and wrote a walk-through with questions and answers for it, which I studied. Commits carry no AI trailer; this paragraph is the statement. I reviewed everything, and I am rebuilding each commit by hand in a separate practice repo for the interview.

## How to run

```sh
pnpm install
pnpm check
```

`pnpm install` also installs the Git hooks from `lefthook.yml` (through the root `prepare` script). On every commit they format and lint the staged files and re-stage the fixes; on every push they run `pnpm check` and cancel the push if it fails.

### Student app

```sh
pnpm --filter @mensa/student android        # build and start the dev client on Android (expo run:android)
pnpm --filter @mensa/student ios            # the same on the iOS simulator (expo run:ios)
pnpm --filter @mensa/student dev:rozenite   # Metro with the Rozenite DevTools panels
```

Fault switch (dev builds only): Home → "Faults (dev)" in any dev build, no env var needed; the switches apply to the next request. To start with faults already on (a cold start), from `apps/student`: `EXPO_PUBLIC_FAULTS="on=pay,loseAfter=once,duplicate=always" npx expo start --dev-client --clear`. See ADR-002 and ADR-003.

Preview APK: built with EAS (`eas build -p android --profile preview`). iOS: simulator builds only.

### Till app

The till runs on a tablet in landscape (Android tablet, iPad simulator) and in the browser.

**Live till (web): <https://zahln-mensa-till.pages.dev>.** The login screen lists the seeded cashier accounts (`cashier-campus-1` to `-3`, `cashier-nord-1` and `-2`, `cashier-bibliothek-1`, all with the test password `test1234`, which the app sends itself); pick one. Each push to `main` deploys it to Cloudflare Pages after the CI checks pass, next to the dashboard.

```sh
pnpm --filter @mensa/till android        # build and start the dev client on an Android tablet (expo run:android)
pnpm --filter @mensa/till ios            # the same on the iPad simulator (expo run:ios)
pnpm --filter @mensa/till web            # Metro for the browser: open http://localhost:8081
pnpm --filter @mensa/till build          # static web build into apps/till/dist (expo export --platform web)
pnpm --filter @mensa/till dev:rozenite   # Metro with the Rozenite DevTools panels (Android and iOS only)
```

Fault switch (dev builds only): on the local web build, add `?faults=` to the URL, for example `http://localhost:8081/?faults=on=order,loseAfter=once,duplicate=always`; a reload with another value changes it. On a device the till reads `EXPO_PUBLIC_FAULTS` like the student app. The deployed till ignores `?faults=`.

### Finance dashboard

A Vite + React web app for the finance team (`apps/dashboard`). It talks to ZAHLN's test server straight from the browser (the API allows cross-origin requests).

**Live dashboard: <https://zahln-mensa-dashboard.pages.dev>** (test login `finance` / `test1234`). Each push to `main` deploys it to Cloudflare Pages after the CI checks pass.

```sh
pnpm --filter @mensa/dashboard dev       # dev server: open http://localhost:5173
pnpm --filter @mensa/dashboard build     # static production build into apps/dashboard/dist
pnpm --filter @mensa/dashboard preview   # serve that build with the live site's headers: open http://localhost:4173
```

Sign in with the test account `finance` / `test1234`. Other accounts (cashiers, students) can log in to the API but are refused by the dashboard. The session is kept in memory only, so a page reload asks for the password again; the language choice is kept in `localStorage`. `VITE_API_URL` points a build at another API root (also add it to `connect-src` in `apps/dashboard/public/_headers`, or the browser blocks the calls).

## CI

Every push to any branch and every pull request runs `.github/workflows/ci.yml` on GitHub Actions: it installs the locked dependencies with `pnpm install --frozen-lockfile`, then runs `pnpm format:check`, `pnpm check` (typecheck, lint and test in every package through Turborepo) and `pnpm build`. These are the same commands you run locally before a commit, so a green local run means a green CI run. On a push to `main`, two more jobs then call the reusable `.github/workflows/deploy.yml`, one per site: each builds its app and deploys it with `wrangler pages deploy` (the dashboard to `zahln-mensa-dashboard`, the till's web build to `zahln-mensa-till`; the security headers are in each app's `public/_headers`).
