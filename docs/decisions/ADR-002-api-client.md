# ADR-002: API client (openapi-fetch, errors as data, retry rules, fault switch)

- **Status:** Accepted
- **Date:** 2026-10-29

## Context

All three apps talk to the same ZAHLN API, which is described by an OpenAPI file (`packages/api/openapi.json`). The spec describes a hostile network on purpose: 502, 503 and 504 answers, lost answers after the server already acted, tokens that expire after about 5 minutes, and reads that can be older than what the app already showed. For the pay POST, the difference between "the server said no" and "we got no answer" is the difference between `failed` and `checking`: a lost answer may mean the student's money already moved.

The client therefore has to: type every path, body and header from the spec; tell "the server answered with an error" apart from "no answer"; retry only what is safe to repeat, without hiding attempts from the pay and refund reducers; log in again when the token expires; and let us produce the failures on purpose, because the live server did not produce them during our probes.

## Decision

**Types from the spec, committed.** `openapi-typescript` turns `openapi.json` into `src/schema.d.ts` (`pnpm --filter @mensa/api generate`). The generated file is committed, so CI and the apps type-check without a network or the generator, and a spec change is a readable diff. `generate:check` (in `pnpm check`) regenerates in memory and fails when the committed file differs. Both files are in `.prettierignore` so they stay byte-for-byte as written.

**openapi-fetch** (`client.ts`, `createApi`). It wraps the platform `fetch` (React Native and browsers both have it), checks every call against the generated `paths` type, and returns HTTP errors as values (`{ error, response }`); it only throws when there is no answer. One middleware (`standardHeaders`) sets `X-Candidate-Id`, `X-App-Version`, `Accept` and `Authorization: Bearer` on every request and passes every `Date` header to the domain's `ServerClock`. The token is read through `getToken()` on each request, so a new token is used at once. The Idempotency-Key is not in the middleware: it belongs to one intent, so `endpoints.ts` takes it per call as a required `string`.

**Errors as plain data** (`errors.ts`). Every failure is an `ApiFailure`: `http` (with a parsed `problem`), `network`, `timeout` or `aborted`. `parseProblem` builds a problem even from an empty or HTML proxy body (502 → `connection_dropped`, 503 → `unavailable`, 504 → `timeout`, all retryable). `toProblem` turns any failure into the `{ code, status, retryable }` the domain reducers read, so "our fetch threw" and "the server said 504" reach `payProblemToEvent` the same way. Not an `Error` subclass: reducers and React state hold it, tests compare it with `toEqual`, it can be logged as JSON, and a `switch` over `kind` is exhaustive. The one exception is `ApiRequestError` in `queries.ts`: TanStack Query only sees a failure when `queryFn` rejects, so that Error is an envelope carrying the plain `ApiFailure`.

**Time limits and retries** (`call.ts`, `backoff.ts`). `api.call(run, options)` gives each attempt its own `AbortController` and timer: 8 s by default (`DEFAULT_TIMEOUT_MS`). Timeout versus cancel is decided by our own flags, not by the error name, because React Native's fetch rejects with a generic `AbortError` whatever reason we pass.

