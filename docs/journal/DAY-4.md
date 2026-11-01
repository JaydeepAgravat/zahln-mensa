# Day 4: Sunday 1 November 2026, hardening, docs and the release

First commit `4274897` at 12:00, last commit `6bb9434` at 15:29; 15 commits (U1 4, U2 3, U3 1, U4 1, U4b 1, U5 2, U6 1, U7 2). End of day: every failure path the brief names can be switched on from a dev-only faults screen in the student app (and from `?faults=` on the till's local web build) and was run through a real payment against the real server; the kill switch and the forced update are visible on home and on the pay screen; the student app carries performance marks; the pay flow reads cleanly with TalkBack; an expired session no longer signs anyone out; the design document, two new ADRs and the README are written; both APKs are on GitHub Release v1.0.0 (`versionCode` 2). Tests: domain 228, api 240, tokens 55, i18n 40, ui 27, student 271, till 251, dashboard 214 (1326 in all, 1253 at the start of the day); `pnpm check` runs 28 Turbo tasks, `pnpm build` 2, green.

Sentry was planned for today and dropped in the morning: the day went to verification instead (ADR-006).

How the work was done, as on days 1 to 3: Claude wrote the code and the walk-throughs from my decisions and briefs (Fable 5.1 as the session model, Opus as a background implementer per commit). Fable ran every device check before the commit it belonged to. I reviewed every diff before it was committed, decided every commit, studied a question-and-answer walk-through for each one, and rebuild every commit by hand in a separate practice repo. Commits carry no AI trailer.

## What we built

| Task | Commit    | What it does                                                                                                                                                      | Tests (+)                       |
| ---- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| U1   | `4274897` | Dev-only faults screen in the student app: targets, latency, off/once/always per fault, applied to the next request; the spec parser moves to `@mensa/api/faults` | api 23, student 2 (6 moved out) |
| U1   | `e820bb6` | The till reads the fault spec from `?faults=` on the web (dev builds only), from `EXPO_PUBLIC_FAULTS` on a device                                                 |                                 |
| U1   | `d140933` | The `duplicate` fault never replays a 5xx: only answers below 500 are remembered (found by the next commit's tests)                                               | api 1                           |
| U1   | `def1a0a` | Tests for every fault mode and their order                                                                                                                        | api 9                           |
| U2   | `7ccbb9d` | Kill-switch and app-version faults: `paused` per target; `appVersion`, `paymentsEnabled`, `minAppVersion` for the whole app; "Pretend" section                    | api 12                          |
| U2   | `134ea75` | Home reads `/config` at start: a "payments paused" card, an update line, Scan to the update screen; home scrolls                                                  | student 4                       |
| U2   | `ad639f1` | The till web ignores the wake-lock release error on a reload (`suppressDeactivateWarnings`)                                                                       |                                 |
| U3   | `aa63fc2` | Performance marks for cold start, scan to review, confirm to result; a dev-only `history:rows` metric                                                             | student 10                      |
| U4   | `bcc8441` | TalkBack: focus on the place heading after the scan, the notice read as one sentence, a result read once (`viewHoverEnter`, `spokenText`)                         | ui 5                            |
| U4b  | `e091cf6` | Log in again on 401 `unauthorized` too, before signing out; `isSessionExpired` renamed `needsReLogin`                                                             | api 7                           |
| U5   | `8b3e738` | ADR-006 (crash reporting deferred), ADR-007 (deep links); "Sentry, day 4" comments and two ADR sentences corrected                                                |                                 |
| U5   | `a5bbe3c` | The design document, 482 lines, 8 Mermaid diagrams                                                                                                                |                                 |
| U6   | `1a6148f` | README: test logins, what was left out and why, known limitations, where it was verified, AI usage                                                                |                                 |
| U7   | `af12471` | Student and till 1.0.0 with Android `versionCode` 2                                                                                                               |                                 |
| U7   | `6bb9434` | The README's Share table points at Release v1.0.0                                                                                                                 |                                 |

Decisions are written up in [ADR-006](../decisions/ADR-006-crash-reporting-deferred.md) and [ADR-007](../decisions/ADR-007-deep-links.md); ADR-002 got the fault table (U1, U2) and the server's two expiry codes (U4b); ADR-001 an update paragraph for the till's dev-only fault import.

## Decisions and the alternative we rejected

| Decision                                                                | Rejected                                            | Why                                                                                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| No crash reporting SDK; ADR-006 records the design                      | Sentry in all three apps, as planned on 29 Oct      | Optional in the brief; a native SDK costs two dev-client rebuilds and new APKs; the day went to verifying criterion 1 on the device          |
| Faults changed at run time from a screen, through one mutable object    | Only `EXPO_PUBLIC_FAULTS` with a Metro restart      | A reviewer's "now lose the answer" takes one tap; the middleware reads the same object on every request                                      |
| The till gets `?faults=` and no screen                                  | A faults screen in the till                         | A kiosk must not have a "break the network" button a tap away from the counter; the URL is only within reach of the dev server's user        |
| `appVersion`, `paymentsEnabled`, `minAppVersion` are whole-app switches | Per-target like every other fault                   | An app has one version and the server one config; faking them for some requests only shows a world that cannot exist                         |
| `appVersion` changes the header and lets the real server answer 426     | Fake the 426 in the middleware                      | Nothing is faked on the answer side: the most honest demo of the forced update                                                               |
| Home reads `/config` with the pay screen's key and `staleTime`          | Only the pay screen reads it                        | The spec says "at app start and before paying"; one cache entry, so the pay screen within a minute costs no request; home never waits on it  |
| Scan stays enabled while payments are paused                            | Disable Scan                                        | The switch may be lifted in a minute and the pay screen checks again; an outdated app, which can never pay, goes to the update screen        |
| Marks carry the order id; `measure` gets timestamps                     | The library's name-based `measure`                  | A name resolves to its newest mark, which may belong to another order                                                                        |
| `viewHoverEnter` on Android to move the screen-reader focus             | `'focus'` (RN's `TYPE_VIEW_FOCUSED`)                | TalkBack spoke the focus event's text and then again when its own focus followed; hover-enter is what explore-by-touch sends: read once      |
| A grouped message's spoken label built by `spokenText`                  | Remove the full stops from the translations         | The visible text keeps its sentences; only what TalkBack hears is joined without ". " or ".."                                                |
| `needsReLogin` covers `session_expired` and `unauthorized`              | Sign out on `unauthorized`                          | The server says `session_expired` to the first request with a dead token and `unauthorized` to every later one (probe of 1 Nov)              |
| The design document draws each arrow from a reducer `case`              | Diagrams from memory; one big student state diagram | A reviewer can check every arrow against `payIntent.ts`; the first draft was 3,300 px wide, so it was split into before and after the POST   |
| Release = EAS `preview` APKs on a GitHub Release, `versionCode` 2       | A `production` app bundle; EAS links only           | A phone installs an APK, not an app bundle; one stable URL; Android installs a higher build over the earlier previews (1), never the reverse |

## Trade-offs

- **The fault module ships inert in the release bundles.** The middleware is never installed when `__DEV__` is false and its dev branches and strings are removed, but the module is imported at the top of a file the app loads, so Metro bundles it. A dev-only resolution in `metro.config.js`, as for Rozenite, would remove it; ADR-002 lists it as open.
- **The dev-client numbers are not app numbers.** Cold start in the dev client was 9.5–10 s (the bundle comes from Metro, unminified, and the restore includes a real login); the release APK reached a usable first screen in about 0.7 s on `Pixel_5`. Only the release numbers go into the design document.
- **The marks run in every build.** One timestamp in an array each, so the release runs the code that was measured; logging is behind `__DEV__`. Nobody reads them in a release until there is performance reporting.
- **`Message` remounts between progress and result** (`key` `live` / `still`). A result is never a former live region, so it is spoken once, by the focus, 500 ms after it appears; in that half second TalkBack can still say "Navigate up" first. Progress keeps one view, so its live region reads each change.
- **Home is a `ScrollView`.** With the paused card on a small phone, Sign out could fall off the screen; now it is reachable by scrolling, centred whenever everything fits.
- **The update screen shows the real build version.** With the pretended `appVersion` it reads "Your version: 1.0.0 · needed: 1.0.0 or newer", which looks odd on camera; a real old app shows its real old version.
- **A network failure during the re-login after `unauthorized` still signs out** (after `session_expired` it does not): the wrapper cannot tell "login failed for the network" from "login impossible". No regression, a known gap.

## Gaps closed

1. **U1, five 503s.** I expected "failed" after five 503s, because 503 means nothing happened. → The reducer goes to `checking` after `MAX_SUBMIT_ATTEMPTS`: "never say failed while a payment could still land", and checking keeps the intent and its key. In the run the screen said "Trying again (5/5)", then "Taking longer than usual"; after "Reset all" the resumed intent replayed its key and confirmed in under 10 s. → Accepted and explained (interview decision 3); a one-branch change if the founders want "failed".
2. **U2, a real 426.** I expected the update screen to end the payment. → The intent stays `blocked` on disk, so the deep link to the same order went straight back to the update screen while the pretended version was still 0.9.0. → Designed: the intent may hold a key that already made a payment; it resumes after the update and replays the same key. Check D needed a fresh order for that reason.
3. **U2 run, the till web's wake-lock error.** A reload threw `CodedError: The wake lock with tag … has not activated yet` seven times, with a dev error overlay. → The browser grants the Screen Wake Lock asynchronously and only to a visible tab; the layout's cleanup released a lock never granted. → `useKeepAwake(undefined, { suppressDeactivateWarnings: true })` in `apps/till/app/_layout.tsx` (`ad639f1`).
4. **U4 run, sign-outs after five minutes.** I thought the client re-logs in on every expired token. → A probe with a real token: `session_expired` at the first request after expiry (14:06:32), `unauthorized` for the same token afterwards (14:07:03, 14:07:33). Parallel requests (the order poll, `/config`, History) got different codes, and `unauthorized` signed the user out: seen on the emulator and twice on the till web. → `needsReLogin` covers both (`e091cf6`); after the fix the student paid with a 6-minute-old token and the till web listed refunds with a 7-minute-old one.
5. **U4, three TalkBack findings.** After the scanner replaced itself with the pay screen, TalkBack's focus sat on "Navigate up". The no-screen-lock notice began with ". " (the lock icon's unspeakable glyph inside a group). "Paid" was read twice, the second time with "..": RN's `'focus'` sends `TYPE_VIEW_FOCUSED`, which TalkBack speaks, and then its own focus follows and speaks the view again with the role. → Focus moved to the place heading once per order; the icon hidden and the notice labelled; `Message` keyed by mode, `spokenText` for the label, and `useFocusOnChange` sends `'viewHoverEnter'` on Android. The re-run read each line once.
6. **U2 run, Metro did not reload (again).** Edits did not reach the emulator. → Metro started with `CI=1` does not watch files (DAY-3 gap 5). → Restarted without `CI=1` for the device runs.
7. **U3, what `am start -W` measures.** I took `TotalTime` as the cold start. → It ends at the first frame of the activity, which is the splash, not the first usable screen (149–274 ms). → Screenshot hashes every ~100 ms after `am start` showed when the screen stopped changing: about 0.7 s.
8. **U7, `gh release create --target`.** A short SHA was refused. → `--target` wants a branch name or the full 40-character SHA. → Passed the full SHA of `af12471`.
9. **U1 run, "Reset all" looked broken once.** The switches stayed on after the tap. → The tap landed while the list was still scrolling, so it only stopped the scroll. → Tapped again after the scroll settled; no code change.
10. **U7, EAS uploads the working tree.** `eas build` packs the folder as it is, uncommitted files included, not the commit. → The release was built from a clean `main` at `af12471`, after the version commit, so the APKs match the tag.

## Devices and builds

| Target              | Details                                                                                        | Used for                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Android emulator    | `Small_Phone`, 1 GB, Android 15, student dev client on Metro (port 8082)                       | Every fault run (U1), the four switch checks (U2), the dev marks (U3), TalkBack (U4), expiry (U4b) |
| Android emulator    | `Pixel_5`, Android 11, arm64 (`emulator-5556`), the student preview APK, no Metro              | Release cold start: `am start -W` and screenshot hashes                                            |
| iOS simulators      | iPhone 17 Pro, iPad Pro 11-inch                                                                | Not run today: no commit changed native code or iOS config                                         |
| Browser             | Chrome: the till's web dev server (port 8081) with `?faults=`; the deployed till and dashboard | The till side of every payment; the till's faults; the expiry check on the till web                |
| EAS build (student) | `d227ec4a-a492-408b-b6ae-3179185a79f4`, `preview` profile, APK, `versionCode` 2                | Release v1.0.0                                                                                     |
| EAS build (till)    | `4ed09add-90cc-453c-9173-b9467c89f35f`, `preview` profile, APK, `versionCode` 2                | Release v1.0.0                                                                                     |
| GitHub Release      | `v1.0.0` at `af12471`: `zahln-mensa-student-1.0.0.apk`, `zahln-mensa-till-1.0.0.apk`           | The Share table's APK links                                                                        |

The cold-start numbers were taken with the earlier student preview APK (build `b23d391c`) on `Pixel_5`, before the release build; the app code in the start path is the same. `versionCode` 2 was checked in both release APKs with `aapt dump badging`. The unused GitHub environment `production` was deleted.

Still open from today: TalkBack on a real phone with real speech, VoiceOver on a real iPhone, and the till's tablet flow with a screen reader; the release cold start with a remembered user (one login more) and on a real low-end phone; the "second login" after a shared login has finished (ADR-002); the `expireSession` fault still answers `session_expired` to every request, not the server's first/later shape; the follow-ups carried from day 3 (the pay screen's "Done" with `dismissTo`, a `RESUME` event in the refund reducer, neutral names for `dashboard.totals.error.*`).

## What I would do differently

- **Start the expiry probe on day 1 with a real token.** Day 1 built the re-login on `session_expired` from the spec; a probe that kept a dead token for a few more requests would have shown the second code (`unauthorized`) then, instead of three surprise sign-outs on day 4.
- **Run TalkBack through the whole pay flow on day 2, with the diagnosis log.** Day 2's pass fixed what it heard screen by screen (DAY-2 gap 17); the focus on "Navigate up", the stray ". " and the double "Paid" only showed in one run from Home to Paid.
- **Take the release numbers before the dev-client ones.** The dev-client 10 s cold start looked alarming until the release APK showed 0.7 s; the release run first would have framed the dev numbers correctly.

## Before the call

- [ ] Install both release APKs from Release v1.0.0 on the phone (Android asks once to allow installs from that source); open each once.
- [ ] One real round phone ↔ till: ring up on the till, scan with the real camera, pay with the real fingerprint, see Paid on both.
- [ ] Sign in once on both sites (till as `cashier-campus-1`, dashboard as `finance`), so the first screen in the call is not a login.
- [ ] Read the interview notes (kept outside the repo) once more: the demo script, the fifteen live changes, the decisions.
- [ ] Charge the phone; keep a cable at hand.
- [ ] Have the faults screen ready: emulator `Small_Phone` with the student dev client and Metro running, signed in, "Reset all" pressed; the till web dev server on port 8081 for `?faults=`.
- [ ] Editor open at `packages/domain/src/payIntent.ts` and its test; a terminal in the repo with `pnpm check` green.
