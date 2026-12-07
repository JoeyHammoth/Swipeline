---
"@swipeline/server": minor
---

`createServer` takes an optional `cards: { adapter, path? }` and serves that adapter's normalized cards at `GET /cards`, passing `query` and `cursor` through and answering 502 when the source fails. A browser cannot read a feed that sends no CORS header, so every example that used one grew its own proxy route; the route belongs in the server both of them were already standing in for.
