---
"@swipeline/cli": minor
---

`swipeline serve --cards <module>` mounts `@swipeline/server`'s `/cards` route for a module that exports a `SourceAdapter` (as the default export or as `source`), so the CLI can serve an adapter's cards without depending on any adapter itself. A path is imported by URL and Node strips types, so a project-local `.ts` adapter works.
