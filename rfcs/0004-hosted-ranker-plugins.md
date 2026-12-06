# RFC 0004: Hosted ranker plug-ins

- **Status:** proposed
- **Author(s):** JoeyHammoth (maintainer)
- **Date:** 2026-12-06
- **Affects:** a new optional package beside `rank`, `bench`, the ranking docs

## Problem

The post-1.0 list names Gorse and Recombee ranker plug-ins. Both are hosted
recommendation services: you send candidates and a user identifier, they answer with
an ordering. People running them already have a model trained on more data than a
browser will ever see, and they want the deck to use it.

There is no contract for that today. A caller can write a stage, and nothing tells
them — or their reviewer — what such a stage may send, what it must do when the
service is slow or down, or how a returned ordering that is not a permutation of the
candidates is handled. This is the same gap [RFC 0002](/contributing/rfcs) closes for
an LLM stage, with a different centre of gravity: there the risk is prompt-shaped,
here it is that the vendor already knows the user and would like the event stream
too.

## Proposal

One optional package, `@swipeline/rank-hosted`, exporting a stage factory with an
**injected transport**, so the package owns no SDK, no key and no vendor:

```ts
// before: hand-written stage per vendor
// after
import { createHostedRankStage } from '@swipeline/rank-hosted'

const hosted = createHostedRankStage({
  recommend: async (request, { signal }) => vendorRequest(request, signal),
  send: ['id', 'tags'],       // which card fields may leave the device
  userId: 'actor-123',        // the caller's identifier; opaque to this package
  include: [],                // nothing else leaves unless named here
  timeoutMs: 2000,
  onError: 'keep',
})
```

The request shape is the contract, and it is deliberately small:

```ts
interface HostedRankRequest {
  candidates: { id: string; fields: Record<string, string | number | string[]> }[]
  userId: string
  limit: number
}
```

## Behaviour and invariants

- **Cards, not history.** `HostedRankRequest` cannot carry `SwipeEvent`s, profiles or
  stores; the type makes it a compile error. `include` can name card fields only,
  and its accepted values are a closed union, so "send everything" is not expressible.
- **A permutation or the incoming order.** Ids the service returns that are not
  candidates are dropped; candidates it omits keep their incoming position. The
  stage never invents a card, and never fails a deck for a bad answer.
- **Offline degrades.** `onError: 'keep'` is the default, so a timeout, a 429 or a
  dead endpoint leaves a usable deck; `timeoutMs` is enforced by the stage, not left
  to `fetch`.
- **Cancellation is honoured**, and an aborted deck never waits for a vendor.
- **Deterministic under a fake transport**, so `bench` can measure the stage and
  tests measure behaviour rather than a network.
- **Never in the default pipeline.** Opt-in per deck, as
  [ADR-0006](/adr/0006-no-ml-default-ranking) requires; `defaultPipeline` is
  untouched.
- **The vendor is told what it gets.** The docs page states, in the same words the
  README uses, that enabling this sends candidate card fields and a user identifier
  to the caller's service — the Tier 1 promise in
  [the architecture](/architecture/overview) is unchanged precisely because nothing
  sends anything unless this stage is added.

## Compatibility

- Schema version change: none.
- Package semver impact: one new optional package at minor; no other package changes.
- Breaking changes: none. A later vendor-specific package must keep this request
  shape or propose a new RFC.

## Alternatives

- **Do nothing.** Callers write stages by hand, which works until someone's stage
  sends the event log because nothing said not to.
- **Vendor packages** (`rank-gorse`, `rank-recombee`). Convenient and certainly
  wanted eventually, but they pick the vendor, add SDK dependencies and put
  credentials near a browser bundle. The injected transport defers that decision,
  exactly as RFC 0002 does for LLMs.
- **A generic HTTP stage in `rank`.** Grows the default package for a feature most
  decks never use, and blurs the local-first default.
- **On-device models instead** (`@swipeline/embed` with `transformers`). Real, and
  already possible for embeddings; it does not help the case that motivates this,
  which is a model trained on data the device does not have.

## Cost

One small optional package: a factory, the permutation guard (shared with RFC 0002's
stage if both land), and the closed `include` union. Tests with a fake transport, a
docs page, one `bench` scenario. No new dependencies and no network code, so nothing
enters the license or security review. The maintenance cost is the request contract:
vendors change their fields, and this shape is what keeps that change from reaching
consumers as a surprise.

## Decision

Pending. Non-breaking; lazy consensus per [the RFC process](/contributing/rfcs).
