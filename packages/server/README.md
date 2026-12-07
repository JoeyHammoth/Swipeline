# @swipeline/server

The optional HTTP service: append swipes, export a portable history and erase an
actor. Storage is whatever `EventStore` you pass in, so the same routes work in a
test with `MemoryEventStore` and in production with a durable store.

```ts
import { createServer } from '@swipeline/server'
import { MemoryEventStore } from '@swipeline/core'

const server = createServer({ events: new MemoryEventStore() })
const running = await server.listen(8787)
console.log(running.url) // http://127.0.0.1:8787
```

## Routes

| Method | Path | Status |
|---|---|---|
| `GET` | `/health` | Implemented |
| `POST` | `/events` | Implemented — validates, is idempotent by event id, rejects a body over `maxBodyBytes` |
| `GET` | `/export/:actor` | Implemented — JSONL, honours `deckId`, `since`, `until`, `afterId`, `limit` |
| `DELETE` | `/actors/:actor` | Implemented |
| `GET` | `/deck/:id/next` | Implemented — ranked cards, from `items` or a cards adapter whose id is the deck id; `query`, `cursor` and `filters` apply to the adapter's pool, and the answer carries `nextCursor` |
| `GET` | `/collections/:id` | Implemented — `later` today |
| `GET` | `/cards` | Implemented when `cards` names an adapter — normalized cards, with `query`, `cursor` and declared `filters` passed through |
| `GET` | `/openapi.json` | Implemented — OpenAPI 3.1 for the routes above |

`POST /events` accepts either an array or `{ "events": [...] }`.

## Authentication

Swipline does not implement accounts. Pass a hook; return `null` to reject with
401. When a hook is configured, a batch may only contain events for the actor it
resolves, so a client cannot write into someone else's history.

```ts
createServer({
  events,
  authenticate: async (request) => {
    const token = request.headers.authorization?.replace('Bearer ', '')
    const claims = await verifyJwt(token)
    return claims ? { actor: claims.sub } : null
  },
})
```

## Request budget

Every server limits each client with an in-process token bucket: 120 requests at
once, then 2 a second. Over the budget it answers 429 with `Retry-After`;
`GET /health` and CORS preflight are exempt.

```ts
createServer({ events, budget: { capacity: 60, refillPerSecond: 1 } })
```

Pass `budget: false` when a reverse proxy already limits requests, and
`budgetKey` to key the bucket by a header that a trusted proxy overwrites. The
budget is per process, not per cluster.

## Binding beyond loopback

`authenticate` is optional because the local playground runs without it. When the
server binds to anything other than loopback with no hook configured, it writes
one line to stderr naming the host and saying anyone who can reach the port can
read and erase any actor. Pass `warn` to route that line to your own logger.

## CORS

`cors` takes an origin or a list. Omit it and no CORS headers are sent. `*` and
`access-control-allow-credentials` are never combined, because browsers reject
that pair.

## Storage

`MemoryEventStore` is fine for a test, not for production. Durable stores live
next to this package:

- `@swipeline/store-sqlite` — one file, Node's `node:sqlite`, no native build.
- `@swipeline/store-postgres` — any `pg`-compatible client.

`swipeline serve --db ./swipes.db` wires the SQLite store for you.

## Ranking and collections

`GET /deck/:id/next` runs `defaultPipeline()` from `@swipeline/rank` over the
server's `ItemStore` and the actor's events, so a client sees the same order on
every device. Pass `rank` to substitute a pipeline and `rng`/`now` to make it
reproducible. `GET /collections/:id` serves `later` — the cards whose most recent
effective action was `later`, with undo taken into account.

When no `ItemStore` is configured, a deck is ranked from the cards adapter whose
id matches the deck id, so `swipeline serve --cards arxiv` answers
`GET /deck/arxiv/next` with arXiv's cards in rank order and the actor's swiped
cards removed. The adapter's pages are the candidate pool: the route follows
`nextCursor` — up to five pages — until `limit` cards the actor has not seen are
available, and `?query=` narrows the pool before that. The answer's `nextCursor`
resumes the walk through `?cursor=`, so a client can go past the cap. Five pages
is a source call per page, so use `items` for a deeper deck.

```ts
createServer({ events, items, rank: myPipeline })
```

## Serving cards

A browser cannot read a feed that sends no CORS header, and a key must not reach
the bundle. Pass the adapter and the server serves its cards, so the app fetches
one route on its own origin instead of growing a proxy:

```ts
createServer({ events, cards: { adapter: createArxivAdapter({ limit: 30 }) } })
// GET /cards?query=transformer&cursor=30 -> { cards, nextCursor? }
```

`query` and `cursor` go to the adapter unchanged, `filters` is a JSON object of
the names the adapter declares (anything else is a 400 naming the ones it takes),
records `normalize` rejects are dropped, and a failing source answers 502 rather
than an empty page — an empty deck and a broken source are different things to a
person looking at the screen. When the adapter publishes `filterValues` for a
name, a value outside that set is a 400 too, so a typo never looks like an empty
deck.

Pass `path` to serve on something other than `/cards`. Pass an array to serve
several adapters from one process: each answers on `/cards/<adapter id>` unless
it names a path, and two routes on one path throw rather than letting the last
one win.

```ts
createServer({
  events,
  cards: [
    { adapter: createArxivAdapter({ limit: 30 }) }, // /cards/arxiv
    { adapter: createOpenLibraryAdapter(), path: '/cards/books' }, // /cards/books
  ],
})
```

`cache` keeps a page for a moment, off by default:

```ts
createServer({ events, cards: { adapter, cache: { ttlSeconds: 30 } } })
```

A cached page answers with `Cache-Control: public, max-age=30`, concurrent first
loads share one source call, and a failure is never stored. The cache lives in
this process, so a second instance keeps a second cache. The example apps reach
the same shape through their dev server's middleware today; this route is what a
deployment answers with instead.

## Not here yet

Webhook delivery from this process: a webhook is a `Sink` from
`@swipeline/sinks`, and the server exposes history and leaves delivery to the
caller. Further collections (`starred`, shared decks) are additive. The route
list above is the honest coverage, and `/openapi.json` is generated from it.
