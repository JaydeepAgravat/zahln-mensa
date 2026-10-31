# Day 3: Saturday 31 October 2026, till and dashboard

First commit `df0fa58` at 11:47, last commit `2a7fc3c` at 16:51; 15 commits (S1 3, S2 2, S3 1, S4 2, S5 1, S6 1, S7 1, S8 1, S9 1, S10 1, S11 1). End of day: the till (a tablet app for Android, iPad and the browser) signs a cashier in, shows the mensa's menu with three prices, rings up an order with a persisted key, shows its QR code, polls it until it is paid or expired and refunds in full or in part; the finance dashboard shows the daily totals, the payments that need attention, a payment search, one payment with its history, and exports any search as CSV. The dashboard is live at <https://zahln-mensa-dashboard.pages.dev>, deployed by CI after the checks. Tests: domain 228, api 188, tokens 55, i18n 40, ui 22, student 255, till 251, dashboard 214 (1253 in all, 746 at the start of the day); `pnpm check` runs 28 Turbo tasks plus 1 build task, green.

The till got no EAS build: it ran from the dev client on the tablet emulator and the iPad simulator, and the review demo runs it in the browser.

How the work was done, as on days 1 and 2: Claude wrote the code and the walk-throughs from my decisions and briefs (Fable 5.1 as the session model, Opus as a background implementer per commit). I reviewed every diff before it was committed, decided every commit, studied a question-and-answer walk-through for each one, and rebuild every commit by hand in a separate practice repo. Commits carry no AI trailer.

## What we built

| Task | Commit    | What it does                                                                                                                              | Tests (+)                      |
| ---- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| S1   | `df0fa58` | `@mensa/ui`: theme provider, Button, StatusChip, StateMessage, language switch, a11y hooks moved out of the student app; `/storage` entry | ui 11 (moved)                  |
| S1   | `8ed4129` | `apps/till`: Expo SDK 58 for Android, iPad and web; landscape, full screen on iPad, kept awake, plain MMKV (localStorage on the web)      |                                |
| S1   | `373dbb6` | Rozenite DevTools panels in the till, emptied for the web bundle                                                                          |                                |
| S2   | `07c8907` | The session store moves into `@mensa/api` (`createSessionApi`); password in memory only, `passwordForRestore` per app                     | api 35 (29 moved)              |
| S2   | `0d663ef` | Cashier login (six seeded cashiers), the mensa's menu with three price columns, basket reducer with the spec's caps                       | till 42                        |
| S3   | `596d765` | `POST /orders` with a key written to MMKV first, QR of `qrPayload`, server-time countdown, resume after a kill, cancel on the till only   | till 75, ui 11 (moved)         |
| S4   | `91001ca` | Poll the order 2 s, then 5 s, with jitter and a version guard: open → paying → paid / expired, declined back to open                      | till 56                        |
| S4   | `761c39b` | The payment result (amount, group, payer) and "Next order"                                                                                | till 8                         |
| S5   | `7881c87` | Refunds: today's payments of this till, full or partial amount, key in MMKV, every 409/422 as a sentence, resume after a kill             | till 83                        |
| S6   | `815aa34` | `apps/dashboard`: Vite + React 19, tokens as CSS custom properties, own components, finance-only login, session in memory, DE/EN          | dashboard 41                   |
| S7   | `c103e9c` | Daily totals per mensa and till for a Berlin day from the server clock; pending apart; the Berlin-day maths moves to `@mensa/domain`      | 40 (domain, i18n, dashboard)   |
| S8   | `87b3f10` | Attention list with reason chips (polled every 15 s, one page of 200) and the payment search with filters in the URL and cursor pages     | 49 (domain, tokens, dashboard) |
| S9   | `4813231` | Payment detail: items, refunds, the full history timeline, polling while pending; event labels shared through `@mensa/i18n`               | 40 (i18n, api, dashboard)      |
| S10  | `da45551` | CSV export of the current search: walks every page, cancel, UTF-8 BOM, formula escaping, German and English Excel dialects                | dashboard 67                   |
| S11  | `2a7fc3c` | Deploy to Cloudflare Pages from CI after the checks (reusable `deploy.yml`), security headers with a strict CSP                           |                                |

