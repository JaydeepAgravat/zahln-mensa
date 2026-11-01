# ADR-005: Dashboard without a component library

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The finance team needs a desktop web dashboard: a login, the daily totals per mensa and till, a list of payments that need attention, a payment search with cursor pages, one payment with its items, refunds and history, and a CSV export of any search. Five screens, all read-only, built in one day (PLAN S6 to S11) by one person who must be able to explain every line in the review call.

The dashboard must look like the two Expo apps. Their colours, spacing and type come from `@mensa/tokens`: Material 3 roles generated from one seed (`#0B57D0`) by `packages/tokens/scripts/generate.mjs`, written as TypeScript objects (`m3.ts`) for React Native and as CSS custom properties (`m3.css`, `--md-sys-*`) for the web. Any styling approach has to consume those properties, not a second palette.

What a component library would have brought, and what it would have cost here:

- **MUI** gives finished, accessible widgets (date picker, data grid, dialogs). It brings its own theme object, which would have to be fed our tokens a second time, a runtime CSS-in-JS engine (Emotion) that writes `<style>` tags into the page at run time, and a large bundle.
- **shadcn/ui** copies Radix-based components into the repo and styles them with **Tailwind**: a generator, Radix, Tailwind and its config, and a second vocabulary (`bg-primary`, `p-4`) mapped onto our `--md-sys-*` properties.
- **TanStack Table** is a headless table engine: client-side sorting, filtering, column state, and virtualisation through TanStack Virtual. Our tables are sorted and filtered by the server, show at most 50 rows per page in the search and at most 200 in the attention list, and have no column controls.

The apps already use TanStack Query and `@mensa/api`'s query options (ADR-002); the session store lives in `@mensa/api` since 31 Oct (ADR-002, "Session").

## Decision

**Our own components, on CSS Modules and the generated tokens.** `apps/dashboard/src/components/` holds nine small components, each a `.tsx` with its own `.module.css` (about 440 lines of TSX in all): `Button`, `IconButton`, `Field`, `Icon`, `LanguageSwitch`, `Card`, `StatusChip`, `StateMessage` and `Table`. S6 planned six; `Card`, `IconButton` and `StatusChip` came with the totals and the attention list. Every colour, space and text style in the CSS is a `var(--md-sys-…)` from `@mensa/tokens/m3.css`, imported once in `main.tsx`; there is no hex value in the dashboard's CSS. S6 taught the generator to emit spacing and the type scale as custom properties too (`spacing.ts`, `type.ts` → the third `:root` block of `m3.css`), so the apps and the dashboard read one source. The dark tokens are generated under `[data-theme='dark']`; light only is a product decision (29 Oct), not a technical limit.

**Plain HTML where the browser already does the job.** `Table` renders a real `<table>` with a `<caption>`, `<th scope="col">`, an optional row header (the payment id, unique where a time is not), a `:target` highlight for refund links and a scroll box with `position: relative`. The date is a native `<input type="date">`; on the totals page a small `DayInput` keeps a draft and commits it after a 700 ms pause, Enter or blur, because Chrome reports every keystroke as a change. Busy and unavailable buttons are `aria-disabled`, not `disabled`, so the keyboard focus stays where it was.

**react-router 8 in declarative mode** (`BrowserRouter`, `Routes`, `Route`, `NavLink`, `Navigate`): a `RequireFinance` layout route guards the four pages, the URL carries the day and the search filters, and `returnPath` accepts only our own paths after the login. Data stays with **TanStack Query**, as in the apps, using `@mensa/api`'s query option factories and a `keepNewest(mergeNewest)` structural sharing, so an older version never replaces a newer one.

