# Day 1: Thursday 29 October 2026, foundation

Plan written 11:30 IST, revised 12:10 with my decisions. First commit `be3dfe5` at 13:48, last commit `1a3bdc9` at 19:39. End of day: no app code yet; `packages/config`, `packages/domain` (199 tests) and `packages/api` (151 tests) are done, and `pnpm check` runs 9 Turbo tasks, green locally and in CI.

How the work was done: Claude wrote the code and the walk-throughs from my decisions and briefs (Fable 5.1 as the session model, Opus as a background implementer). I reviewed every diff before it was committed, decided every commit, and went through a question-and-answer walk-through for each one. I also rebuild every commit by hand in a separate practice repo to learn it. Commits carry no AI trailer, by my decision; the README states the AI usage once.

## What we built

| Task | Commit    | What it does                                                                                                        | Tests |
| ---- | --------- | ------------------------------------------------------------------------------------------------------------------- | ----- |
| T1   | `be3dfe5` | pnpm 12 workspace with an exact-pin catalog, Turborepo 2 tasks, `.node-version` (24), `.editorconfig`, README stub  |       |
| T2   | `40409e7` | `@mensa/config`: strict `tsconfig.base.json`, type-aware flat ESLint 10 config, Prettier                            |       |
| T3   | `7917cdc` | GitHub Actions: frozen install, `format:check`, `check` on every push and PR, pnpm and Turbo caches                 |       |
| T3   | `47b6ac5` | Pin the runner to `ubuntu-24.04`                                                                                    |       |
| T3b  | `4d7f799` | lefthook: Prettier then ESLint on staged files at commit, `pnpm check` at push                                      |       |
| T4a  | `1ee30ef` | `Cents` branded type, checked arithmetic, cached `Intl` formatting, money input parsing                             | 47    |
| T4a  | `8b31c53` | `mergeNewest`: a lower `version` never replaces a higher one; equal wins                                            | 7     |
| T4a  | `4225056` | `ServerClock` from the `Date` header, countdown helpers                                                             | 21    |
| T4b  | `a2f18e1` | Pay-intent reducer: one key per intent, lost answer → `checking`, green only from a server read                     | 85    |
| T4b  | `06bebb4` | Refund-intent reducer: amount validation, same-key replay, adopt our pending refund                                 | 39    |
| T5a  | `dcc5483` | `@mensa/api` with ZAHLN's `openapi.json` and the generated, committed `schema.d.ts`                                 | 5     |
| T5a  | `90c5a0b` | `createApi` on openapi-fetch with candidate, version, accept and auth headers; `Date` → clock; fake fetch for tests | 9     |
| T5a  | `c321dff` | `ApiFailure` as plain data from problem+json and transport errors; `toProblem` for the reducers                     | 34    |
| T5b  | `9cb3e56` | `generate:check` in Turbo and `pnpm check`: CI fails when the schema and the spec drift                             |       |
| T5b  | `9d28d19` | `api.call`: per-attempt time limit, cancel, retries with full jitter for safe calls                                 | 41    |
| T5b  | `972658d` | One shared re-login on `session_expired`, then the same request again                                               | 13    |
| T5b  | `fa326a9` | Dev-only fault middleware with seven faults, on its own entry point `@mensa/api/faults`                             | 16    |
| T5b  | `dbd5c59` | Mappers to the domain read shapes; `login`, `createOrder`, `payOrder`, `requestRefund`                              | 19    |
| T5b  | `1a3bdc9` | Query options for every GET, no TanStack dependency, TanStack retry off                                             | 14    |

T1b (emulators) needed no commit; see "Emulators" below. Decisions are written up in [ADR-001](../decisions/ADR-001-monorepo-layout.md) and [ADR-002](../decisions/ADR-002-api-client.md).

## Decisions and the alternative we rejected

