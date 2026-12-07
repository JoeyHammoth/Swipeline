# Serve cards from the server

`@swipeline/server` can serve one adapter's cards over HTTP — or several, each on
its own path. A browser cannot read a feed that sends no CORS header, and an API
key must not reach the bundle, so this route is what an app fetches instead of
growing a proxy of its own.

```ts
import { createArxivAdapter } from '@swipeline/adapter-arxiv'
import { MemoryEventStore } from '@swipeline/core'
import { createServer } from '@swipeline/server'

const server = createServer({
  events: new MemoryEventStore(),
  cards: { adapter: createArxivAdapter({ limit: 30 }) },
})
const running = await server.listen(8787)
```

`GET /cards?query=…&cursor=…` answers with the page a deck loads:

```json
{ "cards": [{ "schemaVersion": 1, "id": "arxiv:2401.00001", "title": "…" }], "nextCursor": "30" }
```

`filters` takes a JSON object of the names the adapter declares in
`capabilities.filters` — `?filters={"genre":"drama"}` — with flat scalar values.
A name the adapter does not declare is a 400 naming the ones it takes, rather
than a filter that quietly did nothing. When it also publishes the values in
`capabilities.filterValues`, a value outside that set is a 400 as well, so a
mistyped category is a client error rather than an empty page.

Pass `path` to serve somewhere other than `/cards`. The route appears in
`GET /openapi.json` only when `cards` is set, so the document keeps describing
exactly what the process implements.

## Several sources in one process

`cards` also takes an array. Each route answers on `/cards/<adapter id>` unless
it names a path, so one server can serve a deck per source:

```ts
createServer({
  events,
  cards: [
    { adapter: createArxivAdapter({ limit: 30 }) }, // GET /cards/arxiv
    { adapter: createOpenLibraryAdapter(), path: '/cards/books' }, // GET /cards/books
  ],
})
```

Two routes on the same path is a configuration mistake, so `createServer` throws
instead of letting the second one answer silently. A single route keeps `/cards`,
which is what the examples already fetch.

## A page cache

`cache` keeps a page for a short while. It is off by default:

```ts
cards: { adapter: createArxivAdapter({ limit: 30 }), cache: { ttlSeconds: 30 } }
```

A cached page answers with `Cache-Control: public, max-age=30`, concurrent first
loads share a single source call, and a failure is never stored — so the next
request tries the source again instead of replaying 502 for the rest of the
window. Both settings are bounded: `maxEntries` defaults to 64 and the least
recently used page goes first. The cache lives in the process, so several
instances keep several caches.

## A ranked deck from the same page

`GET /cards` hands the cards back in source order. When a route's adapter id is
also the deck id, `GET /deck/:id/next` ranks that adapter's page for the actor
and drops the cards they already swiped — no `ItemStore` needed:

```ts
createServer({ events, cards: { adapter: createArxivAdapter({ limit: 30 }) } })
// GET /deck/arxiv/next?actor=reader&limit=10 -> ranked cards, with reasons
```

The adapter's pages are the candidate pool. A page is usually smaller than the
deck's `limit`, so the route follows `nextCursor` — up to five pages — until it
has enough cards the actor has not seen, and `?query=` narrows the pool first:

```text
GET /deck/arxiv/next?actor=reader&limit=10&query=privacy
```

Five pages is a source call per page, so a deeper deck wants `items` (preloaded
cards) rather than a longer walk. When the walk stops before the source runs out,
the answer carries the adapter's `nextCursor`, and `?cursor=` resumes from it — a
client can go past the five-page cap without starting over. `filters` works on
this route too. An item store ignores `query`, `cursor` and `filters`. The route
answers 501 when neither an item store nor a matching adapter exists, and 502
when the source fails. With a route cache configured, the deck and `GET /cards`
share the stored pages.

## From the command line

`swipeline serve --cards` takes a first-party adapter name:

```bash
swipeline serve --cards arxiv --port 8787
swipeline serve --cards tmdb --port 8787   # needs TMDB_API_KEY
```

