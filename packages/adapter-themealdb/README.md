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

The adapter declares a `category` filter. A category with no query uses
`filter.php`, whose rows are the short form (name, photo, id); a category beside a
query stays on `search.php` and is applied to the full rows it returns, so the
cards keep their cuisine, tags and instructions. Attribution to
TheMealDB is required; see
[TheMealDB](https://www.themealdb.com/api.php) for terms.
