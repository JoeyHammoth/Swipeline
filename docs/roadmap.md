# Roadmap

The public roadmap mirrors the milestone table in the
[design plan](swipeline-design-and-implementation-plan.md#_15-roadmap-and-milestones)
and the [Swipeline project board](https://github.com/users/JoeyHammoth/projects/12).
Status here is updated when a milestone's acceptance criteria are met, not when
work starts.

## M0 — Foundation (in progress)

- [x] Apache-2.0 license, NOTICE, community health files
- [x] pnpm monorepo skeleton with strict TypeScript, lint, tests
- [x] Research verification of external facts ([note](research/2026-11-m0-verification.md))
- [x] ADRs for the architecture-shaping decisions ([index](adr/))
- [x] Architecture overview and normative contracts
- [x] Core `Card`, `SwipeEvent` and `Profile` schemas with tests
- [x] CI, docs deploy, CodeQL, dependency review, Scorecard, Dependabot
- [x] Docs site skeleton deployed to GitHub Pages
- [x] RFC-0001 (Card and SwipeEvent schemas) accepted
- [x] SHA-pinned GitHub Actions
- [ ] Repository transferred to the `swipeline` organisation (before first publish)

## M1 — v0.1: core, gestures, React (in progress)

- [x] `core`: deck engine implementing `DeckStore`, outbox, undo stack
- [x] `gestures`: vanilla pointer/keyboard controller with `computeSwipeIntent`
- [x] `store-memory`, `store-indexeddb` against one conformance suite
- [x] `adapters`: `http-json` with an adapter testkit
- [x] `rank`: the default pipeline plus `@swipeline/bench`
- [x] `react`: `SwipeDeck` with buttons, keyboard path and reduced motion
- [x] Playground v0
- [x] Examples: books, recipes and papers; quickstart docs
- [x] Quickstart measured on a clean tree with a fresh pnpm store: 4m 16s,
  2026-11-26 ([detail](getting-started/quickstart.md#contributor-setup))
- [x] a11y: axe `wcag2a`/`wcag2aa` passes on both binding fixtures in Chromium
  (local run 2026-11-26; CI run `45602865428`, 2026-11-25)
- [x] Gzipped bundle-size budget enforced in CI from a measured build: `core`
  5.66 kB, `react` 2.04 kB, the published stylesheet 0.80 kB (2026-12-07)
- [x] `check:boundaries` green: 19 packages, no framework imports outside bindings
- [ ] First manual npm publish — the release preflight names whichever runbook
  step is unmet: creating the npm `@swipeline` organisation, or storing an
  `NPM_TOKEN` secret. The organisation transfer (#1) is planned for before it. The
  steps are in the [first publish runbook](operations/first-publish.md) and
  tracked in [#91](https://github.com/JoeyHammoth/Swipeline/issues/91)

Acceptance met apart from the first publish: quickstart under ten minutes on a
clean machine, unit and component tests pass, a11y checks pass for the default
deck, no framework imports outside binding packages, playground v0 live.

## M2 — v0.2: ranking and adapters

- [x] `embed` (Transformers.js and OpenAI-compatible), `vector` (brute force + `sqlite-vec` driver)
- [x] `thompson` and `explain` stages; `bench` harness gating CI
- [x] Adapters: arXiv, Open Library, TheMealDB, TMDB; adapter testkit
- [ ] Adapter template — deferred until after the first publish: a scaffold's
  output cannot install `@swipeline/core` from a registry before then, and the
  guide's declarative `http-json` route and manual package path are the supported
  starting points today ([#67](https://github.com/JoeyHammoth/Swipeline/issues/67)).
  The deferral ends on its own: the weekly npm readiness check comments on #67
  the first week every manifest version resolves, so the template is picked up
  rather than forgotten
- [x] Nightly benchmark on `main` compared with
  [`packages/bench/baseline.json`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/bench/baseline.json),
  plus a diff comment on pull requests (`bench.yml`, 2026-12-07)
- [x] SSR smoke page: the fixture app renders the React deck with `renderToString`,
  `/ssr.html` hydrates it in Chromium and the run fails on a mismatch (2026-12-07)
- [x] `element` Web Component and `binding-testkit` conformance suite v1
- [x] [Binding status matrix](/reference/binding-status) published from passing runs
- [x] Browser conformance fixtures and `e2e.yml` (Playwright, Chromium)
- Acceptance: default pipeline beats random and popularity baselines by the
  documented margin; React and the Web Component pass conformance; SSR smoke passes

Every acceptance criterion is met. The adapter template is the one M2 scope item
not shipped; it is listed above as deferred, with the reason, rather than
ticked.

## M3 — v0.3: server and CLI · [release notes](releases/0.3.0)

- [x] `server` core: `GET /health`, validated idempotent `POST /events`, `GET /export/:actor`, `DELETE /actors/:actor`, auth hook and CORS
- [x] `server` storage: SQLite (`store-sqlite`, `node:sqlite`) and Postgres
  (`store-postgres`, any `pg` client), plus `store-remote` with outbox sync
- [x] `sinks`: signed webhook (HMAC-SHA256, replay window) and JSONL
- [x] `cli`: `serve`, `validate`, help and exit codes 0/1/2
- [x] `cli`: bench, export, import, doctor
- [x] `cli`: init, source add, dev
- [x] `create-swipeline` templates: blank, books, papers, recipes and products,
  scaffolded and built by `quickstart.yml`
- [ ] trusted publishing wired up — blocked on the npm organisation and the
  repository transfer (#1), after the first publish
  ([#91](https://github.com/JoeyHammoth/Swipeline/issues/91))
- Acceptance: offline-then-online sync passes; webhook delivery is idempotent;
  scaffold-and-build nightly job is green
- Offline-then-online sync is covered by `store-remote` tests against a real
  in-process server, and webhook idempotency by `sinks` tests that repeat a
  batch and compare the delivery id. `quickstart.yml` scaffolds all five
  templates and builds them on a schedule, against the workspace packages
  because nothing is published yet; registry resolution is the gap the first
  publish closes.

## M4 — v0.5: mobile and breadth

- [x] `vue` binding, passing the shared conformance suite in jsdom and Chromium
- [x] thin `svelte` binding, passing the shared conformance suite in jsdom and Chromium
- [x] `react-native` binding — implemented and run on both platforms by the Expo
  smoke app (`examples/books-expo`): `android.yml` installs and launches the APK
  on an emulator, `ios.yml` builds, installs and launches it on a simulator, and
  both fail unless the scripted swipe reports its like. Weekly.
- [x] Adapter registry: schema-validated, with a generated docs catalog
- [x] Accessibility audit, automated — axe (WCAG 2.0/2.1/2.2, A/AA), the
  keyboard, reflow, target-size, forced-colours and reduced-motion checks, the
  example decks (nightly), the token-contrast table, the native deck's labelled
  controls and one announcement per card change all pass
- [ ] Accessibility audit, manual — the screen-reader, switch/voice and touch
  checklist in [the audit](reference/a11y-audit.md) needs a person with the
  assistive technology; nothing here has been run with a screen reader yet
- [x] OpenAPI specification for the server (`GET /openapi.json`)
- [x] Theming kit: `@swipeline/theme` with both palettes and CSS output
- [x] i18n catalog: `@swipeline/i18n`, wired into both bindings
- [x] `facts` card template: `@swipeline/cards`, used by React and the Web Component
- Acceptance: Expo demo on iOS and Android; Vue and Svelte pass conformance; one
  `deck.config.ts` runs everywhere

## M5 — v1.0: stabilization

- [x] API review and freeze — 274 exports classified, five decisions recorded
  ([surface](/reference/api-surface), [ADR-0015](/adr/0015-public-api-freeze))
- [x] Deprecation and stability policy published
  ([policy](/reference/stability), [#73](https://github.com/JoeyHammoth/Swipeline/issues/73))
- [x] Security review against design plan section 10.6
  ([report](/operations/security-review), [#74](https://github.com/JoeyHammoth/Swipeline/issues/74))
  — SEC-02 (request budget) and SEC-03 (unauthenticated bind warning) fixed
  2026-12-06
- [x] Complete docs: guides, recipes, benchmarks, landscape
  ([migration notes](/guides/upgrading), [stores](/guides/write-a-store),
  [server rendering](/guides/server-rendering), [#75](https://github.com/JoeyHammoth/Swipeline/issues/75))
- [x] Versioned docs: the newest `v0.*` tag is archived at `/v0/`
  ([ADR-0016](/adr/0016-versioned-docs-archive), [#77](https://github.com/JoeyHammoth/Swipeline/issues/77))
- [ ] At least three community adapters ([#76](https://github.com/JoeyHammoth/Swipeline/issues/76))
  — the on-ramp is fixed (a community entry records conformance with an
  evidence link); the three `adapter wanted` requests are open
- Acceptance: no open `breaking` issues; stability policy published

## Post-1.0

Community bindings (Solid, Angular, Flutter, native via OpenAPI), Notion and
Airtable adapters, optional LLM re-rank/explain stage, Gorse/Recombee ranker
plug-ins. Prioritized by RFCs and community demand.
