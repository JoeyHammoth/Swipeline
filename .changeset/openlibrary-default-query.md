---
"@swipeline/adapter-openlibrary": patch
---

With no query, `createOpenLibraryAdapter` now browses `subject:fiction` instead of sending `q=*`. Open Library rejects `q=*` and anything shorter than three characters with 422, so a deck's first load — including the books deck `create-swipeline` scaffolds — was an error rather than a page of cards.
