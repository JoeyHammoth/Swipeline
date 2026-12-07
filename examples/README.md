# Examples

Runnable demos that share one deck config across frameworks.

| Example | Binding | Source | Store | Status |
|---|---|---|---|---|
| [`books-react`](./books-react) | React | Open Library | IndexedDB | Built (M1) |
| [`recipes-react`](./recipes-react) | React | TheMealDB | memory | Built (M1) |
| [`papers-html`](./papers-html) | `<swipe-deck>` | arXiv | memory | Built (M2) |
| [`movies-tmdb`](./movies-tmdb) | `<swipe-deck>` | TMDB via a server-side key | memory | Built (M2) |
| [`breweries-html`](./breweries-html) | `<swipe-deck>` | Open Brewery DB via `adapter-http-json` | IndexedDB | Built |
| [`conformance`](./conformance) | React + `<swipe-deck>` | fixture cards | memory | Test fixtures |
| `books-vue` | Vue | Open Library | IndexedDB | M4 |
| `books-svelte` | Svelte | Open Library | IndexedDB | M4 |
| `books-expo` | React Native / Expo | Open Library | AsyncStorage | M4 |

## Run one

```bash
pnpm install
pnpm --filter ./examples/books-react dev
```

Vite resolves the workspace packages from source (`examples/vite.shared.ts`), so
`pnpm build` is not a prerequisite and an edit in `packages/**` reloads the demo.
`pnpm examples:typecheck` and `pnpm examples:build` are the repo-wide checks, and
CI runs both.

`movies-tmdb` needs a key that stays on the server:

```bash
TMDB_API_KEY=your-v3-key pnpm --filter ./examples/movies-tmdb dev
```

Its route is `@swipeline/server`'s `cards` option, mounted by the dev and preview
servers, so the key never enters the browser bundle and a build serves the same
handler. Without `TMDB_API_KEY` the route answers 501 and the page shows its
error state.

`recipes-react` has category and cuisine pickers, both filled from the values the
TheMealDB adapter declares. Browsing one sends it to the API's filter endpoint,
two are intersected across two calls, and either beside a query is applied to the
full search rows. The chosen pair is kept in the page URL
(`?category=Seafood&area=Italian`), so a deck can be reloaded or shared.

`papers-html` uses the same shape without a key: arXiv sends no
`Access-Control-Allow-Origin`, so the route comes from `@swipeline/server`'s
`cards` option, which runs the adapter in Node and answers `/cards` with
normalized cards. The dev and preview servers both mount that one route, so
`pnpm build && pnpm preview` exercises the built app and nothing is reimplemented
for development. Its `/search.html` page shows the other half of the route: a
query is sent as `?query=`, the category picker sends the adapter's declared
filter as `?filters=`, and **More results** follows `nextCursor` with `?cursor=`.
The picker is filled from the adapter's published values, and the chosen one is
kept in the page URL (`?category=cs.IR`), so a filtered list can be shared or
reloaded. `/ranked.html` runs the same list against `/deck/arxiv/next`, which
ranks the adapter's pages and hands back its own cursor, so the deck route is
visible in a browser too.

`breweries-html` has no adapter package: [`shared/breweries.ts`](./shared/breweries.ts)
declares a URL template and a field map for Open Brewery DB through
`@swipeline/adapter-http-json`, including the four filters the API takes. The page's
form sends them as the API's own parameters, and the chosen ones are kept in the
address (`?by_city=Portland&by_type=micro`), so a filtered deck can be reloaded or
shared and Back returns to the deck before the pick. The values are free text
rather than a published list, so the form takes what the API takes.

## Browser conformance

`conformance` holds one fixture page per UI binding (`react.html`,
`element.html`). Each mounts its binding and exposes
`window.__swipelineConformance`, so Playwright can run the shared suite in
Chromium:

```bash
pnpm exec playwright install chromium   # once
pnpm e2e
```

`e2e.yml` runs this on binding-related pull requests, nightly and on demand. The
[status matrix](../docs/reference/binding-status.md) records the results.

## The rule that keeps the abstraction honest

**The deck config is shared, and a config change needed by only one framework is
a bug in the abstraction**, not a feature of that framework. Every adapter-backed deck is created
in [`shared/decks.ts`](./shared/decks.ts); the examples differ only in their
binding, source and store. `breweries-html` is the exception that proves the
point: its deck comes from [`shared/breweries.ts`](./shared/breweries.ts), a
declarative config with no adapter package behind it.

The same rule applies to colour. A custom card is painted on the binding's
surface, not on the example's page, so `pnpm examples:colours` fails when a card
style names a colour outside `var(--swl-color-…)` — pale text picked for a dark
page is invisible on a white card.

Examples are private workspace packages and are never published.
