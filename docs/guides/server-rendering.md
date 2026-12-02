# Server rendering and hydration

A deck is interactive, but it does not have to be client-only. The engine does no
work at import time, and the store contract has a server snapshot, so a deck can
render on the server and take over in the browser.

## What the engine guarantees

- **Nothing runs at import.** `createEngine` starts idle; there is no module-level
  fetch, no timer, no `window` access.
- **`getServerSnapshot()` exists on every store** and returns the same immutable
  shape as `getSnapshot()`. It is what makes `useSyncExternalStore` legal in a
  React server render.
- **One object per version.** The snapshot is replaced, never mutated, so equality
  checks are cheap and hydration does not see a half-updated deck.

## React

The binding is `useSyncExternalStore(store.subscribe, store.getSnapshot,
store.getServerSnapshot)`, which is the whole reason the third method is part of
the contract. Two consequences:

```tsx
'use client'

import { createEngine } from '@swipeline/core'
import { SwipeDeck } from '@swipeline/react'
import { books } from './deck.config'

// A module-level engine is reused across renders; the deck refills on the client.
const engine = createEngine(books)

export function Deck() {
  return <SwipeDeck store={engine} label="Book deck" />
}
```

- **`'use client'` in Next.js.** The deck subscribes to a live store, so the
  component that renders it must be a client component. `deck.config.ts` itself is
  plain data and can be imported from either side.
- **The server snapshot is the empty deck.** Server markup is the shell — region,
  label, controls — with no cards, because the engine has not fetched anything.
  Render your own reserved-height wrapper around it, or the first client paint will
  shift the page when cards arrive.
- **Refill after hydration.** `engine.dispatch({ type: 'refill' })` in an effect,
  not during render: a fetch started during render runs twice under StrictMode and
  cannot be awaited by the server anyway.

`packages/react/test/ssr.test.tsx` is the smoke test: it calls `renderToString` in
Node with no DOM and asserts the region and its accessible name. Copy it for a new
binding — it fails fast on any accidental `document` or `window` access.

## Other bindings

- **Web Component.** Importing `@swipeline/element` on the server is safe:
  `defineSwipeDeck` returns early when `customElements` is undefined, and the
  element upgrades on the client.
- **Vue and Svelte.** Neither has a server-snapshot hook or an SSR test in this
  repository, so treat server rendering as untested rather than unsupported: the
  deck renders from whatever the engine holds when the render runs, and no run in
  CI covers hydration for them. The [binding status](/reference/binding-status)
  table records exactly this.
- **React Native.** No server render; the binding targets a device.

## What is not covered

Hydration equality — comparing a hydrated tree against the server markup — is not
tested for any binding, and neither is a deck that server-renders cards. If you
need cards in the first paint, prefetch on the server and pass the engine in
already refilled, then test the resulting markup yourself; that path has no
conformance coverage today.
