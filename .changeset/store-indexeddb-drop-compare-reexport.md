---
"@swipeline/store-indexeddb": minor
---

Breaking: `compareEvents` is no longer re-exported from this package. It is a `@swipeline/core` helper that has nothing to do with IndexedDB, and no package or example imported it from here. Import it from `@swipeline/core` instead — the ordering rule itself is unchanged.
