# Self-host the server

The optional server adds multi-device sync and server-side ranking. It is a small
Node HTTP service that implements the same store interfaces as the client, so a
deck behaves identically whether ranking runs in the browser or on the server.

::: info What this server does
`@swipeline/server` implements health, event append, export, erase, ranked decks,
collections and the OpenAPI document, and durable SQLite and Postgres stores ship
alongside it. It does not deliver webhooks itself: a `Sink` runs where the engine
runs, as described below.
:::

## Run it

```bash
npx swipeline serve --port 8787 --cors https://app.example.com
```

Pass `--db` to keep the log in SQLite across restarts:

```bash
npx swipeline serve --port 8787 --db ./swipes.db
```

Without it the log is in memory and history lasts only as long as the process. Or
wire it up yourself, choosing the store you want:

```ts
import { createServer } from '@swipeline/server'
import { createSqliteStores } from '@swipeline/store-sqlite'

const stores = createSqliteStores({ path: './swipes.db' })
const server = createServer({
  events: stores.events,
  cors: ['https://app.example.com'],
})
const running = await server.listen(8787)
console.log(running.url)
```

Postgres is the same shape with `createPostgresStores({ client: pool })` from
`@swipeline/store-postgres`, where `pool` is a `pg.Pool` or any client with
`query(text, values)`.

## API surface

