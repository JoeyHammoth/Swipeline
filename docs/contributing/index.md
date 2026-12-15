# Contributing

Swipeline is maintained in the open and designed to be extended. The fastest way
to help is a new source adapter, a card template, or a docs fix.

The authoritative document is
[CONTRIBUTING.md](https://github.com/JoeyHammoth/Swipeline/blob/main/CONTRIBUTING.md);
this page is the short version.

## Ground rules

- Sign off commits (`git commit -s`) — the project uses the DCO, not a CLA.
- One change per pull request; squash merges keep `main` linear.
- A changeset for every user-facing change.
- Schema or public API changes start as an [RFC](/contributing/rfcs).
- No framework imports outside binding packages (`pnpm check:boundaries` enforces it).
- Accessibility is not optional: buttons, keyboard and reduced motion for every
  deck.

## Setup

```bash
git clone https://github.com/JoeyHammoth/Swipeline.git
cd Swipeline
corepack enable
pnpm install
pnpm build && pnpm test
pnpm docs:dev
```

Node 24+, pnpm 12 (pinned by `packageManager`). `pnpm lint` runs Biome; `pnpm
typecheck` runs `tsc` in strict mode.

## Tests

`pnpm test` runs every package's suite under Vitest; `pnpm e2e` runs the binding
conformance pages in Chromium and, when WebKit's browser is installed (`pnpm exec
playwright install webkit`), in WebKit too. Two details in `vitest.config.ts` are
load-bearing and easy to undo by accident:

- The config resolves with `conditions: ['browser', …]`. Svelte 5.60's compiler
  adds a side-effect-only import of `svelte/internal/init-operations` to every
  component, and that subpath has a browser entry (the real DOM operations) and a
  default one (a server no-op). Resolving it the way Node does takes the no-op
  while `mount` comes from the client entry, so every render fails with
  `invalid_bundler_config` and then `node.remove is not a function`. If a Svelte
  bump fails that way, check the conditions before blaming Svelte.
- The bare `svelte` specifier used to be aliased to `src/index-client.js` because
  Node resolves it to the server build, which has no `mount()`. That alias is gone
  on purpose: it fixed one half of the pair and broke the other.

A workspace that resolves two copies of Svelte breaks the same way, and two
copies of React make every hook call invalid in the tree that did not render the
component, so `pnpm deps:copies` fails CI when `svelte`, `react` or `vite` splits
across projects.

The docs site has its own browser suite (`pnpm e2e:docs`): navigation, search,
the appearance switch, the phone menu, console errors and an axe scan of the home
page, a guide, the reference and an ADR, plus the search dialog with results, an
open phone menu and the playground after a swipe, and the same surfaces under
forced colours and reduced motion. It runs in Chromium and, when WebKit's browser
is installed, in WebKit too, the way `pnpm e2e` does. The same run also builds and checks the archive
under `/v0/`: it archives the newest `v0.*` tag, or the last commit when there is
none yet, which is why those specs run before the first release instead of
skipping.

## Docs

`pnpm docs:links` resolves every internal link and every `#fragment` against the
page it names, so a renamed heading fails CI instead of a reader's click. The ids
are VitePress's own: lowercase, punctuation dropped, spaces to `-`, a leading
digit prefixed with `_`, and a repeated heading suffixed `-1`. `## 3. Form
factor` is therefore `#_3-form-factor`, not `#3-form-factor`; copy the id from
the rendered page rather than guessing.

`pnpm docs:links:external` asks each external target — Markdown links and raw
HTML `<a href>`/`<img src>` alike — for its page, and the `docs-links` workflow
runs it weekly rather than on a push: a site outside this repository can move
without a commit here. Hosts that refuse automated requests, and the
`swipeline.dev` links that wait on the domain, are named with their reasons in
`scripts/check-external-links.mjs`, so the job fails on a link a reader would
find broken rather than on a bot being turned away. A link to a server the
reader starts (`localhost`) and a GitHub project board, which answers 404 to a
request with no session, are skipped the same way and print their reason too. A
failure files one issue
naming every target and the pages that link it, and the run still fails, so the
news does not stay in a log; a later run that answers everywhere closes that
issue again.

Three kinds of docs asset are committed rather than produced by the build, so a
build finds nothing wrong with them: the brand assets under
`docs/public/brand/` (banner pair, icons, social preview), the screenshots the
README and the [quickstart](/getting-started/quickstart) embed, and the generated
header at the top of every package and example README. `pnpm brand:check`,
`pnpm docs:shots:check` and `pnpm readmes:check` are what fail when one of them
drifts, and `pnpm brand:check` also rejects the Icons8 artwork that was replaced.
Regenerate rather than edit: `pnpm readmes:sync` for the headers and
`pnpm docs:shots` for the pair, which then needs committing. The `Docs
screenshots` workflow runs the capture check weekly and on a pull request that
touches the playground. [CONTRIBUTING.md](https://github.com/JoeyHammoth/Swipeline/blob/main/CONTRIBUTING.md)
has the budgets and the attribution row a new icon needs.

## Good first issues

| Kind | Where to start |
|---|---|
| New adapter | [Write a source adapter](/guides/write-an-adapter), label `adapter wanted` |
| Card templates | [Custom card templates](/guides/custom-card-template) |
| Docs | Any page with a stale or missing section; label `documentation` |
| Translations | Not started; an i18n catalog lands in M4 |
| Benchmark scenarios | `bench` (M2), label `rank` |

Issues labelled `good first issue` are scoped to be finishable in a day, with the
files to touch named in the issue.

## Review

1. CI must be green: lint, typecheck, tests, build, publint, boundaries, licenses,
   one copy of `svelte`/`vite`, DCO, CodeQL, dependency review.
2. One maintainer approval; the reviewer checks interface, failure modes, defaults
   and tests.
3. The PR template asks for evidence and merge risk — fill it in, it shortens
   review.

We aim to label and respond to new issues and PRs within a few days. If yours is
quiet, a polite nudge is welcome.

## What we will ask you to change

- A public API that could be smaller.
- A new dependency without a license check and a reason.
- A test that asserts implementation detail instead of interface behaviour.
- A UI change with no keyboard path.
- A ranking change with no benchmark result.

None of these are personal; they are the review checklist.