**Icons and fonts from our own origin.** The Material icons come from `@material-design-icons/svg` as SVG strings in the bundle; Roboto comes from `@fontsource-variable/roboto` and is served by us, not by Google (LG München I, 20 Jan 2022, 3 O 17493/20: embedding Google Fonts sends the visitor's IP address to Google without consent).

**A strict Content Security Policy is possible because nothing injects inline code.** CSS Modules end up in one external CSS file; the built `index.html` has no `<style>` and no inline `<script>`; React applies `style={…}` through the DOM's style object, which CSP does not govern; the icon SVGs carry no `style` attribute. So `apps/dashboard/public/_headers` sends `script-src 'self'; style-src 'self'` with no `'unsafe-inline'` and no nonce (hosting in [ADR-008](ADR-008-hosting-the-dashboard-on-cloudflare-pages.md)).

**Not shared with the Expo apps:** components. `@mensa/ui` holds React Native components; the dashboard imports only its React-Native-free entry `@mensa/ui/storage` (the saved language). What is shared is the layer below: tokens, i18n texts, domain rules (money, versions, the Berlin day) and the API client with its session store.

## Alternatives considered

| Option                                  | Why not                                                                                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MUI                                     | A second theme system to feed our tokens into; Emotion writes `<style>` tags at run time, so the CSP would need `'unsafe-inline'` or a nonce; a large runtime. |
| shadcn/ui with Tailwind                 | Generator, Radix and Tailwind for nine small components; Tailwind's class vocabulary would be a second name for every token.                                   |
| TanStack Table (and TanStack Virtual)   | Sorting, filtering and virtualisation we do not need: the server sorts and filters, and a page holds 50 to 200 rows.                                           |
| A date picker library                   | The native input brings keyboard entry, a calendar, the user's locale format, `max` and screen-reader support; a grid widget would be ours to make accessible. |
| `@mensa/ui` through react-native-web    | Pulls React Native's styling system into a DOM app for a handful of components; tables, forms and file downloads are DOM work.                                 |
| Expo Router's web target (as the till)  | Metro, react-native-web and RN styling for an app that needs none of them.                                                                                     |
| react-router framework mode, or Next.js | Server rendering, loaders and a build plugin for a static app behind a login that fetches from a cross-origin API in the browser.                              |
| styled-components or Emotion            | Styles generated in JavaScript at run time (cost per render, a provider, inline `<style>` against the CSP); CSS Modules are plain CSS scoped at build time.    |
| Google Fonts from Google's CDN          | Every visitor's IP address goes to Google before any consent (LG München I, 2022); self-hosting costs nothing.                                                 |

## Consequences

Good:

- One design system across three apps: a seed or spacing change is one regeneration, and `generate:check` fails when `m3.ts` or `m3.css` drift from the generator.
- Every component is a few dozen lines that can be read and explained in the review; nothing is themed twice.
- A CSP without `'unsafe-inline'`: an injected `<script>` or `style` attribute is refused by the browser.
- No runtime styling cost; the CSS is one 27 kB file (5.5 kB gzip).
- The dashboard can switch to dark mode with one attribute when product wants it.

Bad, accepted:

- **No date picker beyond the native input.** Its typing behaviour differs by browser (Chrome's change per keystroke needed the draft in `DayInput`); a date range is two inputs.
- **No virtualisation and no client-side sorting.** "Load more" keeps every loaded page in the DOM; after many pages the table grows long. The search is meant to be narrowed with filters; the attention list stops at 200 by design.
- **Every component is ours to maintain,** accessibility included: focus after "Load more", `aria-disabled`, the radio group of the language switch, the live regions. They follow the ARIA practices and were checked by keyboard and in the accessibility tree; no screen reader was run by hand.
- **One JavaScript chunk** of 449 kB (140 kB gzip) for all pages; per-route `lazy()` would split it, one line per page, if it grows.
- **Native `<select>` keyboard use** was not verified in the browser pane (the macOS popup does not take synthetic keys).

## How to verify

```sh
pnpm --filter @mensa/tokens generate:check   # m3.ts and m3.css equal the generator's output
pnpm --filter @mensa/dashboard test          # 214 tests; chip.test.ts reads m3.css and checks every tone's properties exist
pnpm --filter @mensa/dashboard build         # one JS chunk: 449.35 kB (140.44 kB gzip), CSS 27.46 kB (5.54 kB gzip)
grep -c "<style" apps/dashboard/dist/index.html   # 0: nothing inline
curl -sI https://zahln-mensa-dashboard.pages.dev/payments/x   # 200 with the CSP and the other headers
```

The CSP has no automated test. It was probed by hand in Chrome on `pnpm preview` and `wrangler pages dev` (S11) with a `securitypolicyviolation` listener: a fetch to `https://dev.zahln.de` is allowed and one to another host is blocked; a React style prop and the `innerHTML` icon SVGs cause no violation; `setAttribute('style', …)` and an injected inline `<script>` are blocked; a `blob:` URL for the CSV is created without a violation. A signed-in walk of every page on the live URL was done by Jaydeep after the first deploy.

## Related

- [ADR-008](ADR-008-hosting-the-dashboard-on-cloudflare-pages.md): where the dashboard runs, how it is deployed and which headers it gets.
- [ADR-002](ADR-002-api-client.md): the API client and the shared session store the dashboard uses (session in memory only).
