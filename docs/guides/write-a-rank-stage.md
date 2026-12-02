# Write a rank stage

A rank stage is a small function that filters, scores, reorders or annotates
candidates. This guide covers the contract, two worked examples and the tests a
review will ask for.

## The contract

```ts
import type { RankContext, RankStage } from '@swipeline/rank'

export const boostNew: RankStage = {
  name: 'boost-new',
  run(ctx) {
    const now = ctx.now ?? Date.now()
    const day = 24 * 60 * 60 * 1000

    const candidates = ctx.candidates.map((candidate) => {
      const age = now - Date.parse(candidate.card.fetchedAt)
      const freshness = Math.max(0, 1 - age / (30 * day))
      return {
        ...candidate,
        score: candidate.score + 0.2 * freshness,
        ...(freshness > 0.5 ? { reasons: [...(candidate.reasons ?? []), 'recently added'] } : {}),
      }
    })

    return { ...ctx, candidates }
  },
}
```

Rules:

- **Return a new context.** Mutating `ctx` or `candidate.card` is a bug.
- **Never fetch.** Stages are pure; `external` is the documented exception.
- **Use `ctx.rng`.** Randomness must be seedable so tests and benchmarks replay.
- **Respect `limit` as a cap.** The engine applies it, but filtering early saves
  work.
- **Attach `reasons` sparingly.** They surface in the UI and the trace; a reason
  on every card is noise.

## Example: a hard business rule

```ts
export const inStock: RankStage = {
  name: 'in-stock',
  run(ctx) {
    const candidates = ctx.candidates.filter(({ card }) => {
      const stock = card.extra?.stock
      return typeof stock !== 'number' || stock > 0
    })
    return { ...ctx, candidates }
  },
}
```

Filtering stages belong before scoring stages: fewer candidates means less work
for everything downstream.

## Example: exploration with a seeded sampler

```ts
import { sampleBeta } from '@swipeline/rank'

export const tagThompson: RankStage = {
  name: 'tag-thompson',
  run(ctx) {
    const candidates = ctx.candidates.map((candidate) => {
      const tags = candidate.card.tags ?? []
      const samples = tags.map((tag) => {
        const posterior = ctx.profile.tagStats[tag.toLowerCase()] ?? { a: 1, b: 1 }
        return sampleBeta(posterior.a, posterior.b, ctx.rng)
      })
      const exploration = samples.length > 0 ? Math.max(...samples) : 0.5
      return {
        ...candidate,
        score: candidate.score + 0.15 * exploration,
        reasons: [...(candidate.reasons ?? []), `exploration ${exploration.toFixed(2)}`],
      }
    })
    return { ...ctx, candidates }
  },
}
```

## Composing

```ts
import { pipeline } from '@swipeline/rank'

export const rank = pipeline(seenFilter(), hardFilters(), boostNew, tagThompson, mmr({ lambda: 0.8 }))
```

A pipeline is itself a `RankStage` named `pipeline`, so nesting is allowed and
traces stay readable.

## Tests to bring in a PR

```ts
import type { Card } from '@swipeline/core'
import { mmr, mulberry32, type RankContext } from '@swipeline/rank'
import { describe, expect, it } from 'vitest'

const cards: Card[] = [/* ... */]

/** A RankContext is data: build it the way the engine would, with a seeded rng. */
function context(entries: Card[]): RankContext {
  return {
    actor: 'actor-1',
    deckId: 'demo',
    candidates: entries.map((card) => ({ card, score: 0 })),
    profile: {
      actor: 'actor-1',
      deckId: 'demo',
      tagStats: {},
      counts: { seen: 0, liked: 0, disliked: 0 },
      updatedAt: new Date().toISOString(),
    },
    limit: 10,
    rng: mulberry32(7),
  }
}

it('never emits duplicates', async () => {
  const { candidates } = await mmr({ lambda: 0.75 }).run(context(cards))
  const ids = candidates.map((candidate) => candidate.card.id)
  expect(new Set(ids).size).toBe(ids.length)
})

it('is deterministic for a seeded rng', async () => {
  const a = await mmr({ lambda: 0.75 }).run(context(cards))
  const b = await mmr({ lambda: 0.75 }).run(context(cards))
  expect(a.candidates.map((c) => c.score)).toEqual(b.candidates.map((c) => c.score))
})
```

`run` may return a context or a promise for one, so tests `await` it even when the
stage is synchronous.

Property-based tests (fast-check) are preferred for invariants: no seen card
survives, MMR keeps the candidate set, scores are finite, ordering is total.

## Benchmark before claiming an improvement

```bash
pnpm bench:gate
swipeline bench --users 200 --k 20
```

A stage that "feels better" but loses to the previous pipeline on precision@20 and
regret is not an improvement. `pnpm bench:gate` runs on every pull request and
fails on a regression.

The harness measures the four strategies compiled into `packages/bench` — the
default pipeline plus the random, popularity and tag-only baselines. There is no
flag for a pipeline file yet, so a new stage is compared by adding the case to
that package and putting the numbers in the pull request rather than by pointing
the CLI at a file.
