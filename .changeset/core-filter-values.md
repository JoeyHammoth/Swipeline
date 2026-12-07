---
"@swipeline/core": minor
---

`SourceAdapter.capabilities.filterValues` optionally publishes the values a declared filter accepts, keyed by filter name. `@swipeline/server` checks it on `/cards` and the deck route and answers 400 for a value outside the set, naming what the adapter takes — so a mistyped category is a client error instead of a source call that returns an empty page. Adapters that do not declare it keep the previous behaviour.
