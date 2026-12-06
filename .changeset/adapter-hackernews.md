---
"@swipeline/adapter-hackernews": minor
---

New `@swipeline/adapter-hackernews`: Hacker News stories from the Algolia search API as cards, with author, points, comment count and either the linked article or the item's own discussion page. It pages from zero, which is why its cursor is a page number rather than an offset, and a story with no external link keeps `news.ycombinator.com/item?id=…` instead of being dropped.
