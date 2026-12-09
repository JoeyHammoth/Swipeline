# @swipeline/adapter-hackernews

Hacker News stories as `Card`s, through the Algolia search API: title, author,
points, comment count and either the linked article or the item's own discussion
page. No API key.

```ts
import { createHackerNewsAdapter } from '@swipeline/adapter-hackernews'

const source = createHackerNewsAdapter({ limit: 30, tags: 'story' })
```

Pagination is by page (`offset` in the core contract), and this API pages from
**zero** — the cursor is the page number and it stops at `nbPages`. `tags`
defaults to `story`, which drops comments and polls; pass `story,show_hn` or an
empty string to widen it.

A story with no external link is not dropped: Ask HN and similar keep
`https://news.ycombinator.com/item?id=…` as the card URL, because the discussion
is the content. Rows without an `objectID` or a title return `null` and are
counted as dropped.

Attribution is required: name Algolia for Hacker News and link the item page. The
API is rate limited per client and is meant to be cached rather than polled — see
[the API documentation](https://hn.algolia.com/api) and
[Hacker News's guidelines](https://news.ycombinator.com/newsguidelines.html).
