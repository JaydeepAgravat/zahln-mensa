# ZAHLN Mensa take-home

A pnpm + Turborepo monorepo for the ZAHLN Mensa payment apps: a student app, a till app and a web dashboard.

Work in progress; see `docs/` for plan and journal.

## How to run

```sh
pnpm install
pnpm check
```

`pnpm install` also installs the Git hooks from `lefthook.yml` (through the root `prepare` script). On every commit they format and lint the staged files and re-stage the fixes; on every push they run `pnpm check` and cancel the push if it fails.

## CI

Every push to any branch and every pull request runs `.github/workflows/ci.yml` on GitHub Actions: it installs the locked dependencies with `pnpm install --frozen-lockfile`, then runs `pnpm format:check` and `pnpm check` (typecheck, lint and test in every package through Turborepo). These are the same commands you run locally before a commit, so a green local run means a green CI run.
