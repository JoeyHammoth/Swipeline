# Write a source adapter

An adapter turns one source into [`Card`s](/concepts/cards-and-adapters). It is the
most useful contribution to the project and usually a day's work, most of it
reading the source's terms.

## Try the declarative route first

If the source is a JSON API with a stable field map, `@swipeline/adapter-http-json`
covers it with no package of your own: a URL template, an items path and a field map,
all serializable. [`examples/shared/breweries.ts`](https://github.com/JoeyHammoth/Swipeline/blob/main/examples/shared/breweries.ts)
is a worked example against Open Brewery DB — it pages with `page`/`per_page` through
the URL template so page mode does not additionally append `limit`, and it drops only
rows with no id or name. Its test replays a recorded page rather than calling out.

Write an adapter package when the source needs something a mapping cannot express: a
second endpoint for search, a request signature, or a field that has to be derived.

## Start manually

There is no adapter generator: `create-swipeline` scaffolds decks, not adapters.
A scaffold is deferred until after the first publish, when a package it writes can
install `@swipeline/core` from the registry, so the manual path below is the
supported way to start one.

## Implement `SourceAdapter`

```ts
import type { SourceAdapter } from '@swipeline/core'

interface Row {
  id: string
  name: string
  summary: string
  categories: string[]
  image?: { url: string; alt?: string }
  permalink: string
}

export const adapter: SourceAdapter<Row> = {
  id: 'my-source',
  capabilities: {
    pagination: 'offset',
    search: true,
    filters: ['category'],
    // Optional: the values `category` accepts. The HTTP routes refuse any other
    // value with a 400 instead of calling the source for an empty page.
    filterValues: { category: ['fiction', 'history'] },
  },

  attribution: { text: 'Data from My Source', url: 'https://my-source.example', required: true },

  async fetch({ cursor, query, filters, signal }) {
    const offset = cursor ? Number(cursor) : 0
    const url = new URL('https://api.my-source.example/items')
    url.searchParams.set('offset', String(offset))
    url.searchParams.set('limit', '40')
    if (query) url.searchParams.set('q', query)
    if (typeof filters?.category === 'string') url.searchParams.set('category', filters.category)

    let response: Response | undefined

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw new Error('my-source: request aborted')

      response = await globalThis.fetch(url, {
        signal,
        headers: { accept: 'application/json' },
      })

      const shouldRetry = response.status === 429 || response.status >= 500
      if (response.ok || !shouldRetry || attempt === 1) break

      if (signal?.aborted) throw new Error('my-source: request aborted')

      const retryAfter = response.headers.get('retry-after')
      const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN
      const retryAfterDate = retryAfter ? Date.parse(retryAfter) : Number.NaN
      const delayMs = Number.isFinite(retryAfterSeconds)
        ? Math.max(0, retryAfterSeconds * 1000)
        : Number.isFinite(retryAfterDate)
          ? Math.max(0, retryAfterDate - Date.now())
          : 250

      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }

    if (!response?.ok) {
      throw new Error(`my-source: HTTP ${response?.status ?? 'unknown'}`)
    }

    const body = (await response.json()) as { items: Row[]; next?: string | null }
    return {
      items: body.items,
      ...(body.next ? { nextCursor: String(body.next) } : {}),
    }
  },

  normalize(row) {
    if (!row.id || !row.name) return null
    return {
      schemaVersion: 1,
      id: `my-source:${row.id}`,
      sourceId: 'my-source',
      title: row.name,
      body: row.summary || undefined,
      // Lower-cased and deduplicated, as the rules below require.
      tags: row.categories
        .map((tag) => tag.trim().toLowerCase())
        .filter((tag, index, all) => tag !== '' && all.indexOf(tag) === index)
        .slice(0, 12),
      media: row.image ? [{ kind: 'image', url: row.image.url, alt: row.image.alt }] : undefined,
      url: row.permalink,
      attribution: { text: 'Data from My Source', url: 'https://my-source.example', required: true },
      fetchedAt: new Date().toISOString(),
    }
  },
}
```

## Rules the review enforces

| Rule | Why |
|---|---|
| `normalize` returns `null` for unmappable rows | One bad row must not empty a deck |
| `fetch` passes `signal` through | Cancelling a deck must cancel requests |
| 429 and 5xx are handled | A retry storm gets the adapter blocked |
| `attribution` is declared when required | Terms, and the default UI renders it |
| `id` never changes silently | Ids are history keys; changing one orphans likes |
| Tags are lower-cased and deduplicated | Profiles key on normalized tags |
| A finite filter publishes its `filterValues` | A typo is a 400, not an empty deck |
| No scraping undocumented endpoints | Legal and ethical baseline |
| Fixtures, not live network, in tests | CI cannot depend on a third party |

## Tests

```ts
import { describe, expect, it } from 'vitest'
import { cardSchema } from '@swipeline/core'
import { adapter } from '../src/index.js'
import fixture from './fixtures/search.json' with { type: 'json' }

describe('my-source adapter', () => {
  it('normalizes a real payload', async () => {
    const cards = (fixture.items as unknown[])
      .map((row) => adapter.normalize(row))
      .filter((card) => card !== null)

    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) {
      expect(cardSchema.safeParse(card).success).toBe(true)
      expect(card.id.startsWith('my-source:')).toBe(true)
    }
  })

  it('drops rows it cannot map instead of throwing', () => {
    expect(adapter.normalize({} as never)).toBeNull()
  })
})
```

The workspace package `@swipeline/adapter-testkit` provides shared conformance
assertions for pagination termination, required attribution, schema validity for
every fixture row, and the `filterValues` a filter publishes (declared name, no
empty list, no value repeated).

Until the first publish, run the suite with the clone's runner rather than one
you installed yourself, because the clone already has its native dependencies
settled:

```bash
./node_modules/.bin/vitest run --root ../my-adapter
```

A fresh install occasionally cannot resolve the test runner's native binding and
fails before your first test; that is toolchain noise, not your adapter.

## Publish and register

1. Publish as `swipeline-adapter-<name>` with the `swipeline-adapter` keyword and
   a permissive license.
2. Add an entry to
   [`registry/adapters.json`](https://github.com/JoeyHammoth/Swipeline/blob/main/registry/adapters.json)
   in a separate PR. The schema is `registry/schema.json`.
3. The registry PR must state: license (permissive), terms URL, rate limits, and
   whether attribution is required.
4. Set `conformance: "passing"` only with `conformanceEvidence`, a URL to a
   conformance run anyone can open — a CI log or a repository job. Without it,
   leave the field at `"unknown"`. A first-party adapter needs no URL because the
   suite runs in this repository.

Until the first npm publish lands, `@swipeline/core` is not installable from the
registry. Build it from a clone (`pnpm install && pnpm build`) and point your
adapter's workspace at `packages/core` and `packages/adapter-testkit`; those are
the two packages an adapter needs, and nothing in the testkit calls a network.

The smallest workspace that works, both files at the root of your own repository:

```yaml
# pnpm-workspace.yaml
packages:
  - packages/*
```

```json
// package.json
{ "name": "my-adapters", "private": true }
```

and in your adapter's manifest, a link instead of a version:

```json
{ "dependencies": { "@swipeline/core": "link:../Swipeline/packages/core" } }
```

A directory with a package's `package.json` and no workspace file is the trap here:
`pnpm install` does nothing and still exits `0`, so the first thing you notice is a
missing import.
This is the pre-publish gap [#1](https://github.com/JoeyHammoth/Swipeline/issues/1)
closes, not a step you are doing wrong. If the path is unclear, say so on the
[adapter request](https://github.com/JoeyHammoth/Swipeline/issues/new?template=adapter_request.yml)
form — that is a documentation bug, and worth reporting as one.

Once a `0.x` release exists on npm, `npm install @swipeline/core` is the supported
dependency.

Registry entries show license, maintainers and last publish date in the docs
catalog. Being listed is a convenience, not an endorsement.