| Decision                                             | Rejected                                 | Why                                                                                             |
| ---------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| pnpm workspace, `catalog:` with exact pins           | npm/Yarn workspaces; caret ranges        | No phantom dependencies; one version per dependency for all apps; upgrades are deliberate diffs |
| Turborepo task graph and cache                       | Nx; plain `pnpm -r` scripts              | Graph and cache with little config; `FULL TURBO` makes the pre-push check nearly free           |
| JIT packages (export `src/*.ts`)                     | Built packages with `dist/`              | Only our own bundlers consume them; no build or watch step                                      |
| TypeScript 5.9.3                                     | TypeScript 7 (Go compiler)               | Expo 58, jest-expo, typed ESLint rules and Vite state support for 5.x                           |
| lefthook                                             | husky + lint-staged                      | One binary does staged-file globs, re-staging and per-folder jobs                               |
| Vitest on pure packages first                        | jest-expo + RNTL on day 2                | The pay logic lives in pure TS; two test runners double the config work                         |
| openapi-fetch + openapi-typescript                   | axios; orval; hand-rolled fetch          | Every call checked against the spec; HTTP errors as values, not throws                          |
| Commit `schema.d.ts`, check it with `generate:check` | Generate in CI only                      | No network or generator needed to type-check; spec changes are reviewable diffs                 |
| Failures as plain data (`ApiFailure`)                | `Error` subclasses                       | Reducers, React state, `toEqual` and JSON logs need data; exhaustive `switch` over `kind`       |
| Pay and refund POSTs: one attempt in the client      | Client retries every same-key POST       | The reducers count attempts; two layers would hide real requests from the state machine         |
| After a same-key replay, always poll                 | Trust the replayed body                  | Live probe: the replayed body is the ORIGINAL answer (still `pending` after confirmation)       |
| Fault injection as openapi-fetch middleware          | A mock server or a proxy                 | The code under test is the production client; works on a phone against the real server          |
| Query options as plain objects                       | Depend on `@tanstack/query-core`         | `useQuery` accepts the shape; no React or TanStack version in the package                       |
| No AI trailer on commits; one README statement       | `Co-Authored-By` trailer on every commit | My decision; the README says which tools were used and for what                                 |
| Sentry integrated (built on day 4)                   | Leave crash reporting out                | The only section-0 recommendation I overruled                                                   |

## Trade-offs

- **JIT packages** save a build step but are compiled by every consumer with that consumer's settings; they must stay valid for Metro, Vite and `tsc` at once.
- **The import boundary has no lint rule yet.** pnpm resolution, `exports` maps and domain's `types: []` stop the worst mistakes, but nothing stops app code from importing `@mensa/api/testing` or `@mensa/api/faults`.
- **Exact pins** make every upgrade deliberate, which also means security patches wait until someone bumps the catalog.
- **TS 5.9.3** is slower than TS 7 would be; accepted for toolchain safety this week.
- **No client retry for pay and refund** puts the retry loop in the app's effect hook, which is more code tomorrow, in exchange for honest attempt counts.
- **The shared re-login** can still log in twice when a request that was already in flight answers 401 after the shared login finished. Rare; accepted and tested.
- **`once` faults switch themselves off by mutating the settings object**, so the dev panel will need its own re-render trigger.
- **Hooks are only convenience.** `--no-verify` skips them; CI is the real gate.

## Gaps closed

