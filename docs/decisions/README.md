# Architecture decision records

An ADR is a short note that records one architectural decision: the problem, what we chose, what we rejected and why, and what it costs. They are written when the decision is taken and not rewritten afterwards; a changed mind gets a new ADR that supersedes the old one.

Status values: **Proposed** (written, not yet agreed), **Accepted** (in force), **Superseded by ADR-00N** (replaced, kept for the record), **Deprecated** (no longer applies, nothing replaces it). **Planned** in the list below means the ADR is not written yet.

| ADR                                                         | Decision                                                                                           | Status   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------- |
| [001](ADR-001-monorepo-layout.md)                           | pnpm workspace with an exact-pin catalog, Turborepo, JIT packages, dependency direction            | Accepted |
| [002](ADR-002-api-client.md)                                | openapi-fetch client, errors as data, retry rules, shared re-login, dev-only fault switch          | Accepted |
| [003](ADR-003-pay-flow-as-a-reducer.md)                     | Pay flow as a pure reducer in `@mensa/domain`; effects hook in the app; one key, lost ≠ failed     | Accepted |
| [004](ADR-004-on-device-storage.md)                         | Encrypted MMKV with its key in SecureStore; token in memory only; username in SecureStore          | Accepted |
| [005](ADR-005-dashboard-without-a-component-library.md)     | Dashboard on own components, CSS Modules and the generated `--md-sys-*` tokens; strict CSP         | Accepted |
| 006                                                         | Crash reporting and what is never sent                                                             | Planned  |
| 007                                                         | Deep links: custom scheme vs universal links / App Links                                           | Planned  |
| [008](ADR-008-hosting-the-dashboard-on-cloudflare-pages.md) | Dashboard on Cloudflare Pages, built and deployed by CI after the checks; headers, no `_redirects` | Accepted |