| Name | Source | Notes |
|---|---|---|
| `arxiv` | arXiv Atom API | 30 per page |
| `books`, `openlibrary` | Open Library | Browses `subject:fiction` when there is no query |
| `mealdb`, `recipes` | TheMealDB | The free test key |
| `tmdb` | TMDB | Reads `TMDB_API_KEY`; refuses to start the route without it |

A name wins over a path of the same name, so pick a file name that is not one of
these if you mean a module.

Repeat `--cards` to serve several adapters from one process. Each then answers on
`/cards/<adapter id>`. Two that would share a path is an error the command reports
before it binds, so `books` and `openlibrary` — the same adapter under two names —
cannot be served side by side:

```bash
swipeline serve --cards arxiv --cards mealdb
# /cards/arxiv and /cards/themealdb
```

Add `--cards-cache <seconds>` to reuse each page for that long. It needs at least
one `--cards`, and the startup line says what is cached:

```bash
swipeline serve --cards arxiv --cards-cache 30
# GET /cards and GET /deck/arxiv/next answer Cache-Control: public, max-age=30
```

Name an adapter to give one route its own window instead, and repeat the flag for
more. A bare number is the default for every route without one; naming an adapter
the command does not serve is a usage error, reported before it binds:

```bash
swipeline serve --cards arxiv --cards mealdb --cards-cache 30 --cards-cache themealdb=300
# Cards cache: arxiv 30s, themealdb 300s per page.
```

## Your own adapter

`--cards` also takes a module. It must export a `SourceAdapter` as `source` or as
the default export. Node strips types on import, so the file may be TypeScript:

```ts
// source.ts
import { createOpenLibraryAdapter } from '@swipeline/adapter-openlibrary'

export const source = createOpenLibraryAdapter({ limit: 40 })
```

```bash
swipeline serve --cards ./source.ts
```

A source with no package behind it is a plain object:

```ts
// things-source.ts
import { cardId, safeParseCard, type SourceAdapter } from '@swipeline/core'

interface Thing {
  id: number
  name: string
}

export const source: SourceAdapter<Thing> = {
  id: 'things',
  capabilities: { pagination: 'none' },
  async fetch() {
    const response = await fetch('https://api.example.com/things')
    return { items: (await response.json()) as Thing[] }
  },
  normalize(thing) {
    const parsed = safeParseCard({
      schemaVersion: 1,
      id: cardId('things', String(thing.id)),
      sourceId: 'things',
      title: thing.name,
      fetchedAt: new Date().toISOString(),
    })
    return parsed.success ? parsed.data : null
  },
}
```

## What the route does, and what it leaves out

- It passes `query` and `cursor` to the adapter unchanged and drops records whose
  `normalize` returns `null`, the same contract the engine applies.
- It answers **502** when the source fails, because an empty deck and a broken
  source look different to a person looking at the screen.
- The server's request budget applies, so a client that overruns gets 429 with
  `Retry-After`; `/health` stays exempt.
- It caches only when `cache` is set; otherwise every request is a source call,
  and an adapter with a cache of its own is still the finer tool.
- `GET /deck/<adapter id>/next` ranks the same adapter's pages — up to five — and
  skips what the actor already swiped; `/cards` itself stays in source order.
- It forwards the filters the adapter declares, and every route serves one
  adapter. Two sources in one deck needs two routes, not one filtered route.
- Attribution travels with the cards, because the adapter sets it. Keep it in the
  UI: arXiv, Open Library and TMDB all require theirs.

## See also

- [Self-host the server](./self-host-the-server) for auth, storage and the other
  routes
- [Write a source adapter](./write-an-adapter) for the `normalize` contract
- [`examples/papers-html`](https://github.com/JoeyHammoth/Swipeline/tree/main/examples/papers-html)
  mounts this route against arXiv with no key at all; `/search.html` queries it and
  walks `nextCursor` (with the adapter's `category` filter), and `/ranked.html`
  does the same over `/deck/arxiv/next`
