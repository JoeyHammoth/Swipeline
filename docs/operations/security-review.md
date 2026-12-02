# Security review

The application and supply-chain review that the design plan's
[§10.6](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/swipeline-design-and-implementation-plan.md#106-repository-security-settings-checklist)
asks for, run against the code that exists rather than the plan. It is a
maintainer's review, not an external audit. First pass **2026-12-03**, against
`main` at `691a8f9`; re-run before 1.0 and after any change to the server, the
sinks or the publish chain.

Every line below is either backed by a file in this repository or by a live API
check on the same date. Anything that is not is filed as an issue and linked.

## Threat model

| Tier | Assets | Who can reach it | Worst realistic outcome |
|---|---|---|---|
| **Local-first** (`core`, stores, bindings) | The event log, the derived profile, the card cache | Anyone with the device or the browser profile | A shared device reveals what someone swiped on; a bug in a card template executes script in the app |
| **Self-hosted server** (`server`, `store-*`) | Every actor's log in one database | The network, plus whoever holds a token the `authenticate` hook accepts | One actor reads, forges or erases another's history |
| **Sinks** (`sinks`, webhooks) | Delivered events and the signing secret | The receiver endpoint and anyone who can replay a request | A forged or replayed delivery writes bogus data downstream |
| **Publish chain** | The packages on npm, the workflows that publish them | Anyone who can land a commit, or hold a token | A compromised package or a hijacked workflow ships to every consumer |

Out of the model: denial of service against a self-hosted server behind a proxy,
and anything that requires a hostile maintainer with merge rights.

## Tier 1 — local-first

- **Nothing leaves the device by default.** There is no telemetry and no
  default network call outside an adapter's own `fetch`; the engine starts idle
  and only a dispatched `refill` loads cards.
- **Consent is evaluated per event, before logging or delivery** — the
  `ConsentPolicy` in `@swipeline/core` returns `false` and the event is neither
  stored nor sent. `undo` is exempt so the log stays coherent.
- **Erasure is real.** `EventStore.erase(actor)` returns a count and removes the
  derived profile with the events; the store conformance suite asserts it for
  every store implementation, so a new backend cannot quietly keep the profile.
- **Shared-device risk is inherent, not a bug.** An actor id is pseudonymous and
  local; two people on one browser profile see one history. The privacy page says
  so rather than implying per-user isolation.
- **The playground never executes a share link.** The manifest in the URL hash is
  parsed as JSON, validated against a closed key set (`schemaVersion`, `id`,
  `dataset`, `actions`, `pipeline`, `tagWeight`), and refused otherwise
  (  — `validateManifest` in `docs/.vitepress/theme/Playground.vue`). There is no
  `eval`, no `Function`, and no network request from the page.
- **Card content is data.** The bindings render `card.title`, `body` and facts as
  text or into attributes they build themselves; a card cannot inject markup.

## Tier 2 — the self-hosted server

The server is opt-in and self-hosted; the review therefore looks at actor
separation and input handling, not at a shared control plane.

| Check | Result | Evidence |
|---|---|---|
| Authentication is a hook | `authenticate` returns `AuthResult`, `null` means reject, absence means no auth | `packages/server/src/index.ts` `authorize` |
| Actor separation on ingest | An authenticated actor may only append its own events | `postEvents`: 403 `event actor does not match the authenticated actor` |
| Actor separation on export | `GET /export/:actor` is 403 for another actor | `exportActor` |
| Actor separation on erase | `DELETE /actors/:actor` is 403 for another actor | `eraseActor` |
| Actor separation on ranking | `GET /deck/:id/next` resolves the actor through the same check | `resolveActor`, called with `cannot rank for another actor` |
| Request size | 1 MiB default cap, 413 on excess | `DEFAULT_MAX_BODY`, `BodyTooLargeError` |
| Input validation | Every event is parsed by `parseSwipeEvent`; a strict schema rejects unknown fields | `postEvents`, `packages/core/src/event.ts` |
| Idempotency | Duplicate event ids are dropped by the store, not the route | `on conflict (id) do nothing` (Postgres), insert-or-ignore (SQLite) |
| CORS | Headers only when `cors` is configured; `*` never sends credentials; `vary: origin` | `corsHeaders`, `allowedOrigin` |
| SQL injection | Every query binds parameters; the only interpolations are static schema and pragma strings | `store-sqlite` prepared statements with `?`, `store-postgres` `$1…$6` |
| Bind address | `swipeline serve` and `swipeline dev` default to `127.0.0.1` | `parseServeOptions`, `packages/cli/src/dev.ts` |

**Findings**

- **SEC-01 — private vulnerability reporting was disabled (fixed).** The
  repository setting read `{"enabled": false}` while `SECURITY.md` sent reporters
  to `/security/advisories/new`, so the process it documented did not exist. It
  was enabled through the API on 2026-12-03 and reads `{"enabled": true}`.
- **SEC-02 — no rate limiting (open, filed).** `POST /events`, `GET /export` and
  `GET /deck/:id/next` have no request budget. The 1 MiB body cap bounds one
  request, not a stream of them, and `/deck/:id/next` ranks the whole item store
  per call. Behind a reverse proxy this is a normal deployment concern; without
  one it is a cost anyone on the network can impose. Filed as an issue   rather than patched, because the right answer (in-process budget versus documented
  proxy configuration) is a design decision: [#83](https://github.com/JoeyHammoth/Swipeline/issues/83).
- **SEC-03 — an authenticated deployment has no way to notice it is not.**
  `authenticate` is optional, and its absence is a supported mode (the local
  playground), so "no auth" cannot simply be an error. What is missing is a
  warning when the server binds to a non-loopback address with no hook
  configured: [#84](https://github.com/JoeyHammoth/Swipeline/issues/84).
- **Accepted:** a deployment that configures `cors: '*'` accepts any origin.
  Credentials are still not sent, and the setting is operator-chosen, so this is
  a documented trade-off rather than a defect.
- **Accepted:** the source URL in an `http-json` mapping is fetched by the
  adapter ([`isHttpUrl`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/adapter-http-json/src/index.ts)
  restricts it to http/https). That URL is operator configuration, and the
  server's ranking path reads from the item store rather than fetching, so no
  user-supplied URL reaches a server-side fetch. A manifest shared between users
  would still carry its author's URL — that is a reason to treat a
  `swipeline.deck.json` from a stranger as configuration review, which the
  [configuration page](/reference/config) now says.

## Tier 3 — sinks and webhooks

- **Signature:** HMAC-SHA256 over `` `${timestamp}.${body}` `` with the
  `t=…,v1=…` header, the Stripe-style scheme.
- **Verification:** the receiver's side rejects a missing or non-numeric
  timestamp, a timestamp outside a **300-second** window, a length mismatch, and
  a digest that is not equal in constant time (`timingSafeEqual`). See
  `verifyWebhookSignature` in `@swipeline/sinks`.
- **Replay inside the window is possible by design.** The delivery id is derived
  from the batch, so the receiver's defence is deduplication on that id; the
  [contracts](/architecture/contracts) and the sink options both say so.
- **No secret in the log.** `consoleSink` prints the event, never the signing
  secret, and the secret is passed to `createHmac` rather than interpolated into
  a header.

## Publish chain and supply chain

| Check | Result | Evidence |
|---|---|---|
| Actions pinned to commit SHAs | 44 `uses:` entries, all 40-hex pins, none on a tag | `.github/workflows/*.yml` |
| Frozen lockfile in CI | 9 install steps use `--frozen-lockfile` | workflows |
| Advisory gate on the installed tree | `pnpm audit --prod --audit-level=high` in CI | `ci.yml`; caught GHSA-ghv9-86vm-4v8m on 2026-12-02 and it was pinned forward the same day |
| Diff-level dependency gate | `dependency-review.yml` on every pull request | workflow |
| Static analysis | CodeQL on pull requests, `main` and weekly; Scorecard on a schedule | `codeql.yml`, `scorecard.yml` |
| Dependabot | Alerts and security updates enabled; grouped version updates in `dependabot.yml` | repository API, `dependabot.yml` |
| Provenance | `publishConfig.provenance: true` in every package | package manifests |
| Publish environment | `npm-publish` with a required reviewer, `main` only | repository environment |
| Workflow permissions | Read-only by default, no PR approval | repository settings |

**Finding**

- **SEC-04 — `SECURITY.md` described a publish chain that does not exist yet
  (fixed).** It claimed "releases use npm trusted publishing (OIDC) … no
  long-lived `NPM_TOKEN` is stored". No package has ever been published, and the
  first publish cannot use OIDC — npm only accepts a trusted publisher for a
  package that already exists. The page now states the transition: a granular
  token for the first publish, trusted publishing afterwards, token revoked.

## Advisory path

Unchanged from `SECURITY.md`, and now backed by a real setting (SEC-01): reports
arrive through private vulnerability reporting; a draft advisory is opened
privately; the fix ships as a patch with provenance; the advisory and a CVE
request follow the release; affected versions are deprecated on npm when users
must move. The stability policy's security exception
([Stability](/reference/stability#security-fixes)) is what allows a patch to
remove a dangerous behaviour outside the deprecation window.

## Deviations from the plan, and their disposition

| Plan item | State on 2026-12-03 | Disposition |
|---|---|---|
| Private vulnerability reporting enabled | Was disabled, now enabled | Closed (SEC-01) |
| Secret scanning non-provider patterns | Disabled; the API PATCH is accepted and the state does not change | Open — manual, Settings → Code security ([#85](https://github.com/JoeyHammoth/Swipeline/issues/85)) |
| Secret scanning validity checks | Disabled, same behaviour | Open — manual, [#85](https://github.com/JoeyHammoth/Swipeline/issues/85) |
| Dependency review | Was unavailable in November, runs on every PR now | Closed (2026-11-25) |

## What this review did not cover

- No external penetration test, and no review of the hosting provider or the
  organisation's SSO.
- No denial-of-service or resource-exhaustion testing beyond reading the limits.
- Third-party code only through advisories; the review did not read the
  dependencies' sources.
- The React Native and Expo smoke apps were not assessed as applications; they
  exist to exercise the binding.

## Changing this page

A finding gets a status the day it is filed: **fixed** with the date and how it
was verified, **filed** with an issue link, or **accepted** with the reason. A
finding is never deleted — if it stops being true, say when and why.
