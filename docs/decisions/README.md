# Architecture decision records

An ADR is a short note that records one architectural decision: the problem, what we chose, what we rejected and why, and what it costs. They are written when the decision is taken and not rewritten afterwards; a changed mind gets a new ADR that supersedes the old one.

Status values: **Proposed** (written, not yet agreed), **Accepted** (in force), **Superseded by ADR-00N** (replaced, kept for the record), **Deprecated** (no longer applies, nothing replaces it). **Planned** in the list below means the ADR is not written yet.

| ADR                               | Decision                                                                                  | Status   |
| --------------------------------- | ----------------------------------------------------------------------------------------- | -------- |
| [001](ADR-001-monorepo-layout.md) | pnpm workspace with an exact-pin catalog, Turborepo, JIT packages, dependency direction   | Accepted |
| [002](ADR-002-api-client.md)      | openapi-fetch client, errors as data, retry rules, shared re-login, dev-only fault switch | Accepted |
| 003                               | The pay flow as a pure reducer                                                            | Planned  |
| 004                               | On-device storage (MMKV for intents and cache, SecureStore for the key)                   | Planned  |
| 005                               | Dashboard without a component library                                                     | Planned  |
| 006                               | Crash reporting and what is never sent                                                    | Planned  |
