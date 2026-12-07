# @swipeline/adapter-themealdb

TheMealDB search results as recipe `Card`s: image, category, cuisine, tags,
instructions and source link.

```ts
import { createTheMealDbAdapter } from '@swipeline/adapter-themealdb'

const source = createTheMealDbAdapter({ apiKey: '1' })
```

`apiKey: '1'` is the free development key. Apply for a production key before a
public launch and keep it server-side; the adapter also accepts a function so the
key can rotate without rebuilding the source.

There is no pagination: a search returns the full result set, so the adapter
declares `none`. A `null` meal list is treated as an empty deck.

The adapter declares `category` and `area` filters, each publishing the values
the API documents. With no query, one filter uses `filter.php` (whose rows are the
short form: name, photo, id) and two are two calls whose ids are intersected. A
filter beside a query stays on `search.php` and is applied to the full rows it
returns, so the cards keep their cuisine, tags and instructions. The HTTP routes
refuse a value outside the published set with a 400. The categories are the API's
complete list; the cuisines are a curated subset of the nearly two hundred areas
it publishes. `pnpm themealdb:values` checks both, and that every offered cuisine
still exists. Attribution to
TheMealDB is required; see
[TheMealDB](https://www.themealdb.com/api.php) for terms.
