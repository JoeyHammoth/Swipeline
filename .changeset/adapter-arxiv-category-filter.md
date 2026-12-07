---
"@swipeline/adapter-arxiv": minor
---

The adapter declares a `category` filter, publishing the arXiv taxonomy as its accepted values so the routes refuse a typo with a 400, and composes it with the query by AND: `filters: { category: 'cs.IR' }` alone sends `cat:cs.IR`, and with `query: 'privacy'` sends `cat:cs.IR AND privacy`. The server's cards and deck routes carry it as `?filters={"category":"cs.IR"}`, so a deck can be narrowed to one arXiv category without a second adapter.
