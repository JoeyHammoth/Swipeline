# RFC 0003: Community bindings and what the status matrix may claim

- **Status:** proposed
- **Author(s):** JoeyHammoth (maintainer)
- **Date:** 2026-12-06
- **Affects:** `registry/`, `docs/reference/binding-status.md`, `@swipeline/binding-testkit`

## Problem

The post-1.0 backlog names Solid, Angular, Flutter and native-via-OpenAPI as
community bindings, and the docs already publish a
[binding status matrix](/reference/binding-status) that "records test results in this
repository, not intentions" — runs that happen in this repository's CI, for the five
bindings here. A binding written outside this repository has no way to appear in that
table, and no way to say what it was tested against.

That leaves two bad outcomes. Either such a binding is invisible, so a reader
cannot tell whether it exists or is untested; or someone adds a row by hand, and
the matrix stops meaning "passing run" while still looking like it does.

Flutter and native make it sharper: they cannot run the DOM conformance suite at
all, because there is no DOM. Without a second, stated level, the only honest answer
to "is the Flutter binding conformant?" is "the suite does not apply", which is not
a useful thing to write in a table.

## Proposal

Reuse the pattern the adapter registry already proved, rather than invent a new
one:

1. `@swipeline/binding-testkit` ships in the same first release as
   `@swipeline/adapter-testkit`, so a binding outside this repository can run the
   same assertions.
2. A new `registry/bindings.json`, validated by `registry/bindings.schema.json`,
   records outside bindings: name, package, framework and version range, repo,
   license, maintainer, `level`, `conformance`, `conformanceEvidence`. It is
   rendered into the matrix page by `node scripts/check-bindings.mjs --write` in the
   same way the adapter catalog is generated.
3. Two levels, because the contract differs:

```ts
type Level =
  | 'dom' // implements DeckStore consumer contract; passes the DOM suite in jsdom and Chromium
  | 'protocol' // talks to @swipeline/server; passes the OpenAPI and event-schema suite
```

| Level | What passes | Who can claim it |
|---|---|---|
| `dom` | the existing conformance fixture: render, swipe, keyboard, announcement | React, Vue, Svelte, Element, Solid, Angular |
| `protocol` | the OpenAPI document validates, events follow `SwipeEvent`, sync is idempotent | React Native, Flutter, any HTTP client |

4. The matrix page keeps first-party rows generated from CI runs and gains a second
   section, "Outside this repository", with an evidence link and the date it was
   last verified by the maintainer. A row without evidence is not rendered.

## Behaviour and invariants

- **A row means evidence.** The page must never show a binding whose run cannot be
  opened; that is the whole reason the current table says "from passing runs".
- **Absence is not a verdict.** An unlisted binding is unlisted, not broken, and the
  page says so once, near the table, instead of per row.
- **Listing is not endorsement** — same wording as the adapter catalog, and a
  binding can be removed on request without a deprecation window.
- **The level is the claim.** A `protocol` binding is not "less conformant"; it
  passes a different contract, and the page names which one.
- **Stale evidence expires.** A row older than the newest major release is marked
  stale rather than deleted, so a reader sees the gap instead of a silent omission.
- **Accessibility still applies.** A `dom` row asserts the announcement and keyboard
  behaviour; a `protocol` row cannot, so its entry says that explicitly.

## Compatibility

- Schema version change: none for `Card`, `SwipeEvent`, `Profile`. `registry/` is a
  data file with its own versioned schema, so `bindings.json` starts at version 1
  and does not touch `adapters.json`.
- Package semver impact: `@swipeline/binding-testkit` becomes a published package
  (it already exists, so patch); no runtime package changes.
- Breaking changes: none. The precedent already exists — `registry/schema.json`
  pins `version` to `1` with a `const` — so if the level names ever need to change,
  the version bumps and `pnpm registry:check` fails on the old shape rather than
  rendering it wrong.

## Alternatives

- **Do nothing.** The matrix stays honest for five bindings and the community
  bindings stay invisible; the backlog item keeps no contract. Cheapest, and it is
  what happens today.
- **List every binding without evidence.** Turns a verified table into a directory,
  which is exactly the drift the adapter registry's `conformanceEvidence` rule was
  added to prevent.
- **One level for all.** Simple until Flutter, which cannot pass a DOM suite; the
  table would either lie or be empty.
- **A separate site section per binding.** Duplicates the docs, and nothing keeps
  the evidence fresh.

## Cost

One registry file, a schema, a renderer with tests and a CI step — the adapter
pattern, already written once. Plus a docs section explaining the two levels. No new
runtime dependencies, so no license review. The ongoing cost is maintaining
evidence: every row needs a run someone can open, which is also the property that
makes it worth reading.

## Decision

Pending. Non-breaking, so lazy consensus per [the RFC process](/contributing/rfcs)
applies; nothing is built until it is accepted.
