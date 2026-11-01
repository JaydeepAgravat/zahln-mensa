# ADR-003: The pay flow as a pure reducer

- **Status:** Accepted
- **Date:** 2026-10-30

## Context

The student pays an order at the till by scanning its QR code and confirming on the phone. The spec describes the failures on purpose: 502, 503 and 504 answers, an answer lost after the server already took the money, a token that expires mid-flow, someone else paying the same order, an order that expires while the student looks at it, and reads older than what the app already showed.

Two rules decide whether a student is charged twice or told the wrong thing:

1. **Lost is not failed.** A timeout or a dropped connection after the POST left the phone means "we do not know", never "it did not happen". Showing "failed" invites a second payment.
2. **Green only from a server read.** "Paid" appears only when the server says `confirmed` about our payment. Nothing the app guesses, and no replayed body, is ever shown as paid.

On top of that, one pay intent has exactly one idempotency key, the key is on disk before the first POST, and a killed app must continue the same intent on the next start (PLAN 4.1).

## Decision

**A pure reducer in `@mensa/domain`** (`packages/domain/src/payIntent.ts`): `payIntentReducer(state, event)` returns the next state and does nothing else. It never fetches, waits, stores or creates keys.

- **States:** `loadingOrder`, `review`, `authenticating`, `submitting`, `checking`, `orderBusy` (someone else's payment holds the order), and the final `blocked` (signed out or update required, intent kept), `confirmed`, `declined`, `expired`, `failed`.
- **Events:** `ORDER_READ`, `PAY_TAPPED`, `AUTH_CANCELLED`, `SUBMIT` (carries the new key), `SUBMITTED` (a 201), `PAYMENT_READ`, `RETRY_LATER` (503 `unavailable`), `LOST`, `REJECTED`, `BLOCKED`. An event that does not fit the current state returns the same state object, so double taps and late answers change nothing.
- **`payProblemToEvent`** turns every error answer into exactly one event: `unavailable` → `RETRY_LATER`; `connection_dropped`, `timeout` (and an unknown 5xx or retryable code) → `LOST`; `session_expired`/`unauthorized` → `BLOCKED signed_out`; `app_version_unsupported` → `BLOCKED update_required`; the known refusals → `REJECTED`.
- **One key:** the key enters only through `SUBMIT`, which only `authenticating` accepts; from then on the reducer copies the same `intent` (`key`, `orderId`, `amountCents`) forward. A key burnt by `amount_mismatch` or `order_payment_in_progress` is kept as `retiredKey`, and a `SUBMIT` that reuses it is ignored.
- **`nextAction(state)`** says what the app must do now: `fetchOrder`, `waitForUser`, `authenticate`, `postPayment`, `replayAndPollOrder`, `pollPayment`, `leave`, `done`.
- **`intentToPersist(state)`** says what must be on disk: the intent in `submitting` and `checking` (with the payment id once known), the kept intent in `blocked`, otherwise nothing. **`resumePayIntent(saved, now)`** starts a killed intent again in `checking` with the saved key, attempt 1.
- **`MAX_SUBMIT_ATTEMPTS = 5`:** while every answer is 503 `unavailable` (nothing happened), the screen says "Trying again (n/5)". After the fifth, the reducer moves to `checking` and keeps replaying the same key with backoff.
- **Same-key replay:** in `checking` without a payment id, the next step is the same POST with the same key. The server answers a key it knows with the original 201 (`Idempotent-Replayed: true`); the reducer then follows that payment id with `GET /payments/{id}`. A refusal in `checking` ends it only if it proves our key never created a payment (`order_expired`, `order_payment_in_progress`, `order_already_paid`, `amount_mismatch`: the server checks the key before the order); any other refusal keeps checking.
- **`checkingPhase(state, now)`**: `checking` (0–10 s), `taking_longer` (10–45 s), `still_checking` (from 45 s, with "Continue in History" and "Keep waiting"), measured from `checkingSince` in server time. Polling continues in every phase.

**The app's effects hook does the doing** (`apps/student/src/pay/usePayIntent.ts`). It owns `useReducer` and turns every answer into an event; it never decides an outcome.

- Reads go through TanStack Query: the order (`orderQuery`, polled every 2 s in `orderBusy` and with growing pauses while replaying, `orderPollMs`) and our payment (`paymentQuery` in `useQueries`, polled with `pollDelayMs` while `pollPayment`).
- Writes and prompts run in one effect per action, keyed on `actionKey(action)` (`effects.ts`): kind + key + attempt for a POST, payment id for polling. Keying on the action object would restart the effect on every order read in `checking` and abort the POST in flight: a lost answer caused by ourselves. `useEffectEvent` gives the effect the newest state without making it a dependency. The cleanup aborts the backoff wait, the POST and the Android prompt, and every step checks `signal.aborted` before it dispatches.
- `sendPayment` writes the intent to MMKV synchronously, then sends the POST (ADR-004). A separate effect keeps the disk in step with `intentToPersist` (`storeUpdate`): it adds the payment id and clears the intent on a final answer for this order only.
- The confirm step is `expo-local-authentication` (biometric, then device PIN). A phone with no screen lock gets an explicit in-app "Confirm payment" button; both send the same `SUBMIT` with a fresh `randomUUID()`.

**The screen is a pure function** (`screenState.ts`): `toScreenState(reducerState, orderQuery, config)` combines three inputs (the reducer, the order query's error or missing price, and the `/config` gate) into one `PayScreen` kind, and `app/pay.tsx` is a `switch` over it. `checkingView` adds the phase at the current second.

## Alternatives considered

| Option                                      | Why not                                                                                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XState (or another state-machine library)   | Same idea with a dependency, its own vocabulary and a runtime in the domain package; a typed `switch` with `assertNever` gives exhaustive states with nothing to learn. |
| TanStack mutations, `onError` in components | Each component would branch on errors itself; "lost vs refused" and the one-key rule would be spread over callbacks and hard to test without rendering.                 |
| Redux with sagas (or thunks)                | A store, middleware and generator effects for one screen's flow; the same pure reducer is already testable without them.                                                |
| Let the screen own the state (`useState`s)  | Separate booleans allow impossible mixes ("sending and expired"); logic inside the component can only be tested by rendering it, and the rules would not be shared.     |

## Consequences

Good:

- Every transition and every server code is a unit test in Node, without React Native or mocks: 199 domain tests in all, 85 of them for the pay reducer (`payIntent.test.ts`), plus `effects.test.ts`, `screenState.test.ts` and `resume.test.ts` in the app.
- The effects are replaceable: a different fetch layer or confirm step changes only the hook, and the till's order and refund flows (PLAN 4.2) are planned on the same pattern.
- A late or duplicate answer cannot move a flow that has moved on: the reducer ignores events that do not fit, and the effect aborts what it started.

Bad, accepted:

- **Two layers to read.** To follow one payment you read the reducer and the hook; the hook's comments map each action to its effect.
- **The reducer cannot see timers.** The phases are computed from server time on each screen tick (`checkingPhase` with `useServerNow`), not entered as states; the reducer only stores `checkingSince`.
- **One intent slot.** Paying a different order while another intent is unfinished overwrites the stored intent; the older payment's outcome is then visible only in History.
- **The order poll is not used to claim a payment.** The spec says an order's `paymentId` is, for a payer, only their own; but a payment read carries no key, so the reducer still takes our payment id only from our own 201 or a same-key replay, and uses the order poll only to see that it expired with no payment on it. (Corrected 1 Nov: an earlier version of this line said the id may be someone else's, which the spec rules out. Trusting it would end `checking` a little sooner; left as is, the replay gives the same answer within seconds.)
- **Deep links use a custom scheme.** `zahln://` is not exclusive: on the iOS simulator another installed app claims it. Production should use universal links and Android App Links (planned ADR-007).

## How to verify

```sh
pnpm --filter @mensa/domain test     # 199 tests, 85 of them in payIntent.test.ts
pnpm --filter @mensa/student test    # effects, screenState, resume (293 tests in all)
```

On a dev build, the fault switch (ADR-002) breaks the pay POST on purpose. The value is inlined when Metro bundles, so restart Metro with `--clear` to change it:

```sh
cd apps/student
EXPO_PUBLIC_FAULTS="loseAfter=once,duplicate=always" WITH_ROZENITE=true npx expo start --dev-client --clear   # lost answer, replayed
EXPO_PUBLIC_FAULTS="drop=once"                       WITH_ROZENITE=true npx expo start --dev-client --clear   # 20 s timeout, then replay
EXPO_PUBLIC_FAULTS="failBefore=always"               WITH_ROZENITE=true npx expo start --dev-client --clear   # 503 x5 with backoff, then checking
EXPO_PUBLIC_FAULTS="drop=always,on=paymentRead"      WITH_ROZENITE=true npx expo start --dev-client --clear   # polls never answer: the 45 s phase
```

With `loseAfter=once,duplicate=always` on the Android emulator, Rozenite's network recording (`npx rozenite@2.5.0 agent network listRequests`) showed exactly one real `POST …/payments` (the replay was answered by the middleware), and the server showed one payment for the order. Refusals such as `order_already_paid`, `amount_mismatch` or `idempotency_mismatch` are not produced by the switch; they are covered by the domain tests.