1. **T2, missing hook tools.** I asked why `lefthook` and `lint-staged` were missing from the config commit. → They belong to the hooks commit (T3b), not to shared config; and lint-staged is not needed at all, because lefthook passes `{staged_files}` to the command itself. → `lefthook.yml`, commit `4d7f799`.
2. **T3b, parallel fixers.** The first draft ran Prettier and ESLint in parallel on the same staged files, and both write. → One could overwrite the other's fix. → `parallel: false` in `lefthook.yml`, so they run one after the other.
3. **T3b, blocked install script.** pnpm 12 refuses dependency install scripts by default (`ERR_PNPM_IGNORED_BUILDS` for lefthook's `postinstall`). → That script only runs `lefthook install`. → Denied on purpose with `allowBuilds: lefthook: false` in `pnpm-workspace.yaml`; the root `prepare` script runs `lefthook install`.
4. **CI, moving runner and a "cancelled" run.** GitHub annotated the first run: `ubuntu-latest` moves to Ubuntu 26 from 19 Oct 2026. → An alias can change preinstalled tools under us. → Pinned `ubuntu-24.04` in `47b6ac5`. The "cancelled" run after a quick second push is the concurrency group working, not a failure.
5. **T4a, `performance.now()`.** The brief claimed React Native lacks `performance.now()`. → It has it. It did not matter, because `createServerClock(now)` takes any time source, but the claim was wrong. → The comment in `clock.ts` says the app may pass `() => performance.now()`.
6. **T4b, review ignored newer order reads.** In `review` and `authenticating`, a newer order read saying `expired` or `paying` was ignored, so Pay stayed on offer. → Both states now leave to the matching state; the biometric prompt is abandoned on expiry. → `payIntent.ts`, 5 tests added, in `a2f18e1`.
7. **T4b probe, replays.** A same-key replay returns 201 `Idempotent-Replayed: true` both while the order is `paying` and after the payment is `confirmed` (the key lookup comes before the order checks), and the replayed body is the ORIGINAL answer (`pending`). → The app must always poll after a replay; the reducer never treats a replayed body as current. A new key on a paying order gives 409 `order_payment_in_progress`. → `payIntent.ts`, PLAN 4.1 "Implemented 29 Oct".
8. **T4b probe, server behaviour.** Order items must belong to the cashier's own mensa (`user.mensaId`), else 400 `invalid_request`. 478 probe requests saw no 502, 503 or 504 (median about 190 ms). → The hostile network the spec describes has to come from our own fault injection. → `faults.ts`.
9. **T5a, "why not axios".** → axios types nothing from the spec and throws on every 4xx/5xx. openapi-fetch checks every call against the generated types and returns HTTP errors as values, which is the `failed` versus `checking` split the money logic needs. → ADR-002.
10. **T5b, abort reasons.** React Native's fetch rejects with a generic `AbortError` whatever reason we abort with. → Timeout versus cancel cannot be read from the error name. → `call.ts` decides by its own `timedOut` flag and the caller's signal.
11. **Practice repo, missing final newlines.** Hand-made files lacked the trailing newline `.editorconfig` asks for, because the editor had no EditorConfig plugin. → `.editorconfig` only works when the editor reads it. → Installed the plugin; `printf '\n' >> file` fixed the existing files.

## Emulators

Existing AVDs cover the plan; nothing was created (T1b). The plan's "Decisions taken" mentions a new `lowend` AVD (2 GB, API 30); `Small_Phone` replaces it as the low-end phone.

| AVD          | RAM  | Screen            | Android     | Use                                       |
| ------------ | ---- | ----------------- | ----------- | ----------------------------------------- |
| Small_Phone  | 1 GB | 720×1280, 320 dpi | 15 (API 35) | low-end phone, daily work and perf checks |
| Pixel_5      | 2 GB | 1080×2340         | 11 (API 30) | older-OS behaviour check                  |
| Tab_11_16x10 | 4 GB | 2560×1600         | 15 (API 35) | till                                      |

Boot test: `emulator -avd Small_Phone -no-window -no-audio -no-boot-anim` reached `sys.boot_completed=1` in 14 s; `adb devices` listed `emulator-5554`. adb and Java 17 work.

| Command                                      | Meaning                                                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| `emulator -list-avds`                        | List the emulator images on this machine                                          |
| `emulator -avd NAME`                         | Start one (`-no-window` headless, `-no-audio`, `-no-boot-anim` for a faster boot) |
| `adb devices`                                | List connected devices and emulators                                              |
| `adb shell getprop sys.boot_completed`       | Prints 1 once Android has finished booting                                        |
| `adb shell getprop ro.build.version.release` | The Android version on the device                                                 |
| `adb emu kill`                               | Shut the emulator down cleanly                                                    |

AVD settings live in `~/.android/avd/NAME.avd/config.ini` (`hw.ramSize`, `hw.cpu.ncore`, `image.sysdir.1`).

## What I would do differently

- **Probe the live server before writing the pay reducer, not after.** The replay facts (key lookup before order checks, original body on replay) changed transitions that were already written and tested.
- **Add the ESLint import boundary with the first package**, not "when the apps arrive". It is a few lines and would have made ADR-001's dependency direction fully enforced from day 1.
- **Cut T4b smaller.** The pay reducer landed as one commit with 85 tests; splitting it (happy path, lost answers, refusals, review edge cases) would have made each review and quiz shorter.
- **Write the brief's platform claims as questions.** The `performance.now()` claim was wrong; checking it took a minute, believing it could have cost a design detour.

## Tomorrow

Friday is the student app, F0 to F10 in PLAN: `eas login` first thing (I type the credentials), then the Expo SDK 58 app with Router and the dev client on `Small_Phone`, German and English, the seeded-user login, scanning, the review screen, pay with the key written to MMKV before the POST, resume after a kill, history, the accessibility pass, a preview APK on my phone, and ADR-003 (pay flow as a reducer) and ADR-004 (on-device storage) with the day-2 journal.