Decisions are written up in [ADR-005](../decisions/ADR-005-dashboard-without-a-component-library.md) and [ADR-008](../decisions/ADR-008-hosting-the-dashboard-on-cloudflare-pages.md); ADR-001 got an update paragraph for the new packages (in S12), ADR-002 one for the shared session store (in S2).

## Decisions and the alternative we rejected

| Decision                                                           | Rejected                                          | Why                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `@mensa/ui`, a JIT package for both Expo apps                      | Copy the components into the till                 | Copies drift: a contrast or TalkBack fix in one app would stay broken in the other                                     |
| Session store in `@mensa/api`, password only in memory             | One store per app; storing the password           | Same rules in three apps, tested once; the app only says where the username lives and if a password can come back      |
| Till: plain MMKV, username in MMKV                                 | Encrypted MMKV with a SecureStore key             | SecureStore has no web version and the till runs in a browser; the till keeps no student data and no password          |
| `ios.requireFullScreen: true`                                      | Allow iPad multitasking                           | iPadOS ignores a landscape lock for a multitasking app; a till never needs Split View                                  |
| One reducer-driven order flow in an app-wide store                 | `useReducer` in the order screen                  | The menu starts it, the QR screen ends it and the layout resumes it after a kill                                       |
| The order is the till's truth; the payment read adds the details   | Wait for the payment read to say "confirmed"      | The till watches the order; the payment adds amount, group and payer, and the chip says "Confirmed" once its read does |
| Poll 2 s, then 5 s, ±20 % jitter; polls continue in the background | A fixed interval; pause when "backgrounded"       | Fast while news is likely, lighter later; Android once reported a false background and would have frozen the poll      |
| Refund reducer unchanged; the screen replays its events to resume  | A new RESUME event in the domain reducer          | No domain change on the day; the replay yields exactly `requesting` with the saved key, attempt 2, outcome unknown     |
| Berlin day by plain arithmetic in `@mensa/domain`                  | `Intl` time zones for the maths                   | Pure, tested to the second on both DST changes; `Intl` is used only to format headings                                 |
| react-router in declarative mode                                   | Framework mode; Expo Router's web target          | A static app behind a login; no server rendering, no Metro or react-native-web for a DOM app                           |
| Own components on CSS Modules and the generated tokens             | MUI; shadcn/ui with Tailwind; TanStack Table      | One design system for three apps, nothing themed twice, and a CSP without `'unsafe-inline'` (ADR-005)                  |
| Self-hosted Roboto                                                 | Google Fonts                                      | No visitor IP address to Google before consent (LG München I, 2022)                                                    |
| Finance session in memory only                                     | Remember the username or the session              | No password can come back after a reload; a stored name would only tell the next user of an office PC                  |
| Token generator also writes spacing and the type scale             | Hand-written CSS sizes in the dashboard           | One source for the apps and the dashboard; `generate:check` catches drift                                              |
| URL as state for the day and the search filters                    | Component state                                   | Shareable links, Back and reload keep what is shown; bad values are corrected with `replace`                           |
| Search sent on submit                                              | Search while typing                               | A prefix search per keystroke is expensive and races; one request per Search, one history entry                        |
| Attention list: one page of 200, no paging                         | "Load more" like the search                       | More than 200 open cases is a process problem; the page says so and points to the filters                              |
| CSV built in the browser, all or nothing, dialect by language      | Export endpoint; partial file with a warning      | The API has no export; a partial file's warning gets lost; `;` and `3,40` for German Excel, `,` and `3.40` for English |
| Build in our CI, upload to Pages                                   | Cloudflare's Git-integrated builder               | Our pinned Node and pnpm, and nothing goes live before the checks are green (ADR-008)                                  |
| Reusable `deploy.yml` called with `needs: check`                   | One file; an independent workflow; `workflow_run` | A separate file in one run graph; a parallel workflow could publish red, `workflow_run` is detached from the checks    |
| Strict CSP without inline code                                     | `'unsafe-inline'` or nonces                       | The build has no inline script or style, so the strict policy costs nothing                                            |
| No `_redirects`                                                    | `/* /index.html 200`                              | Pages serves `index.html` for unknown paths by itself and rejects that rule as an infinite loop                        |

## Trade-offs

