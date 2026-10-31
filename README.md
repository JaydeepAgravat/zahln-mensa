# ZAHLN Mensa take-home

A pnpm + Turborepo monorepo for the ZAHLN Mensa payment apps: a student app, a till app and a web dashboard.

## Share

| What                  | Link                                                                                                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Student app (Android) | [APK](https://expo.dev/artifacts/eas/__g6ZPTPHdvS8kJ5YQTLcMh-beLkS03eYTdoXbmYH7s.apk) from [EAS build b23d391c](https://expo.dev/accounts/jaydeepagravat/projects/zahln-mensa-student/builds/b23d391c-e652-4c55-b133-33386b50c4ad) (`student`, `staff` or `guest`)   |
| Till app (Android)    | [APK](https://expo.dev/artifacts/eas/dPxWvHvOjHdsyd_4JkmE1zOxACp8TZ-U9oLMVTyl158.apk) from [EAS build 6ec2bc91](https://expo.dev/accounts/jaydeepagravat/projects/zahln-mensa-till/builds/6ec2bc91-14c9-48ba-aaf7-e7014bae6c25) (a tablet in landscape; pick a till) |
| Till in the browser   | <https://zahln-mensa-till.pages.dev> (pick a till; no password to type)                                                                                                                                                                                              |
| Finance dashboard     | <https://zahln-mensa-dashboard.pages.dev> (`finance` / `test1234`)                                                                                                                                                                                                   |

All four talk to ZAHLN's test server (`https://dev.zahln.de`) with the seeded test accounts.

## What is built

- **Student app** (`apps/student`, Expo, Android and iOS): sign in, scan the till's QR code, review the order, pay with a persisted idempotency key that survives lost answers and a kill, History with payment details.
- **Till app** (`apps/till`, Expo, Android tablet, iPad and the browser): cashier login, the mensa's menu with three prices, ring up an order and show its QR code, follow it until it is paid or expired, refunds in full or in part. The web build is live at <https://zahln-mensa-till.pages.dev>.
- **Finance dashboard** (`apps/dashboard`, Vite + React): daily totals per mensa and till, payments that need attention, payment search, payment detail with its history, CSV export. Live at <https://zahln-mensa-dashboard.pages.dev>.
- **Shared packages** (`packages/`): `domain` (money, versions, the pay and refund reducers, the Berlin day), `api` (typed client, retries, session store), `i18n` (German and English), `tokens` (Material 3 colours, spacing and type), `ui` (React Native components for both Expo apps), `config`.

`pnpm check` runs 1253 tests (domain 228, api 188, tokens 55, i18n 40, ui 22, student 255, till 251, dashboard 214). How each day went is in [`docs/journal/`](docs/journal/).

## Docs

- [`docs/decisions/`](docs/decisions/): architecture decision records (ADRs), one per decision, with the alternatives we rejected.
- [`docs/journal/`](docs/journal/): a journal per day (what was built, decisions, gaps closed) and `COMMANDS.md`, every command used with its meaning.

## AI usage

Claude (Anthropic) wrote the code and the walk-throughs from my decisions and briefs: Fable 5.1 as the session model, Opus as a background implementer. I review every diff before it is committed, decide every commit, and study a question-and-answer walk-through for each one; I also rebuild each commit by hand in a separate practice repo. Commits carry no AI trailer; this paragraph is the statement.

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

Fault switch (dev builds only), from `apps/student`: `EXPO_PUBLIC_FAULTS="loseAfter=once,duplicate=always" npx expo start --dev-client --clear`. See ADR-002 and ADR-003.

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
