# ADR-006: Crash reporting deferred (designed, not built)

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

Crash and error reporting is optional in the brief. It still matters for a payment app that cannot be hotfixed: a staged rollout (design document, section 4) is only useful if someone can see that the new build crashes more than the old one, and a JavaScript error on a student's phone is otherwise invisible to us.

On 29 Oct I decided to integrate Sentry on day 4 (PLAN, "Decisions taken"): `@sentry/react-native` in both Expo apps, `@sentry/react` in the dashboard, one project per app. On 1 Nov I dropped it. The last day was needed for verification: the faults screen and every fault run on the emulator (U1), the kill switch and the forced update end to end (U2), the performance numbers (U3), the TalkBack run (U4) and the session-expiry fix found during that run (U4b). Each of those checks the first evaluation criterion (never charge twice, never show an untrue result) directly; crash reporting would have added a native dependency, a rebuild of both dev clients and new APKs, with no reviewer able to see its value in a take-home.

## Decision

**No crash reporting SDK in any app.** The design is written down here so that building it is a known, small task, and so that the data rules are agreed before any data leaves a phone.

How it would be built:

- **SDKs.** `@sentry/react-native` in `apps/student` and `apps/till` (with its Expo config plugin, which needs a new dev client and new EAS builds), `@sentry/react` in `apps/dashboard`. One Sentry project per app, so each has its own release health.
- **EU data region.** The organisation is created in Sentry's EU (Frankfurt) region, so events are stored in the EU. The region's ingest host is added to `connect-src` in `apps/dashboard/public/_headers` and `apps/till/public/_headers` (both files already carry a comment saying so), or the browser blocks the reports.
- **`beforeSend` removes, before anything is sent:**
  - every request and response header (the `Authorization` bearer token, `X-Candidate-Id`, `Idempotency-Key`);
  - request and response bodies, and the query strings of URLs (search terms on the dashboard);
  - payer names and ids, usernames, amounts, order, payment and refund ids;
  - the user object; Sentry's IP address collection stays off (`sendDefaultPii: false`).
- **Breadcrumbs:** only the pay reducer's state names (`review → authenticating → submitting → checking → confirmed`) and the till's order and refund state names. Never an event body, never a server answer. Sentry's automatic fetch breadcrumbs are filtered to method, path template and status (`POST /orders/{orderId}/payments 504`).
- **Release data:** tags for app version, runtime version and platform; source maps uploaded by Sentry's Expo plugin during EAS Build, so a stack trace from a minified release bundle points at our TypeScript.
- **Not reported:** expected outcomes. A 503, a lost answer, a declined payment or a 409 is the system working, not an error; only crashes, unhandled rejections and states the reducers call impossible (`assertNever`) would be reported.

## Alternatives considered

| Option                            | Why not (now)                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sentry in all three apps on day 4 | The plan until 1 Nov. Costs a native dependency, two dev client rebuilds and new APKs on the day reserved for verifying the payment paths.              |
| Firebase Crashlytics              | The Firebase SDK and its config files in both apps, and no Crashlytics for the web, so the dashboard would need a second tool anyway.                   |
| Bugsnag                           | Comparable to Sentry; no reason to prefer it, and the same cost on the day.                                                                             |
| Our own error endpoint            | The ZAHLN API has none, and a hand-made one would need symbolication of release stack traces, which is most of the work a product like Sentry does.     |
| Logging to the console only       | That is what exists now (`console.warn` on storage and poll failures). It helps on a dev client with Metro attached, and tells us nothing in the field. |

## Consequences

Good:

- No third party receives any data from the apps. The privacy story in the design document (section 5) is simple: data goes only to ZAHLN's API.
- No native SDK to keep in step with Expo SDK 58, and the release bundles are smaller.

Bad, accepted:

- **No field crash data.** A crash on the reviewers' phone or on a student's phone is visible only if someone reports it by hand. A staged rollout (design document, section 4) would have nothing to decide on.
- **Errors in the field are silent.** A JavaScript error caught by an error boundary, or a `console.warn` about a failed poll, never leaves the device.
- The data rules above are written, not tested: no `beforeSend` exists to unit-test yet.

## What to do first when it is built

1. Create the three Sentry projects in the EU region; add the DSNs as EAS environment variables and a Vite variable, never committed.
2. Write `beforeSend` and the breadcrumb filter as pure functions in a shared place (for example `packages/api` or a small new package), with unit tests that feed a captured event containing a token, an idempotency key, a payer and an amount, and assert that none of them survives.
3. Add the ingest host to both `connect-src` lists and check with the browser's `securitypolicyviolation` listener, as was done for the dashboard's CSP (ADR-005).
4. Rebuild the dev clients, make a test crash on the emulator and read the event in Sentry: the stack trace must point at TypeScript, and the event must carry no header, body or id.
5. Only then turn it on in the preview and production profiles, and use crash-free sessions per release as the gate for each step of a staged rollout.

## Related

- [Design document](../design/design.md), section 4 (releases) and section 5 (data on the device).
- [ADR-008](ADR-008-hosting-the-dashboard-on-cloudflare-pages.md): the CSP `connect-src` that the ingest host would join.