- **Retried (`safe: true`, 3 attempts, `SAFE_ATTEMPTS`):** every GET in `queries.ts`, `login`, and `createOrder` (same key, and the till's order screen does not count attempts).
- **Not retried (1 attempt):** `payOrder` (with a 20 s limit, `PAY_TIMEOUT_MS`) and `requestRefund` (8 s). Both are safe to repeat with the same key, but the pay and refund reducers count attempts themselves (`MAX_SUBMIT_ATTEMPTS = 5` for pay) and wait with the same `backoffMs`; a second retry layer would turn "attempt 5" into 15 requests the state machine never saw.
- **What is retryable:** `network` and `timeout` failures, and `http` failures whose problem says `retryable: true`. A problem that says `retryable: false` is believed (503 `payments_disabled` is not retried). `aborted` is never retried.
- **Wait:** full jitter, `backoffMs(attempt)` = random 0 to min(8 s, 500 ms × 2^(attempt − 1)): 0–500 ms, 0–1 s, 0–2 s, 0–4 s, then 0–8 s. With 3 attempts `call` only uses the first two steps; the 8 s cap is reached by the reducers' longer replay sequences. Polling a pending payment uses `pollDelayMs` (about 1 s, 2 s, 4 s, then 5 s, half fixed and half random).

**One shared re-login.** If the app passes `onSessionExpired`, a 401 `session_expired` makes `call` log in again once per call and send the same request again (same key, same body), without using up a retry. `shareInFlight` gives every call that expires while a login is running the same login promise: three polls expiring together cause one login and three replays. If the login fails, the caller gets the original 401, which the pay reducer maps to `blocked: signed_out` and keeps the intent for later. **Update (1 Nov):** `unauthorized` gets the same one re-login and replay (`needsReLogin` in `call.ts`). A probe against the live server showed that ONLY the first request with an expired token gets `session_expired`; every later request with that token gets `unauthorized` ("Log in first."). The apps send several requests together (the pay screen's order poll, Home's `/config`, History), so after about five minutes one request got `session_expired` and was replayed while its neighbour got `unauthorized` and signed the user out (seen on the emulator and twice on the till web). The rule now: a 401 `session_expired` or `unauthorized` → at most one re-login per call → replay; `invalid_credentials` never (a wrong password must not loop); a replay with the fresh token that is refused again is believed and returned.

**Session (31 Oct).** The session store moved from the student app into this package (`src/session/`), because the till uses it from S2 and the dashboard from S6. `createSessionApi(base, options)` builds the app's client and its `SessionStore` together: a second, token-less client does the logins, and every call that ends in 401 `unauthorized` or `invalid_credentials` signs out. Since 1 Nov a call only ends in `unauthorized` when the re-login could not help: nobody signed in or no password kept (the dashboard after a reload), the login was refused (the store already signed out, so the wrapper does not sign out twice), or the replay with the fresh token was refused too. The access token lives in memory only. The username lives in a `CredentialStore` the app provides (SecureStore in the student app, the till's MMKV, memory in the dashboard), so the package imports no native module. `signIn(username, password)` takes the password, and the store keeps it in a closure variable (not in the state the screens read, never in the `CredentialStore`) for the silent re-login on `session_expired`. After a restart only `passwordForRestore(username)` can give it back: the student app and the till return the seeded test password, the dashboard passes nothing, so a reload there shows the login form again. Each app keeps its own seeded users and `TEST_PASSWORD`; the package knows neither.

**Fault switch** (`faults.ts`, `faultSpec.ts`), a dev-only openapi-fetch middleware on its own entry point, `@mensa/api/faults` (`faultsEntry.ts`), not exported from `@mensa/api`. The middleware reads one mutable `FaultSettings` object on every request; each fault is `off`, `once` or `always`, and only requests to our `baseUrl` (narrowed by `match`) are touched. `faultSpec.ts` is the same choice as one line of text (`on=pay,loseAfter=once,duplicate=always`): `parseFaultSpec`, `formatFaultSpec`, and `matchesTarget` for the six targets `pay`, `paymentRead`, `order`, `orderRead`, `refund`, `all`. **Update (1 Nov):** the student app installs the middleware in every dev build and edits the object on a dev-only faults screen (`app/faults.tsx`, through a small external store, `src/devtools/faultStore.ts`, read with `useSyncExternalStore`); `EXPO_PUBLIC_FAULTS` stays as the cold-start way. The till reads the same text from `?faults=` on the web and from `EXPO_PUBLIC_FAULTS` on a device, and has no screen.

| Fault                         | What it does                                                                                | Plan failure it demonstrates                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `latencyMs`                   | waits before sending                                                                        | slow network: the 10 s / 45 s checking phases and the time limits                  |
| `failBefore`                  | 503 `unavailable` without sending                                                           | "nothing happened, try later": same-key replay with backoff                        |
| `loseAfter`                   | sends for real, then hands back 504 `timeout`                                               | the lost answer after money moved: `checking`, never `failed`                      |
| `drop`                        | never answers until aborted                                                                 | a dead connection ends as our `timeout`, not an endless spinner                    |
| `staleRead`                   | 2xx body with `version − 1`                                                                 | an old read must not replace a newer one (`mergeNewest`)                           |
| `expireSession`               | 401 `session_expired` without sending                                                       | the shared re-login and replay                                                     |
| `duplicate`                   | stored first answer for a repeated key, `Idempotent-Replayed: true`                         | the replay body is the ORIGINAL answer, so the app polls                           |
| `paused`                      | 503 `payments_disabled` (`retryable: false`) without sending                                | the kill switch hit after the config check: "Payments are paused", nothing charged |
| `appVersion` (whole app)      | sends this `X-App-Version` on every request, so the real server answers 426 on the pay POST | the forced update coming from the server: the update screen, intent kept           |
| `paymentsEnabled` (whole app) | replaces `paymentsEnabled` in every 2xx `GET /config` answer                                | the kill switch read from /config: a paused card instead of the Pay button         |
| `minAppVersion` (whole app)   | replaces `minAppVersion` in every 2xx `GET /config` answer                                  | the forced update read from /config: the update screen before any payment          |

