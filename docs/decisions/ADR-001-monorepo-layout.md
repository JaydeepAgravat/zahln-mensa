# ADR-001: Monorepo layout (pnpm workspace, Turborepo, JIT packages)

- **Status:** Accepted
- **Date:** 2026-10-29

## Context

The take-home asks for three apps (a student phone app, a till tablet app, a finance web dashboard) that share one API and the same money and payment rules. If each app had its own copy of the API types, the cents arithmetic or the pay state machine, the copies would drift and a bug fixed in one app would stay in the others. The apps must also stay on the same React, TypeScript and tooling versions, or "works in the till, breaks in the student app" becomes a daily problem.

The repo is built by one person in four days and reviewed by people who will read it, so every tool has to earn its place and be explainable. CI and local checks have to be the same commands, and fast when nothing changed.

## Decision

**One pnpm workspace** (`pnpm-workspace.yaml`: `apps/*`, `packages/*`), pnpm 12.6.0 pinned in `packageManager`, Node 24 in `.node-version` (read by `actions/setup-node` and version managers) and `engines.node >= 24`.

- **One version source:** every third-party version is written once in the `catalog:` of `pnpm-workspace.yaml`; packages write `"typescript": "catalog:"`. All packages and, later, all three apps get the same version.
- **Exact pins, no `^`:** the catalog says `5.9.3`, not `^5.9.3`. The lockfile already makes installs repeatable, but exact pins keep the intent in the file people read, and an upgrade is always a deliberate one-line diff, never a side effect of regenerating the lockfile.
- **Install scripts:** pnpm 12 blocks dependency install scripts by default. `allowBuilds` denies lefthook's `postinstall` on purpose (it only runs `lefthook install`, which the root `prepare` script already does).

**Turborepo 2** runs the tasks (`turbo.json`): `typecheck`, `lint`, `test` and `build` depend on `^build` (build my workspace dependencies first), and `generate:check` has explicit `inputs` (`openapi.json`, `src/schema.d.ts`). `pnpm check` = `turbo run typecheck lint test generate:check`, today 9 tasks across 3 packages. Turbo hashes each task's inputs and replays cached results: an unchanged repo prints `FULL TURBO` in milliseconds.

**JIT ("just in time") packages:** a package's `exports` point straight at TypeScript source (`@mensa/domain` → `./src/index.ts`; `@mensa/api` → `./src/index.ts`, `./testing`, `./faults`). There is no build step and no `dist/`; Metro, Vite and Vitest compile the source of the package together with the app. `tsc` only type-checks (`noEmit`).

**Dependency direction: apps → api → domain**, all of them → config (dev only). `@mensa/domain` is pure TypeScript with no runtime dependencies; `@mensa/api` depends on `@mensa/domain` and `openapi-fetch`; nothing may import an app. How this is enforced **today**:

1. pnpm's strict `node_modules`: a package can only import what its `package.json` declares. `packages/domain/node_modules/@mensa` contains only `config`, so `import '@mensa/api'` in domain fails to resolve.
2. The `exports` maps: `@mensa/domain/src/money` is not an exported path, so deep imports fail to compile.
3. `packages/domain/tsconfig.json` has `"types": []` and inherits `"lib": ["ES2023"]` without DOM, so domain code cannot even name `fetch` or `setTimeout`. `@mensa/api` adds `DOM` to its own `lib` because it calls `fetch`.
4. Turborepo refuses a dependency cycle between workspace packages.

**Not yet done (follow-up):** an ESLint `no-restricted-imports` rule. Nothing today stops app code from importing `@mensa/api/testing` (the fake fetch) outside tests, or `@mensa/api/faults` outside a dev-only branch. The rule goes into each app's `eslint.config.js` when the apps arrive.

