---
"@swipeline/server": minor
"@swipeline/cli": patch
"@swipeline/store-sqlite": patch
---

`createServer` now enforces a per-client request budget by default — 120 requests at once, then 2 a second, answering 429 with `Retry-After` — with `GET /health` and CORS preflight exempt. Pass `budget: false` where a reverse proxy already limits requests, or `budgetKey` to key the bucket by a trusted proxy header. It also warns on stderr when it binds beyond loopback with no `authenticate` hook, and `swipeline serve` prints the budget it is using at startup.

`@swipeline/store-sqlite` now keeps the `node:` prefix when built, so the emitted import is `node:sqlite` rather than the unresolvable bare `sqlite`; before this, importing the built package or running `swipeline serve` from the published CLI failed with `ERR_MODULE_NOT_FOUND`.
