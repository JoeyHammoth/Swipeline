# @swipeline/adapter-arxiv

arXiv Atom entries as paper `Card`s: title, authors, abstract, categories,
publication date and the abstract page.

```ts
import { createArxivAdapter } from '@swipeline/adapter-arxiv'

const source = createArxivAdapter({ categories: ['cs.LG', 'cs.CL'], limit: 50 })
```

Without a query the configured categories are OR-ed (`cat:cs.LG OR cat:cs.CL`);
with one, the text is passed through as an arXiv search expression.

The adapter declares a `category` filter, which composes with the query by AND —
`filters: { category: 'cs.IR' }` and `query: 'privacy'` send
`cat:cs.IR AND privacy`. The HTTP routes carry it as `?filters={"category":"cs.IR"}`
and refuse a value outside the published taxonomy with a 400, so a typo does not
read as an empty result. Pagination is an offset (`start`). The parser handles the subset of Atom arXiv returns and is
exported as `parseArxivFeed` for fixture tests.

arXiv asks API clients to make no more than one request every three seconds and
to identify themselves. Keep `limit` modest, cache pages and credit arXiv.
