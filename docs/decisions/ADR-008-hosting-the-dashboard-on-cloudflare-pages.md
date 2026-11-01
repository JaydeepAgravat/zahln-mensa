# ADR-008: Hosting the dashboard on Cloudflare Pages from CI

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

`vite build` turns the dashboard into static files: one `index.html`, one JS and one CSS file, fonts and a favicon. Everything dynamic comes from ZAHLN's API, which the browser calls directly (the API allows any origin). The reviewers need a public URL they can open without building anything. The host must:

- answer every route (`/payments/pay_…` after a reload) with `index.html`, because the app uses `BrowserRouter`;
- send our own response headers, above all the Content Security Policy from [ADR-005](ADR-005-dashboard-without-a-component-library.md);
- publish only commits whose checks are green, from a private repository, with the same Node and pnpm versions as CI;
- keep the deploy credential away from everything that does not need it.

## Decision

**Cloudflare Pages, built and uploaded by our own GitHub Actions run.** The project `zahln-mensa-dashboard` serves <https://zahln-mensa-dashboard.pages.dev>.

- **One run graph.** `.github/workflows/ci.yml`'s `check` job runs `pnpm format:check`, `pnpm check` and `pnpm build`. Its `deploy` job has `needs: check` and `if:` a push to `main`, and calls `.github/workflows/deploy.yml`, a **reusable workflow** (`on: workflow_call`) that never starts by itself. A red check skips the deploy.
- **The deploy job** installs with the frozen lockfile, builds the dashboard, creates the Pages project if `pages project list --json` (checked with `jq -e`) does not contain it, and runs `wrangler pages deploy apps/dashboard/dist --branch main --commit-hash "$GITHUB_SHA" --commit-message "<subject>"`, so each deployment in Cloudflare is labelled with its commit. wrangler is pinned (`npx --yes wrangler@4.156.0`, metrics off).
- **Credentials.** `CLOUDFLARE_API_TOKEN` (one permission: Account → Cloudflare Pages → Edit) and `CLOUDFLARE_ACCOUNT_ID` are repository secrets, passed to the reusable workflow and set as `env` only on the two wrangler steps, not on install or build.
- **Order.** `deploy` has its own concurrency group with `cancel-in-progress: false` (a deploy is never cut off halfway; the newest waiting one wins); the `check` job owns the cancelling group. The job runs in the `production` environment, which links the live URL on the run page.
- **Headers.** `apps/dashboard/public/_headers` (copied into `dist/` by Vite) sets `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy` and the CSP. `vite preview` reads the same file, so the local build is served with the live policy.
- **No `_redirects`, no `404.html`.** Pages answers a path that is not a file with the root `index.html` by itself as long as the build has no top-level `404.html`; a `/* /index.html 200` rule is rejected by Pages as an infinite loop.

## Alternatives considered

| Option                                      | Why not                                                                                                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare's own Git-integrated builder     | Needs a Cloudflare GitHub app with access to the private repo, builds with Cloudflare's toolchain instead of our pinned Node and pnpm, and deploys without waiting for our checks. |
| Vercel                                      | Would work as well (headers and rewrites in `vercel.json`); no advantage for a static site, and its free Hobby plan is for non-commercial use.                                     |
| Netlify                                     | Would work as well (the same `_headers` format); no advantage over Pages, whose free plan has no bandwidth limit and edges in Frankfurt and Berlin.                                |
| GitHub Pages                                | No custom response headers (a CSP only as a `<meta>` tag, no `frame-ancestors`), no SPA fallback except a copied `404.html`, and Pages for a private repo needs a paid plan.       |
| The deploy as a second job in `ci.yml` only | Works; Jaydeep asked why the deploy lives in `ci.yml`, and a separate file reads better while `needs: check` keeps one graph.                                                      |
| A second, independent workflow on `push`    | Runs in parallel with the checks and could publish a red commit.                                                                                                                   |
| `workflow_run` after CI                     | Detached from the commit's checks, and its `github.sha` is the default branch's head, not necessarily the commit that was checked.                                                 |
| `cloudflare/wrangler-action`                | A third-party action holding our token to run one `npx` command.                                                                                                                   |

## Consequences

Good:

- What is live is always a commit whose format, typecheck, lint, tests and build passed.
- Cloudflare's deployment list shows `main · <hash> · <subject>` per deploy; a rollback is "Rollback to this deployment" on a known commit, then a `git revert` through CI.
- The live headers and the SPA fallback can be reproduced locally (`pnpm preview`, `wrangler pages dev`).

Bad, accepted:

- **The project is created by CI, not by hand.** wrangler 4.156 detects an AI coding-agent session (`CLAUDECODE` and similar variables) and sends `pages project create` for a missing project to Cloudflare Workers instead; in GitHub Actions that never applies.
- **Secrets are fragile to set.** The first deploy failed because the `CLOUDFLARE_ACCOUNT_ID` secret ended in a newline; it was set again with `printf '%s' … | gh secret set CLOUDFLARE_ACCOUNT_ID` and the run repeated with `gh run rerun --failed`.
- **wrangler runs through `npx`,** so it is not locked with an integrity hash in `pnpm-lock.yaml`; the exact version is pinned in the workflow.
- **`connect-src` must follow the API.** A build with another `VITE_API_URL`, or crash reporting if it is ever added (ADR-006), needs its host added to the CSP.
- **No preview deployments** for branches, and the `production` environment has no protection rules yet ("deployment branches: main only" would be a cheap second lock).

## How to verify

```sh
gh run list --limit 3                                          # check, then deploy, on each push to main
curl -sI https://zahln-mensa-dashboard.pages.dev/payments/x   # 200 (the SPA fallback) and every header from _headers
pnpm --filter @mensa/dashboard build && pnpm --filter @mensa/dashboard preview   # the same headers on http://localhost:4173
WRANGLER_SEND_METRICS=false npx --yes wrangler@4.156.0 pages dev apps/dashboard/dist --port 8788   # Cloudflare's own parser and fallback
```

The run of `2a7fc3c` deployed after a rerun (the newline above); the second push should print "Pages project zahln-mensa-dashboard exists." in the guard step.

## Update (31 Oct, evening): the till's web build too

The till's web target is deployed the same way, to the Pages project `zahln-mensa-till` (<https://zahln-mensa-till.pages.dev>). `deploy.yml` now takes three `workflow_call` inputs (`project`, `package`, `dist`) instead of naming the dashboard, and `ci.yml` calls it from two jobs, `deploy-dashboard` and `deploy-till`, both `needs: check` with the same `if:`. Each runs `pnpm --filter <package> build` (the till's `build` script is now `expo export --platform web`, so the root `pnpm build` in the check job builds both sites) and uploads its own `dist`. The concurrency group is `deploy-<project>` and the GitHub environment is named after the project, so the two deploys run side by side and never wait for each other; the old `production` environment is no longer used. The till's headers live in `apps/till/public/_headers`, which `expo export` copies into `dist/`. Its CSP keeps `script-src 'self'` (the export has no inline script) but needs `style-src 'self' 'unsafe-inline'`: Expo's `index.html` has an inline reset `<style>`, and react-native-web and expo-font add `<style>` elements at runtime; hashes would break unnoticed on the next upgrade.

**Deploy only what changed (31 Oct, evening).** Each deploy job runs only when `.github/scripts/affected-sites.sh` says the site changed in the push: Turborepo's `--filter='<site>...[<before>]'` decides from the package graph, a short list of root files (workflows, lockfile, catalog, Turbo and root config, Node version) forces both, and an unknown `before` (new branch, force push) deploys both. A docs-only or student-only push therefore deploys nothing.
