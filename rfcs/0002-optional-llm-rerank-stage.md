# RFC 0002: An optional LLM re-rank stage

- **Status:** proposed
- **Author(s):** JoeyHammoth (maintainer)
- **Date:** 2026-12-06
- **Affects:** a new optional package next to `rank`, the ranking docs, `bench`

## Problem

The post-1.0 backlog lists "optional LLM re-rank/explain stage", and the request
behind it is concrete: a caller has a ranked deck and wants a language model to
reorder a shortlist, or to write the one-line "why this card" text, without
handing the whole pipeline to a vendor. Today the only way is to write a stage by
hand, and there is no written contract for what such a stage must guarantee:
whether it may see swipe history, what happens when the model is slow or wrong,
and how an offline app is supposed to degrade.

Doing nothing leaves every caller to invent that contract, and the risk is not
theoretical — a stage that silently sends `SwipeEvent`s to a third party would
break the local-first promise in [ADR-0006](/adr/0006-no-ml-default-ranking) while
looking like a ranking feature.

## Proposal

One optional package, `@swipeline/rank-llm`, exporting two stage factories. The
model is **injected as a function**, so the package has no SDK, no network code
and no API key of its own: the caller decides which provider, if any.

```ts
// before: none
// after
import { createLlmRerankStage, createLlmExplainStage } from '@swipeline/rank-llm'

const rerank = createLlmRerankStage({
  // Cards only: the stage never receives events, profiles or history.
  rank: async (cards, { signal }) => order,   // caller-supplied
  shortlist: 20,        // only the top N reach the model
  onError: 'keep',      // 'keep' the incoming order, or 'throw'
})
```

`createLlmExplainStage({ explain, maxCards })` returns a stage that fills the
`explain` output the existing explain stage already defines, so the binding that
renders "why this card" needs no change.

## Behaviour and invariants

- **Cards in, order out.** The stage signature receives candidate cards and
  returns a permutation of them. Anything the model says that is not a
  permutation (a dropped id, an invented one, a duplicate) is discarded and the
  stage keeps the incoming order for the affected positions, recorded as a
  warning on the stage result rather than thrown by default.
- **Never in the default pipeline.** The default pipeline is unchanged; this is
  opt-in per deck, consistent with ADR-0006.
- **No history leaves the device.** The stage cannot see `SwipeEvent`s, profiles
  or stores — the type it receives makes that a compile error, not a review note.
- **Offline degrades, it does not fail.** `onError: 'keep'` is the default, so a
  timeout or a rate limit leaves a usable deck; the caller may opt into throwing.
- **Cancellation is honoured**: `signal` reaches the caller's function and an
  aborted deck never waits for a model.
- **Deterministic under a fake**: with an injected function returning a fixed
  order, the stage is pure, so `bench` and tests measure the stage, not a vendor.
- **Explain text is untrusted input** and is rendered as text, never HTML.

## Compatibility

- Schema version change: none. `Card` and `SwipeEvent` are untouched.
- Package semver impact: a new package at minor; no other package changes.
- Breaking changes: none. If a provider-specific package is ever added it must
  follow the same injected-function shape.

## Alternatives

- **Do nothing.** Cheapest, and the honest default: nothing here is needed for
  1.0. It leaves the risk above with callers, and the backlog item stays without
  a contract.
- **Put the stages in `rank`.** Makes the default package's surface network-shaped
  and grows every consumer's bundle for a feature most decks do not use.
- **Ship a provider package (OpenAI-compatible SDK).** Convenient, but it picks a
  vendor, adds a runtime dependency, and puts credentials near a browser bundle.
  The injected function keeps that decision with the app.
- **On-device reranking with `transformers`.** Already possible for embeddings,
  and plausible later; the stage contract above would accept such a function
  unchanged, so nothing here forecloses it.

## Cost

One optional package (small: two factories and the permutation guard), tests with
a fake model, a docs page under ranking, and a `bench` scenario. No new
dependencies, so no license review. The ongoing cost is the prompt contract: the
shortlist format and the explain schema must stay stable, which is why they are
specified here rather than in a README.

## Decision

Pending. This RFC is proposed; it needs lazy consensus per
[the RFC process](/contributing/rfcs) before any code lands.
