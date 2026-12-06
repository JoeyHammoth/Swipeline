# Quickstart

**Target: a working deck in under ten minutes on a clean machine.** That is goal
G1 in the design plan. Until the published template exists, the measurable half is
the contributor setup below: on 2026-11-26 a clean tree copy with a fresh pnpm
store installed, built and tested in **4m 16s** (install 3m 46s, build 22s, test
8s; Node 24.22.3, pnpm 12.23.0, 206 tests). Install dominates and is
network-bound — the same steps take well under a minute against a warm store, so
treat the figure as the pessimistic case. The `quickstart` job that times this on
every run over the published packages is not wired yet.

::: warning Not installable yet
The scaffolder and its five templates exist at `0.4.1`, but no package is in a
registry, so `npm create swipeline@latest` cannot resolve. What you *can* do today
is the [contributor setup](#contributor-setup) below, or scaffold from a checkout:
`pnpm --filter create-swipeline build && node packages/create-swipeline/dist/cli.js
my-deck --template books`.
:::

## The v0.1 flow

```bash
npm create swipeline@latest my-deck -- --template books
cd my-deck
npm install
npm run dev
```

You get a React app with:

- a `deck.config.ts` that maps Open Library search results into `Card`s,
- an IndexedDB store, so swipes survive a reload,
- the default ranking pipeline,
- accessible buttons and arrow-key shortcuts.

Open `http://localhost:5173`. Every file is meant to be edited: the config is the
product.

## Add it to an existing app

```bash
npm install @swipeline/core @swipeline/adapter-http-json @swipeline/react @swipeline/store-indexeddb
```

```tsx
import { createEngine } from '@swipeline/core'
import { SwipeDeck } from '@swipeline/react'
import '@swipeline/react/styles.css'
import { createIndexedDbStores } from '@swipeline/store-indexeddb'
import { books } from './deck.config'

const stores = await createIndexedDbStores({ name: 'swipeline-books' })
const engine = createEngine({ ...books, events: stores.events })
engine.dispatch({ type: 'refill' })

export default function App() {
  return <SwipeDeck store={engine} label="Book deck" />
}
```

See [Add to an existing app](/getting-started/add-to-existing-app) for custom
cards, ranking and consent controls.

## Contributor setup

The repository is a pnpm workspace. Node 24 or newer is required.

```bash
git clone https://github.com/JoeyHammoth/Swipeline.git
cd Swipeline
corepack enable            # installs the pinned pnpm
pnpm install
pnpm build
pnpm test
pnpm docs:dev              # this site, locally
```

Checks that must pass before a pull request:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm check:boundaries      # no framework imports outside bindings
pnpm licenses:check
pnpm e2e                   # binding/example changes; install Chromium once
```

## Run the examples

Four decks run with no setup. Three share one deck config; the fourth is the
declarative route — a URL template and a field map with no adapter package:

```bash
pnpm --filter ./examples/books-react dev      # Open Library + IndexedDB
pnpm --filter ./examples/recipes-react dev    # TheMealDB + memory store
pnpm --filter ./examples/papers-html dev      # arXiv + the <swipe-deck> element
pnpm --filter ./examples/breweries-html dev   # Open Brewery DB, declarative config
```

They resolve workspace packages from source, so `pnpm build` is not required
first. `papers-html` and `breweries-html` have no framework dependency at all.

## What to read next

1. [Cards and adapters](/concepts/cards-and-adapters) — the data model you will
   spend most of your time with.
2. [Events, profiles and history](/concepts/events-and-profiles) — why the log is
   the source of truth.
3. [Ranking](/concepts/ranking) — what the default pipeline does and when to
   replace it.
