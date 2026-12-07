---
"@swipeline/server": minor
---

`createServer` takes an optional `cards: { adapter, path?, cache? }` and serves that adapter's normalized cards at `GET /cards`, passing `query` and `cursor` through and answering 502 when the source fails. Pass an array of routes to serve several adapters from one process — each on `/cards/<adapter id>` unless it names a path, with a duplicate path refused. `cache: { ttlSeconds, maxEntries? }` reuses a page briefly (off by default), answers with `Cache-Control`, shares one source call across concurrent loads and never stores a failure. A deck with no `ItemStore` is now ranked from the cards adapter whose id matches the deck id — `GET /deck/arxiv/next` over a `--cards arxiv` route — filtering the actor's swiped cards and answering 502 when the source fails. A browser cannot read a feed that sends no CORS header, so every example that used one grew its own proxy route; the route belongs in the server both of them were already standing in for.
