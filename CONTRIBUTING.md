# Contributing to Swipeline

Thanks for helping. This document covers the local setup, the rules CI enforces
and the fastest ways to make a first contribution.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ground rules

- **Sign off every commit** with `git commit -s`. We use the
  [Developer Certificate of Origin](https://developercertificate.org/) instead of
  a CLA, and CI rejects commits without a `Signed-off-by` trailer.
- **One change per pull request.** Keep it reviewable; squash merges keep
  `main` linear.
- **A changeset for every user-facing change.** Run `pnpm changeset` and commit
  the generated file. Every package is in one changesets `fixed` group, so the
  highest bump in a release applies to all of them and versions never drift
  apart. Docs-only and CI-only changes do not need one. A release
  commit on `main` has none by design — it consumes them — so
  `pnpm changeset:status` reports "no changesets were found" there. That error is
  expected on a release commit and nowhere else.
- **Schema and API changes need an RFC.** Anything that changes `Card`,
  `SwipeEvent`, `Profile`, a published interface or the `DeckStore` contract
  starts as a PR against `rfcs/`. What counts as breaking, and how a symbol is
  retired, is in
  [`docs/reference/stability.md`](docs/reference/stability.md); a change that
  breaks compatibility carries the `breaking` label as well as a changeset.
- **No framework imports outside binding packages.** `pnpm check:boundaries`
  fails if a non-binding package depends on React, Vue, Svelte or similar.

## Setup

Prerequisites: Node 24 or newer and pnpm 12 (the exact pnpm version is pinned
by `packageManager` in `package.json`, so `corepack enable` is enough).

```bash
git clone https://github.com/JoeyHammoth/Swipeline.git
cd Swipeline
pnpm install
pnpm build
pnpm test
```

Useful scripts:

| Command | What it does |
|---|---|
| `pnpm dev` | Watch-build all packages |
| `pnpm test` | Unit and property-based tests (Vitest) |
| `pnpm test -- --coverage` | Tests with coverage |
| `pnpm typecheck` | Strict TypeScript across the workspace |
| `pnpm lint` / `pnpm format` | Biome lint + format ([why Biome](docs/adr/0014-biome-lint-format.md)) |
| `pnpm build` | Build every package with tsup |
| `pnpm publint` | Validate `exports`, types and dual-format builds |
| `pnpm check:boundaries` | Fail on framework dependencies outside bindings |
| `pnpm licenses:check` | Dependency license policy, for the published packages |
| `pnpm package:licenses` | Published packages carry `LICENSE` and `NOTICE` |
| `pnpm e2e` | Binding conformance in Chromium (see below) |
| `pnpm e2e:examples` | axe over the four example decks (nightly in CI) |
| `pnpm docs:dev` / `pnpm docs:build` | VitePress site |
| `pnpm brand:check` | Brand assets resolve, stay within budget and are all used |
| `pnpm readmes:sync` / `pnpm readmes:check` | Regenerate / verify the package and example README headers |
| `pnpm docs:shots` / `pnpm docs:shots:check` | Re-capture the playground screenshots / verify the committed pair |
| `pnpm changeset` | Record a user-facing change |

### Browser conformance

`pnpm e2e` runs the shared binding conformance suite in Chromium against the
fixture pages in `examples/conformance`, checks the same page with axe, and runs
`e2e/accessibility-audit.spec.ts` — keyboard-only operation, 320 px reflow,
target size, forced colours and reduced motion. It needs a browser binary, which
`pnpm install` does not fetch:

```bash
pnpm exec playwright install chromium   # once per machine; add --with-deps on Linux
pnpm e2e
pnpm e2e -- -g svelte                   # one binding
PLAYWRIGHT_CHANNEL=chrome pnpm e2e      # use an installed Chrome instead
```

Playwright starts the fixture dev server itself, so no prior `pnpm build` is
needed. `pnpm audit:docs` then checks the numbers on the
[accessibility audit](docs/reference/a11y-audit.md) against the specs and a run
report (`--examples` for the example deck suite); CI runs it in `e2e.yml`. `e2e.yml` runs the same suite on pull requests that touch a binding,
nightly, and on demand (`gh workflow run e2e.yml --ref main`) — a push to `main`
does not trigger it, so dispatch it after merging binding work.

## Where things live

| Path | Contents |
|---|---|
| `packages/core` | Schemas, types, config and the headless deck engine |
| `packages/*` | Workspace packages (see [`packages/README.md`](packages/README.md) for the full list and what each one owns) |
| `adapters/` | Compatibility pointer to first-party adapter packages in `packages/adapter-*` |
| `registry/adapters.json` | Index of adapters; `pnpm registry:check` validates it and keeps the docs catalog in step |
| `docs/` | VitePress pages, ADRs (`docs/adr`), research notes (`docs/research`), architecture (`docs/architecture`) |
| `rfcs/` | Design proposals |

Read [GLOSSARY.md](GLOSSARY.md) before naming anything new. The glossary is
opinionated: if a term is not there, propose it in your PR rather than
inventing a synonym.

## Writing a source adapter

The smallest useful contribution. An adapter converts one API or database into
`Card`s.

1. Read [An adapter in 20 minutes](docs/guides/write-an-adapter.md).
2. Implement `SourceAdapter<TRaw>`: `fetch()` pages the source, `normalize()`
   returns a `Card` or `null` to drop the item.
3. Record fixtures instead of hitting the network in tests; run the adapter
   conformance suite.
4. Declare `attribution`, rate limits and caching rules. Do not scrape, bypass
   terms, or cache beyond what the source allows.
5. Publish as `swipeline-adapter-<name>` and add an entry to
   `registry/adapters.json` in a separate PR.

## Pull requests

The template asks for the summary, evidence and merge risk. In addition:

- [ ] Tests cover the change (or the PR explains why they cannot).
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally.
- [ ] A changeset exists for user-facing changes.
- [ ] Docs are updated when behaviour or config changes.
- [ ] Accessibility impact is considered for any UI change: every action needs
      a button and a keyboard path, and motion must respect
      `prefers-reduced-motion`.
- [ ] Commits are signed off.

A maintainer will label and respond within a few days. If a PR goes quiet, a
polite nudge in the thread is welcome.

## Commit messages

Conventional Commits style: `feat:`, `fix:`, `docs:`, `test:`, `chore:`,
`ci:`, `refactor:`. Scope by package when it helps:
`feat(core): add later action to the deck engine`.

## Review checklist (what maintainers look for)

1. **Interface first.** New public surface is small, typed and documented; the
   implementation stays behind it.
2. **Defaults stay safe.** Local-first, no telemetry, no network call the user
   did not configure.
3. **Failure modes.** Offline, exhausted, rate-limited and malformed-source
   paths are handled, not assumed away.
4. **Tests at the seam.** Behaviour is tested through the public interface,
   with deterministic RNG where ranking is involved.
5. **Licenses.** Permissive dependencies only; no GPL/AGPL/SSPL/BUSL and no
   "commercial license for production" packages.

   npm packs a tarball from the package directory, so every public package
   carries a copy of the root `LICENSE` and `NOTICE` and lists both in `files`.
   The root files stay the source of truth: after either changes, run
   `node scripts/sync-package-licenses.mjs`, and `pnpm package:licenses` fails CI
   when a copy drifts or a tarball would not include it.

## Brand assets, screenshots and README headers

Three things in the docs are committed rather than produced by the build, so
`pnpm docs:build` cannot see any of them going wrong.

- **Brand assets** live in `docs/public/brand/`: the banner pair (1280 × 320,
  under 40 KB per scheme, one design and one alt text in both), the hero, the
  logo, the 1280 × 640 social preview and the icon set. `pnpm brand:check` fails
  when a reference does not resolve, a banner or the social preview is over
  budget, the two banner schemes diverge, an icon is used by no page, or a
  reference to the Icons8 artwork that was replaced comes back. A new icon also
  needs its row in `docs/public/brand/ATTRIBUTION.md`.
- **README headers are generated.** Every `packages/*/README.md` and every example
  README opens with the block between `FAMILY:START` and `FAMILY:END`. Edit the
  prose below it, then run `pnpm readmes:sync`; `pnpm readmes:check` fails when a
  header is missing or stale, so a hand-edited one cannot drift. The banner is an
  absolute raw URL because those READMEs are rendered on npm as well as GitHub,
  where a relative path resolves against nothing.
- **Playground screenshots** in `docs/public/brand/screenshots/` are the pair the
  README and the [quickstart](docs/getting-started/quickstart.md) embed.
  `pnpm docs:shots` builds the site, serves it, swipes three cards and writes the
  light and dark files plus `fingerprint.json`; `pnpm docs:shots:check` renders
  the page again and fails when its text or layout width has moved, which is what
  a stale picture is. The `docs-shots` workflow runs that check weekly and on a
  pull request that touches the playground, its theme or the capture script, and
  keeps the fresh render as an artifact. Do not edit the PNGs by hand.

## Governance and becoming a maintainer

See [GOVERNANCE.md](GOVERNANCE.md). Area maintainers are added after sustained,
high-quality contributions to a package or area, usually by invitation after a
few merged PRs and reviews.
