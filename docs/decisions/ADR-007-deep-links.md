# ADR-007: Deep links (the `zahln://` scheme now, verified links later)

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

The till shows the server's `qrPayload` as a QR code. The server sends a custom-scheme link, `zahln://pay?order=<orderId>` (for example `zahln://pay?order=ord_a9b64eefc8baa1c5`, seen in every probe since 29 Oct). A student scans it with the app's own scanner, with the phone's camera app, or cannot scan at all (a broken camera, dim light) and types the code. The pay screen must open for that order in every case, and also after the app was killed in the middle of a payment.

A link is input from outside the app: anyone can print a QR code or send a link. Whatever arrives must not be able to do more than open the review of an order.

Custom schemes are not owned by anyone. On the iOS simulator another installed app ("Zahln", `de.zahln.app`) registered `zahln://` too and opened instead of ours (DAY-2, gap 9). Verified links (iOS universal links, Android App Links) fix that, but they are `https://` URLs on a domain we would have to control, and the QR content is decided by the server, not by us.

## Decision

**Accept the server's `zahln://` link as it is, in three entry points that all end in one route.**

- **The scheme.** `scheme: 'zahln'` in `apps/student/app.config.ts`. Prebuild turns it into an Android intent filter and an iOS `CFBundleURLTypes` entry. Expo Router maps `zahln://pay?order=X` to the file route `app/pay.tsx` with the query parameter `order`. The till has its own scheme, `zahln-till`, so a student's QR code can never open the till.
- **One parser for every source.** `parseOrderCode` (`apps/student/src/scan/orderCode.ts`, pure, tested in Node) accepts the full link (`zahln://pay?order=…`, any letter case, extra parameters ignored) or the bare id (`ord_…`), with spaces around it ignored. The id must start with `ord_` and contain only letters, digits, `_` and `-` (at most 60 after the prefix), so it can never carry `?`, `&`, `/` or spaces into a route. Anything else is "not a Mensa code". The scanner, the typed-code field on the scan screen and the pay route itself (`app/pay.tsx` checks its `order` parameter with the same function) all use it, and `buildPayHref` builds the one route, `/pay?order=<id>`.
- **The typed-code fallback.** The scan screen always offers a text field. It accepts what the till shows under the QR code (the id) or a pasted link. With the camera permission refused, the field is the way in.
- **Resume after a kill is not a deep link.** At start and after every sign-in, `useResumeUnfinishedPayment` in `app/_layout.tsx` reads the saved pay intent and, if it belongs to the signed-in user, pushes `/pay?order=<saved order id>`. `initialStateFor` (`src/pay/resume.ts`) then starts that screen in `checking` with the saved key, never in review, however the screen was opened (the redirect, a deep link or a second scan of the same QR code). So a link to an order whose payment may already be out can never offer Pay a second time.
- **The till's web URLs.** The till's web build uses `web.output: 'single'` (one `index.html`, Expo Router picks the screen in the browser). Cloudflare Pages answers a path with no file, such as a reload of `/order/<id>`, with that `index.html` (no `_redirects` needed; ADR-008). The till's resume compares `usePathname()` with the target before it pushes, so a reload of `/order/<id>` shows the order once, not twice (DAY-3, gap 3).

**Security.** A link carries only an order id. It never carries an amount, a price group or a payer: the server answers `GET /orders/{id}` with the amount for the signed-in payer's price group, and the pay POST is refused with 409 `amount_mismatch` if the amount sent differs. The review shows the mensa, the till, the items and the price before anything happens, and paying needs the phone's own confirm (fingerprint, face or PIN) or the explicit in-app button. A forged link can therefore at most open the review of a real order; it cannot change what is charged or pay by itself. The pay route only exists while signed in (`Stack.Protected`).

**Later, for production: verified links.** Universal links and App Links need an `https://` link on a ZAHLN domain, an `apple-app-site-association` and an `assetlinks.json` file served from that domain, the iOS associated-domains entitlement (a paid Apple Developer account) and Android `autoVerify` intent filters. The server would then send `qrPayload` as `https://…/pay?order=<id>`; a phone without the app would open a web page instead of nothing. `parseOrderCode` would accept the https form next to the old one, so QR codes printed before the switch keep working.

## Alternatives considered

| Option                                          | Why not (now)                                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Universal links and App Links now               | Need a domain we do not control, a paid Apple account and a server change to `qrPayload`. The take-home server sends `zahln://`.                       |
| Rewrite the QR content on the till              | The till would show a different link than the server gave; a student scanning with the camera app would then depend on our format, not ZAHLN's.        |
| Parse with `new URL()`                          | React Native's URL support is incomplete (`searchParams.get` throws "not implemented" on some versions); one regular expression covers the one shape.  |
| Trust the `order` parameter without checking    | A link is outside input; an unchecked value would go into a request path and a route.                                                                  |
| Store a deep link that arrives while signed out | The right fix (see below), but not a one-line change: the pending link must survive the route guard switch and be replayed exactly once after sign-in. |

## Consequences

Good:

- One route and one parser for the scanner, the typed code, the camera app's link and the resume; the rules are tested in Node (`orderCode.test.ts`, `resume.test.ts`).
- A link cannot raise a price or skip the confirm step; the worst it can do is open a review.
- The till's web links survive a reload on Cloudflare Pages without a redirect rule.

Bad, accepted:

- **`zahln://` is not exclusive.** Another installed app can claim it; on iOS the system picks one without asking. Seen on the iOS simulator (DAY-2, gap 9). Verified links are the fix (above).
- **A deep link while signed out is lost.** The route guard shows the user picker; after sign-in the student lands on Home, not on the order (DAY-2, "still open"). Resume covers only a saved intent, not a link that was never opened. The fix would keep the pending href and push it once after `signedIn`.
- **The iOS dev client treats some links as a bundle URL.** `zahln://history/<id>` made the iOS dev client try to load it as a JavaScript bundle ("Unable to resolve module ./index"); Android routes it (DAY-2, gap 18). Not rechecked on an iOS release build, because there is none (simulator builds only). iOS deep-link tests used the bundle-id scheme.
- **Opening an order by link is not measured.** The `scan-to-review` mark starts at a scan or a typed code; a link has no start moment in the app.

## How to verify

```sh
pnpm --filter @mensa/student test    # orderCode.test.ts and resume.test.ts among them
adb shell am start -a android.intent.action.VIEW -d 'zahln://pay?order=ord_<id>'   # opens the review on the emulator (used in every 1 Nov fault run)
curl -sI https://zahln-mensa-till.pages.dev/order/x   # 200: Pages serves index.html for an unknown path
```

## Related

- [ADR-003](ADR-003-pay-flow-as-a-reducer.md): the pay flow the link opens, and the resume in `checking`.
- [ADR-008](ADR-008-hosting-the-dashboard-on-cloudflare-pages.md): the Pages fallback for the till's web routes.
- [Design document](../design/design.md), sections 3 and 7.