- **One order slot and one refund slot on the till.** A till rings up one order and sends one refund at a time; a second refund is refused while the first is unconfirmed, with a button back to it.
- **An expired order that is paid in the last second** is followed to "Paid" on screen, but its intent was already forgotten at "Expired", so a restart does not reopen that result.
- **The refund resume adopts a same-amount refund as ours.** After an outage, a refund of the same amount made after our intent was written (with a minute of clock slack) is taken as ours; a second cashier refunding the same amount in that minute would be confused with it.
- **Real background on Android stops the till's polls** (JavaScript timers stop with the activity); the read comes 1 to 2 s after the app is back.
- **A past day with a pending payment** keeps its cached totals for the session (`staleTime: Infinity`), although that payment may still settle on that day; a reload shows the final numbers.
- **The `dashboard.totals.error.*` sentences** are used by four pages and the export status through `loadErrorSentence`; a rename to neutral keys is pending.
- **Back onto a `#refund-…` entry after a reload** has no navigation state, so "Back to the list" goes to the search instead of the attention list.
- **The attention list has no paging,** by design (see the decisions).
- **One JavaScript chunk** of 449 kB (140 kB gzip) for the whole dashboard; per-route `lazy()` would split it.
- **The Sentry ingest host must join `connect-src`** on day 4, or the browser blocks the reports.

## Gaps closed

1. **S1, a hook that linted a file I had not written.** I thought lefthook lints the working tree. → It hides unstaged changes while the pre-commit hook runs and lints the **staged** content. A `git add` that aborted on an already-removed rename path left only the old file contents staged, so the hook reported 62 ESLint errors in a package that lints clean. → Staged the real content; `git status` must show no `RM` before committing.
2. **S1, the iPad opened in portrait.** I expected `orientation: 'landscape'` to hold everywhere. → An iPad app that allows multitasking must support all four orientations; Expo writes `UISupportedInterfaceOrientations~ipad` with all four, and iPadOS reads that key first. → `ios.requireFullScreen: true`, then the landscape list applies on the iPad too.
3. **S1 and S3, the web is not a phone.** `react-native-mmkv` 4 on the web is not MMKV: a stand-in over `localStorage` with keys like `till\language`. `react-native-web` has no `BackHandler` (it throws "not supported on web") → the Back block in the order screen is Android-only (a library still logs that line on the web). A reload of `/order/<id>` pushed a second copy of the screen on top of the restored one → the resume compares `usePathname()` with the target before pushing.
4. **S2, the brief's quantity cap.** The brief said 99 per item. → The spec's `quantity` has `maximum: 20` and `items` `maxItems: 20`; 99 would build orders the server refuses. → The basket stops at 20 lines and 20 per item and greys out the row.
5. **S3, a dependency too new to install.** pnpm's release-age gate refused `react-native-qrcode-svg` 6.3.49, published less than a day before. → That gate is what protects against a hijacked release. → Pinned 6.3.48; bump once 6.3.49 is old enough. Also again: Metro started with `CI=1` does not watch files.
6. **S4, where the poll counter lives.** A ref read inside the query options is refused by the React Compiler lint. → The count since the last status change lives in a `WeakMap` keyed by TanStack's `Query` object, gone with the cache entry. Android's Home button stops JavaScript timers, so the polls pause in a real background and resume on return.
7. **S5, resuming a refund.** I expected the domain reducer to resume a saved refund. → It has no RESUME event; it only knows the events of a live flow. → The screen replays `OPEN`, `AMOUNT_CHANGED`, `REQUEST` (saved key) and `LOST`, which yields `requesting` with attempt 2 and outcome unknown; if the earlier POST took the rest, it follows that refund instead of sending.
8. **S7, why a past day could change.** Fable's brief named refunds as the reason. → The server books refunds on the day they **complete**, so a refund today for yesterday's payment lands on today; only a payment still pending on a past day can change that day. → Past days are cached for the session; the pending case is listed under trade-offs.
9. **S7, Chrome's date input.** It fires a change on every keystroke: typing 28.10.2026 jumped to 2 October, with a request and a history entry. → `DayInput` keeps a draft and commits it after a 700 ms pause, on Enter or on blur.
10. **S7, a move Git does not see.** The Berlin-day file was split between `@mensa/domain` (maths) and `@mensa/i18n` (formatting); Git sees 38 % similarity, below its 50 % default. → `git log --follow` stops at S7; `git log --follow -M30%` follows it back into the till.
11. **S8, the brief's DST date.** Fable's brief said 28 Oct 2026 was summer time. → Summer time ended on Sunday 25 Oct, so both bounds of 28 Oct carry `+01:00`. → Opus corrected it; a test pins it. The brief's curl with `+02:00` gave the same 241 rows only because nothing was sold in that extra hour.
12. **S9, a 320 px page that was 442 px wide.** A visually hidden text (`position: absolute`) in the refunds table was positioned against the page, not the table's scroll box. → `position: relative` on the scroll box in `Table.module.css`; every table now scrolls inside its section.
13. **S11, Cloudflare Pages and wrangler.** I expected a `_redirects` rule for the single-page fallback. → Pages rejects `/* /index.html 200` as an infinite loop and serves `index.html` for unknown paths by itself; no `_redirects` and no `404.html`. wrangler 4.156 detects a Claude Code session (`CLAUDECODE`) and routes `pages project create` for a missing project to Workers, so CI creates the project. The first deploy failed on a trailing newline in the `CLOUDFLARE_ACCOUNT_ID` secret → set again with `printf '%s' … | gh secret set`, then `gh run rerun --failed`.
14. **S11, where the deploy lives.** I asked why the deploy was a job in `ci.yml`. → A second, independent workflow would run in parallel with the checks and could publish a red commit; `workflow_run` detaches the run from the commit's checks. → A reusable `deploy.yml`, called from `ci.yml` with `needs: check`: its own file, one run graph.

