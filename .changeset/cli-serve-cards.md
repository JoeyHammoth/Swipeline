---
"@swipeline/cli": minor
---

`swipeline serve --cards <adapter|module>` mounts `@swipeline/server`'s `/cards` route. It takes a first-party adapter name — `arxiv`, `books`/`openlibrary`, `mealdb`/`recipes`, and `tmdb` (which reads `TMDB_API_KEY`) — or a module that exports a `SourceAdapter` as its default export or as `source`. A path is imported by URL and Node strips types, so a project-local `.ts` adapter works. Repeat `--cards` to serve several adapters from one process; each then answers on `/cards/<adapter id>`, and two that would share a path is reported before the server binds. Each adapter also answers a ranked deck at `/deck/<adapter id>/next`, which walks the adapter's cursor to fill `limit` and accepts `?query=`. `--cards-cache <seconds>` reuses a page for that long; `--cards-cache <adapter id>=<seconds>` gives one route its own window, and the flag repeats.
