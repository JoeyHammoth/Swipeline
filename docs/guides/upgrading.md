# Upgrading

What needs a code change when you move between Swipeline versions. The promise
behind the version number is in
[Stability and deprecation policy](/reference/stability); this page is the list of
changes that actually break something.

## 0.x to 1.0

Nothing is on npm yet, so "upgrading" today means moving a checkout — or a
tarball, or a workspace link — from one 0.x state to the next. The table is every
source-incompatible change recorded in the 0.x release notes; anything not in it
still compiles.

| Change | Landed | What to do |
|---|---|---|
| Placeholder versions `0.0.0` | before 0.3.0 | Nothing: no published version ever carried `0.0.0`. |
| The element's `set offline` command became `setOffline` on the store | 0.3.0 | Send `{ type: 'setOffline', offline }` through `dispatch`, as in [the contracts](/architecture/contracts). |
| Theme tokens moved to `--swl-color-*`, `--swl-space-*`, `--swl-motion-*` | 0.3.0 | Rename overrides. The old `--swl-accent`, `--swl-radius`, `--swl-gap` and `--swl-duration` still work as fallbacks, so nothing breaks immediately; see [Theming](/reference/theming). |
| One version for all packages | 0.4.0 | Pin a single `@swipeline/*` version instead of a matrix of ranges. |
| `compareEvents` is no longer re-exported from `@swipeline/store-indexeddb` | next minor | Import it from `@swipeline/core`, which owns event ordering: `import { compareEvents } from '@swipeline/core'`. |
| `create-swipeline` scaffolds `^0.4.1` | 0.4.1 | Regenerate through `npm create swipeline@latest` after 1.0 to pick up `^1.0.0`. |

Two things did not break and are worth knowing, because they look like they could
have:

- **The card and event schemas are unchanged.** `schemaVersion` is still `1`, and
  an event log exported by any 0.x version imports into this one.
- **The eight store commands are unchanged.** `swipe`, `undo`, `refill`,
  `setQuery`, `setFilters`, `retry`, `setDragging` and `setOffline` are the same
  names and payloads they were at 0.3.0.

## Checking an upgrade

```bash
pnpm up            # or your package manager; the fixed group keeps versions aligned
pnpm typecheck     # the types are the contract, so this is the first test
pnpm test
swipeline doctor   # Node version, fetch, and the schema version of a database
```

If `doctor` reports an unsupported runtime, the fix is Node `>=24`: that floor is
declared in every package and only moves in a major.

## After 1.0

From 1.0, a removal arrives at least one minor after its deprecation and only in a
major, so every entry here will name the version that deprecated it. Until then
this page has nothing to add.
