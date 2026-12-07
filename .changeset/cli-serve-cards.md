---
"@swipeline/cli": minor
---

`swipeline serve --cards <adapter|module>` mounts `@swipeline/server`'s `/cards` route. It takes a first-party adapter name — `arxiv`, `books`/`openlibrary`, `mealdb`/`recipes`, and `tmdb` (which reads `TMDB_API_KEY`) — or a module that exports a `SourceAdapter` as its default export or as `source`. A path is imported by URL and Node strips types, so a project-local `.ts` adapter works.