| Method | Path | Status |
|---|---|---|
| `POST` | `/events` | Implemented — validated, idempotent by event id, body capped |
| `GET` | `/export/:actor?deckId=&since=&until=&afterId=&limit=` | Implemented — JSONL |
| `DELETE` | `/actors/:actor` | Implemented |
| `GET` | `/health` | Implemented |
| `GET` | `/deck/:id/next?actor=…&limit=…&query=…&cursor=…&filters=…` | Implemented — ranked cards; needs `items`, or a cards adapter whose id is the deck id (`query`, `cursor` and `filters` apply to that adapter's pool) |
| `GET` | `/collections/:id?actor=…` | Implemented — `later` today |
| `GET` | `/cards?query=…&cursor=…&filters=…` | Implemented when `cards` names an adapter — normalized cards, with the query, cursor and declared filters passed through; `/cards/<adapter id>` when several are configured |
| `GET` | `/openapi.json` | Implemented — OpenAPI 3.1 for the routes above |

`POST /events` accepts an array or `{ "events": [...] }`. Duplicate ids are
dropped by the store, so a client can retry a batch safely.

`GET /deck/:id/next` runs the same `defaultPipeline` the client runs, so ranking
is consistent across devices. Pass `items` (an `ItemStore` loaded with the cards)
and the route returns them in rank order, skipping anything the actor already
swiped, with `reasons` where a stage added them. Without an item store, a cards
adapter whose id is the deck id is ranked instead: its pages are the candidates,
the route follows `nextCursor` up to five pages until `limit` unseen cards are
available, `?query=` and `?filters=` narrow the pool first, and the answer's
`nextCursor` lets `?cursor=` continue where it stopped. With neither, the route
answers 501 rather than pretending the deck is empty.

`GET /cards` serves one adapter's normalized cards when you pass `cards`, with
`query`, `cursor` and the filters the adapter declares passed through, and
records `normalize` rejects dropped. A
browser cannot read a source that sends no CORS header, and a key must stay
server-side, so this is the route the example apps' dev middleware stands in
for:

```ts
createServer({ events, cards: { adapter: createArxivAdapter({ limit: 30 }) } })
// GET /cards -> { cards, nextCursor? }
```

A failing source answers 502 rather than an empty page: an empty deck and a
broken source are different things to a person looking at the screen. Pass an
array of routes to serve several adapters from one process, an opt-in `cache` to
reuse a page briefly — [Serve cards](./serve-cards) covers both.

`swipeline serve --cards arxiv` mounts the same route for a first-party adapter,
and `--cards ./source.mjs` for a module that exports a `SourceAdapter` as its
default export or as `source`; repeat the flag for several adapters. That guide
covers the names and a module with no package behind it too.

## Authentication

Swipeline does not implement user accounts. Pass a hook; return `null` to reject
with 401. When the hook is set, a batch may only contain events for the actor it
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

Never trust an `actor` from the request body: the hook is what decides identity,
and the server refuses a mismatch rather than rewriting it.

Leaving the hook out is a supported mode — that is how `swipeline dev` and the
local playground run — so the server does not refuse to start. It does say so:
when it binds to an address other than loopback (`127.0.0.0/8`, `::1`,
`localhost`) with no hook configured, it writes one line to stderr.

```text
warning: serving without an authenticate hook on 0.0.0.0; anyone who can reach this port can read and erase any actor
```

`swipeline serve` sends that line to its own stderr, so it survives a log
redirect. Embedders can pass `warn` to put it wherever their logger expects.

## Request budget

Every server carries an in-process token bucket per client address, on by
default: **120 requests at once, then 2 a second**. It answers 429 with a
`Retry-After` header instead of doing the work, which matters most for
`GET /deck/:id/next`, the route that loads the item store and rebuilds the
profile on every call.

```ts
createServer({
  events,
  budget: { capacity: 60, refillPerSecond: 1 },
})
```

`GET /health` and CORS preflight are exempt, so a liveness probe cannot be
starved and a browser is never blocked before its request is sent.

Two deployment notes:

- **Behind a proxy**, every request arrives from the proxy's address, so the
first client to spend the bucket spends it for everyone. Either let the proxy
rate-limit and pass `budget: false`, or give the server a key that the proxy
overwrites — `budgetKey: (request) => request.headers['x-forwarded-for'] ?? 'unknown'`
— never a header a client can set for itself.
- **The budget is per process, not per cluster.** Two instances behind a load
balancer each allow their own budget. That is a first line of defence, not a
substitute for the proxy's limits or a host firewall.

`swipeline serve` prints the budget it is using at startup, so the mode is
visible without reading this page.

## Sync model

```mermaid
sequenceDiagram
  participant Client
  participant Outbox
  participant Server

  Client->>Outbox: append locally
  Outbox->>Server: POST /events (batch, idempotency key = event id)
  Server-->>Outbox: 202 accepted
  Client->>Server: GET /deck/:id/next (planned)
  Server-->>Client: ranked cards (server profile)
```

Events are append-only, so last-write-wins is not needed: duplicates are dropped
by id, and ordering is by ULID. A client that has been offline flushes its outbox
in order:

```ts
import { createOutbox, httpEventStore } from '@swipeline/store-remote'

const outbox = createOutbox({
  local: indexedDbEvents, // the local log doubles as the outbox
  remote: httpEventStore({ url: 'https://swipes.example.com', token: getJwt }),
})
await outbox.sync('reader')
```

The local log *is* the queue: an event counts as delivered only once the server
answers, so a failed push leaves it pending and nothing is lost.

## Webhooks

`@swipeline/sinks` ships `webhookSink`, which sends `X-Swipeline-Signature:
t=<unix>,v1=<hmac-sha256(t + "." + body, secret)>` and a stable
`X-swipeline-delivery` id per batch. `verifyWebhookSignature` is the receiver
side: constant-time comparison plus a five-minute timestamp window, so a captured
request cannot be replayed later.

Delivery is a client concern: a `Sink` runs where the engine runs, and the server
process does not call webhooks itself.

## Operations

| Concern | Guidance |
|---|---|
| Backups | Back up the SQLite file or your Postgres database; the in-memory store has nothing to back up |
| Migrations | The store packages create their tables on open and never migrate your schema; SQLite refuses a database written by a newer package instead of stamping it down |
| Rate limits | In-process budget per client address, on by default (120 at once, 2/s, `/health` and preflight exempt); `budget: false` when a proxy already limits, and see [Request budget](#request-budget) before trusting a forwarded header |
| Logs | The server writes no request logs today; add them at your proxy |
| Deletion | `DELETE /actors/:actor` is synchronous and irreversible |
| TLS | Terminate at the proxy; the server speaks plain HTTP |

## Privacy

Running the server means events leave the device. Before you do:

1. Update your privacy notice and consent flow.
2. Decide retention and implement it.
3. Keep the HMAC secret and database credentials out of the client.
4. Read [Local-first and privacy](/concepts/local-first-and-privacy) — the
   sensitive-category guidance applies to what you store server-side.