**Update (31 Oct).** The packages are now `domain`, `api`, `i18n`, `tokens`, `ui` and `config`, and all three apps exist. The runtime direction: **apps → api, domain, i18n, tokens, ui; api → domain; i18n → domain; ui → tokens, i18n, domain;** `domain` and `tokens` depend on nothing; every package and app → `config` (dev only). Three test-only dev dependencies point sideways and form no cycle: api → i18n (`eventTypes.test.ts` checks that the spec's event kinds equal i18n's list), i18n → tokens (a text for every status label key), tokens → domain (the status unions match the domain's). Nothing imports an app. Per app: the **student** app uses api (and `@mensa/api/faults` inside a dev-only branch), domain, i18n, tokens and ui; the **till** uses api, domain, i18n, tokens and ui; the **dashboard** uses api, domain, i18n, tokens and only `@mensa/ui/storage`, the entry without React Native (the saved language), never `@mensa/ui`'s components (ADR-005). `pnpm check` runs 28 Turbo tasks. The ESLint `no-restricted-imports` rule above is still not written; the `exports` maps and pnpm's strict `node_modules` remain the enforcement, and `@mensa/api/testing` is imported only by test files today.

**Update (1 Nov).** Since U1 the **till** also imports `@mensa/api/faults`, like the student app, inside a dev-only branch (`apps/till/src/devtools/faults.ts`, which reads `?faults=` on the web and `EXPO_PUBLIC_FAULTS` on a device). The dashboard still has no fault switch. The package graph is drawn in the [design document](../design/design.md), section 2.

**Shared config package** `@mensa/config`: `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `moduleResolution: Bundler`), one flat ESLint 10 config (type-aware, `no-floating-promises`, `switch-exhaustiveness-check`) and the Prettier config. Each package extends it and lists it as a devDependency, so the relation is visible to pnpm and Turbo.

**Git hooks with lefthook** (`lefthook.yml`): pre-commit runs Prettier, then ESLint (`parallel: false`, both may rewrite a file) on `{staged_files}` and re-stages the fixes (`stage_fixed`); pre-push runs `pnpm check`.

**CI** (`.github/workflows/ci.yml`): every push and PR, on `ubuntu-24.04` (pinned, not `ubuntu-latest`), runs `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm check`, with the pnpm store and `.turbo` cached and a per-branch concurrency group that cancels outdated runs.

**TypeScript 5.9.3, not 7.** TS 7 (2026) is the compiler rewritten in Go: much faster, but Expo SDK 58, jest-expo, typescript-eslint's type-aware rules and Vite state support for 5.x. One toolchain surprise could cost an evening of a four-day budget.

## Alternatives considered

| Option                           | Why not                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| npm or Yarn workspaces           | Hoisting lets a package import something it never declared (phantom dependency); no `catalog:` in npm. |
| Nx instead of Turborepo          | More features (generators, module boundary rules) and more config than four packages need.             |
| Plain `pnpm -r run` scripts      | No task graph and no cache: CI and the pre-push hook would rerun everything on every push.             |
| Built packages (`tsc` → `dist/`) | A build step and watch mode per package for code only our own bundlers consume; `.d.ts` can go stale.  |
| husky + lint-staged              | Two tools for what lefthook does alone (`{staged_files}`, `stage_fixed`, per-folder `root`).           |

## Consequences

Good:

- One fix in `packages/domain` reaches all three apps; there is one copy of the money and pay rules.
- One version per dependency for the whole repo; upgrades are visible one-line diffs.
- `pnpm check` is the same command locally, in the pre-push hook and in CI; a cache hit takes milliseconds.
- No build step: an edit in a package is seen by the app's bundler and by tests at once.

Bad, accepted:

- JIT packages are compiled by every consumer, with the consumer's compiler settings. They must stay compatible with Metro, Vite and `tsc` at once, which the shared `tsconfig.base.json` makes likely but does not guarantee. They also cannot be published to npm as they are.
- `^build` currently orders nothing (no package has a `build` script); it is kept so the order stays right if a package ever needs one.
- The import boundary is enforced by resolution and `lib` settings, not by a lint rule; the test-helper and fault entry points are importable from anywhere until the ESLint rule exists.
- Exact pins mean security patches arrive only when someone bumps the catalog.
- TS 5.9.3 type-checks slower than TS 7 would; revisit when the Expo and ESLint toolchain declares TS 7 support.

## How to verify

```sh
pnpm install --frozen-lockfile   # lockfile matches package.json
pnpm check                       # 9 tasks; run it twice, the second says FULL TURBO
pnpm turbo run typecheck --dry=json   # the task graph: @mensa/api#typecheck depends on @mensa/domain#build
```

Boundary probes (create the file, run the command, see the error, delete the file):

- `packages/domain/src/zzProbe.ts` with `import { createApi } from '@mensa/api'` → `pnpm --filter @mensa/domain typecheck` fails with TS2307 "Cannot find module '@mensa/api'".
- `packages/domain/src/zzProbe.ts` with `fetch('https://example.com')` → TS2304 "Cannot find name 'fetch'".
- `packages/api/src/zzProbe.ts` with `import { cents } from '@mensa/domain/src/money'` → TS2307 (not an exported path).
