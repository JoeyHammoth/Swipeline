---
"@swipeline/adapter-testkit": minor
---

`assertAdapterConformance` now checks `capabilities.filterValues`: every key must be a filter the adapter declares, the list must not be empty, and it must not repeat a value (compared case-insensitively, which is how the routes match). A value list that the route can never reach, or one where a value can never be accepted, is a failure rather than a harmless oddity.