The three whole-app switches ignore `match` (still only our `baseUrl`): they fake the app's identity or the server's config, which hold for every request, not for one; `appVersion` never uses up a `once`. It is middleware so the code under test is the production code: the same client, the same `call`, the same reducers; only the answers change. We need it because 478 probe requests against the live server saw no 502, 503 or 504 at all.

**Query options without TanStack** (`queries.ts`). One factory per GET (`configQuery`, `mensasQuery`, `orderQuery`, `orderReadQuery`, `paymentQuery`, `paymentsQuery`, `dailyTotalsQuery`) returns a plain object `{ queryKey, queryFn, retry: false }` with keys from `queryKeys`. `useQuery` accepts it by shape, so the package has no `@tanstack/*` dependency. `retry: false` because `call` already retries; two layers would multiply requests.

## Alternatives considered

| Option                            | Why not                                                                                                                 |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| axios                             | Types nothing from the spec, and throws on every 4xx/5xx, which blurs "the server said no" with "no answer".            |
| orval (or another code generator) | Generates hooks and clients: much more generated code to read, review and explain, for 10 operations.                   |
| Hand-rolled `fetch` wrapper       | Paths, query parameters, bodies and headers would be typed by hand, or not at all; the types would drift from the spec. |
| `Error` subclasses for failures   | Not plain data: `toEqual`, JSON logs and React state handle them badly; `instanceof` breaks across bundles.             |
| TanStack Query's own `retry`      | Works only for queries, not for the POSTs; a second retry layer with a different delay curve on top of `call`.          |

## Consequences

Good:

- A renamed field or a new required header in the spec is a compile error at the call site after `generate`.
- No answer is never mistaken for a refusal: `toProblem` maps it to `connection_dropped` / `timeout` / `aborted`, which the pay reducer turns into `checking`.
- Retries live in one place per call type; the reducers' attempt counts are the real number of POSTs.
- Every failure path in the plan can be produced on a real device against the real server.
- The same query keys and fetch rules in all three apps.

Bad, accepted:

- The committed `schema.d.ts` must be regenerated by hand after a spec update; `generate:check` only proves file and spec match.
- **Second login:** a request already in flight when the shared login finishes, and answering 401 afterwards, starts a second login (`shareInFlight` only shares a login that is still running). Rare; a token comparison could skip it later. Covered by the test "starts a fresh login for an expiry after the shared one has finished". **Update (1 Nov):** still open, and slightly more likely now that `unauthorized` also re-logs in (a neighbour sent with the old token whose 401 comes back after the login finished). It costs one extra login, never a sign-out. Not known: whether a new login makes the server refuse the previous token; the probe kept one token only.
- **`once` faults mutate the settings object:** a fault that fires sets its own field back to `'off'` inside the object, and tells nobody. **Closed 1 Nov:** the student's faults screen (`useFaults.ts`) uses the spec text as its `useSyncExternalStore` snapshot and asks React to compare it again every 500 ms while the screen is open, so a fired `once` shows as `off` within half a second. The middleware still does not notify; a listener inside it would make `@mensa/api` know about the screen.
- **The fault module ships in release bundles as dead code** (noted 1 Nov): both apps import `@mensa/api/faults` at the top of `src/devtools/faults.ts`, and only the `__DEV__` branch that installs it is removed by the minifier. The module is small and installs nothing, so it is accepted; resolving `@mensa/api/faults` to an empty module in `metro.config.js` for release builds (as is done for Rozenite) would remove it, and is left for the release step if time allows.
- The query option objects are checked against TanStack's types only where an app calls `useQuery`; the shape was proved once against `@tanstack/react-query` 5.105.0 in a scratch folder.

## How to verify

```sh
pnpm --filter @mensa/api test             # 240 tests, no network (scripted fake fetch)
pnpm --filter @mensa/api generate:check   # passes; append a line to src/schema.d.ts and it fails
pnpm check                                # includes generate:check, as CI and pre-push do
```

Test files to read: `call.test.ts` (3 attempts, `retryable: false` believed, 8 s and 20 s limits, cancel), `session.test.ts` (one shared login, original 401 on failure, the same re-login on `unauthorized` and never on `invalid_credentials`), `endpoints.test.ts` (pay and refund not retried), `faults.test.ts` (each fault), `queries.test.ts` (`retry: false` on every factory), `session/store.test.ts` (token and password in memory, restore with and without `passwordForRestore`), `session/createSessionApi.test.ts` (one re-login and replay on `session_expired` and on `unauthorized`, sign-out only when the replay with the fresh token or the login itself is refused, a request while signed out ends in its 401 without a login, and one `session_expired` plus one `unauthorized` together cause ONE login).