## Devices and builds

| Target           | Details                                                                         | Used for                                                       |
| ---------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Android emulator | `Tab_11_16x10`, 4 GB, 2560×1600, Android 15 (API 35), till dev client           | Daily till work, Rozenite network and storage, kill and resume |
| iPad simulator   | iPad Pro 11-inch (M5), iOS 26.5, till dev client                                | Landscape lock, the till flows once in English                 |
| Browser          | Chrome (Claude's browser pane): the till's web target, the dashboard dev server | Till web demo; every dashboard page compared with `curl`       |
| Cloudflare Pages | Project `zahln-mensa-dashboard`, deployed by CI from `main`                     | <https://zahln-mensa-dashboard.pages.dev>                      |

No EAS build for the till; it is shown in the browser in the review. The till's web build is `pnpm --filter @mensa/till build:web`.

Still open from today: TalkBack and VoiceOver were not run by hand on the till screens (labels read from the accessibility tree and unit-tested); the CSV was parsed with Python but not opened in a real Excel; the signed-in walk on the live dashboard under the CSP was done by me, not by Fable; a declined payment and a refund failed by the provider are covered by tests only (the test server never produces them); the wake lock on the web is not re-requested after the tab was hidden.

## What I would do differently

- **Run `git status` before every commit when files moved.** A half-finished `git add` cost a confusing hook failure; `RM` in the status was the clue.
- **Check calendar facts before putting them in a brief.** The DST date and the refund booking rule were both wrong in the briefs; a test and a `curl` caught them, but a minute of checking first is cheaper.
- **Give the shared error texts a neutral name the first time they are reused,** instead of carrying `dashboard.totals.error.*` through four pages.
- **Add a `RESUME` event to the refund reducer** when the resume is designed, rather than replaying live events in the screen.

## Tomorrow

Sunday is hardening, docs and the release (PLAN U1 to U8): U1 a dev-only faults screen in the student app, with every fault run through a real payment on the phone; U2 the kill switch and forced update end to end; U2b Sentry in all three apps with a scrubbing `beforeSend` and ADR-006; U3 performance marks for cold start, scan to review and confirm to result; U4 a TalkBack run of the whole pay flow, recorded; U5 the design document with diagrams; U6 the README (scope, what was left out, AI usage, test logins, APK and dashboard links); U7 the final APK on a GitHub Release; U8 the interview prep and the day-4 journal. Small follow-ups on the way: rename the `dashboard.totals.error.*` keys, add a `RESUME` event to the refund reducer, make the pay screen's "Done" use `dismissTo`, and write ADR-007 on deep links.
