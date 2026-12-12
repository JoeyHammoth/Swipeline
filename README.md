<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/brand/banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/public/brand/banner-light.svg">
    <img alt="Swipeline: from any source to a ranked deck" src="docs/public/brand/banner-light.svg" width="100%">
  </picture>
</p>

# Swipeline

Swipeline is a TypeScript toolkit for building local-first, swipeable recommendation decks from any data source. Connect an HTTP/JSON API or a source adapter, rank the cards in process, and keep a portable event history on the device.

> [!IMPORTANT]
> Swipeline is alpha software and is not published to npm. The 31 workspace packages build at `0.4.1` from this repository. The quick start below runs the docs playground from source. The [roadmap](docs/roadmap.md) is the status of record.

<!-- BADGES:START -->
[![CI](https://img.shields.io/github/actions/workflow/status/JoeyHammoth/Swipeline/ci.yml?branch=main&style=flat-square&labelColor=0f1020&label=CI)](https://github.com/JoeyHammoth/Swipeline/actions/workflows/ci.yml)
[![Documentation](https://img.shields.io/badge/docs-online-7a6bff?style=flat-square&labelColor=0f1020)](https://joeyhammoth.github.io/Swipeline/)
[![Licence](https://img.shields.io/github/license/JoeyHammoth/Swipeline?style=flat-square&labelColor=0f1020)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&labelColor=0f1020)](https://www.typescriptlang.org/)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/JoeyHammoth/Swipeline/badge)](https://securityscorecards.dev/viewer/?uri=github.com/JoeyHammoth/Swipeline)
<!-- BADGES:END -->

[Documentation](https://joeyhammoth.github.io/Swipeline/) · [Playground](https://joeyhammoth.github.io/Swipeline/playground) · [Roadmap](docs/roadmap.md) · [Discussions](https://github.com/JoeyHammoth/Swipeline/discussions)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/brand/screenshots/playground-dark.png">
    <img alt="The docs playground after three swipes: a book card with tags, facts and a why-this-card line, the four swipe buttons below it, and a taste panel listing the tags the swipes have lifted" src="docs/public/brand/screenshots/playground-light.png" width="720">
  </picture>
</p>

## What you get

| | |
|---|---|
| **One deck contract** | Source, store, ranker and UI sit behind small TypeScript interfaces. Use one package, a few, or all of them. |
| **Local-first by default** | The default setup keeps cards, events and profiles on the device. There are no Swipeline servers and no telemetry. Export and erase are APIs, not promises. |
| **Any source** | Declarative mappings cover most REST and JSON APIs. A typed adapter covers the rest, with pagination, attribution and rate limits in the contract. |
| **Ranking you can measure** | A synthetic-user benchmark ships with the repository, so a ranking change is a number in CI rather than an opinion. |
| **Accessible by construction** | Every action has a button and a keyboard path. Live announcements and reduced-motion support are part of a binding's definition of done. |
| **Framework-agnostic, enforced** | One `DeckStore` contract, a vanilla gesture module, a Web Component reference binding, and CI that fails on framework imports outside binding packages. |

Swipe UI libraries stop at gestures and callbacks. Recommender engines assume a server and know nothing about swipe events. Swipeline supplies the missing middle: a card schema, source adapters, swipe semantics such as undo, dwell and later, ranking built for one-card-at-a-time decks, and a binding contract a framework can satisfy.

## Quick start

The repository is not on npm yet, so the quickest working deck is the playground in the docs site. You need Node.js 24 or newer and pnpm 12, which `corepack` reads from `packageManager`.

1. Clone the repository and enable the pinned package manager.

   ```bash
   git clone https://github.com/JoeyHammoth/Swipeline.git
   cd Swipeline
   corepack enable
   ```

2. Install the workspace and build the packages.

   ```bash
   pnpm install
   pnpm build
   ```

3. Start the docs site and open the playground.

   ```bash
   pnpm docs:dev
   ```

   VitePress prints `Local: http://localhost:5173/Swipeline/`. Open [http://localhost:5173/Swipeline/playground](http://localhost:5173/Swipeline/playground) to swipe a deck loaded from Open Library. Stop the server with <kbd>Ctrl</kbd>+<kbd>C</kbd>.

Next: [choose a tier](docs/getting-started/choose-your-tier.md) for your app, or read the [quickstart guide](https://joeyhammoth.github.io/Swipeline/getting-started/quickstart).

## Shape of a deck

This is the API the first published release targets. The same deck config is consumed by every binding.

```ts
// deck.config.ts
import { defineDeck } from '@swipeline/core'
import { httpJson } from '@swipeline/adapter-http-json'
import { indexedDbStore } from '@swipeline/store-indexeddb'

export const books = defineDeck({
  id: 'books',
  source: httpJson({
    id: 'openlibrary',
    url: 'https://openlibrary.org/search.json?q={query}&limit=50&page={page}',
    pagination: { mode: 'page', param: 'page' },
    itemsPath: 'docs',
    map: { id: 'key', title: 'title', subtitle: 'author_name[0]', tags: 'subject[:8]' },
    attribution: { text: 'Data from Open Library', url: 'https://openlibrary.org' },
  }),
  store: indexedDbStore({ name: 'swipeline' }),
})
```

The engine is headless. A binding subscribes to the store and renders the snapshot.

```ts
import { createEngine } from '@swipeline/core'

const engine = createEngine({ ...books, events: stores.events })
engine.subscribe(() => render(engine.getSnapshot()))

const [current] = engine.getSnapshot().cards
if (current) engine.dispatch({ type: 'swipe', action: 'like', cardId: current.id })
```

## How it works

```mermaid
flowchart LR
  A[Any source<br/>HTTP, adapter, database] --> B[Normalizer<br/>Card schema]
  B --> R[Ranker pipeline]
  H[(Event log)] -->|derives| P[Profiles]
  P --> R
  R --> D[Deck engine<br/>headless store]
  D --> U[UI bindings]
  U -->|SwipeEvent| H
  H --> S[Webhook and export sinks]
```

The append-only event log is the source of truth. Profiles are derived, so they rebuild from the log. The engine exposes `getSnapshot`, `subscribe` and `dispatch`; it imports no UI framework, and `pnpm check:boundaries` fails the build if one appears outside a binding package.

Read [the architecture overview](docs/architecture/overview.md) and [the contracts](docs/architecture/contracts.md), or the longer [design and implementation plan](docs/swipeline-design-and-implementation-plan.md).

## Choose your tier

| Tier | You install | You get | Backend |
|---|---|---|---|
| **1. Embed** | `@swipeline/core` + a UI binding + a store | A personalised swipe deck inside your app, with local history | None |
| **2. Serve** | Tier 1 + `@swipeline/server` | Multi-device sync, shared decks, webhooks, server-side ranking | Node, Bun or an edge runtime, with SQLite or Postgres |
| **3. Integrate** | `@swipeline/core` (headless) + sinks | The engine and event stream inside your own UI and database | Yours |

## How it compares

| | Swipe UI library | Recommender engine, for example Gorse | Swipeline |
|---|---|---|---|
| Gestures and card UI | Yes | No | Yes |
| Declarative source adapters | No | Model and item setup required | Yes |
| Swipe semantics: undo, dwell, later | No | No | Yes |
| Ranking with cold start and exploration | No | Yes, with infrastructure | Yes, in process and optional |
| Local-first default | Varies | No | Yes |
| Measured quality in CI | No | Not by default | Yes |

A recommender engine is a complement, not a competitor: an `external` rank stage can call one. See [the landscape notes](docs/landscape.md) for the honest comparison.

## Compatibility

| Requirement | Supported |
|---|---|
| Node.js | 24 or newer, as declared in `engines` |
| pnpm | 12, pinned by `packageManager` |
| TypeScript | Strict mode, used across the workspace |
| Browser bindings | Web Component, React, Vue and Svelte |
| Native binding | React Native |

## Repository map

| Path | What lives there |
|---|---|
| `packages/core` | Card, event and profile schemas, config and the deck engine |
| `packages/` | 31 workspace packages: core, rank, embed, vector, eight stores, gestures, cards, theme, i18n, five bindings, bench, sinks, server, CLI, templates and eight adapters |
| `docs/` | VitePress documentation site, ADRs, research notes and the design plan |
| `docs/wiki/` | Source for the GitHub wiki, published by `wiki-sync.yml` |
| `examples/` | Runnable demos that share one deck config across frameworks |
| `adapters/` | Pointer to the first-party source adapters in `packages/adapter-*` |
| `registry/` | Community adapter index rendered by the docs site |
| `rfcs/` | Design proposals for schema and API changes |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Commits carry a Developer Certificate of Origin sign-off (`git commit -s`); there is no CLA. Security reports go through [SECURITY.md](SECURITY.md), never a public issue. Governance is in [GOVERNANCE.md](GOVERNANCE.md).

For a first change, browse [`good first issue`](https://github.com/JoeyHammoth/Swipeline/issues?q=is%3Aopen+label%3A%22good+first+issue%22), or write a source adapter, a card template, a rank stage or a docs fix.

## Support

Questions and design discussion belong in [GitHub Discussions](https://github.com/JoeyHammoth/Swipeline/discussions). Reproducible bugs go to [GitHub Issues](https://github.com/JoeyHammoth/Swipeline/issues). Report security problems privately through [SECURITY.md](SECURITY.md).

## Credits

The banner, hero, logo and social preview are authored for Swipeline. The interface icons are derived from [Lucide](https://lucide.dev) under the ISC licence. Sources and licence text are recorded in [`docs/public/brand/ATTRIBUTION.md`](docs/public/brand/ATTRIBUTION.md).

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Documentation prose is CC BY 4.0. The Apache licence grants no trademark rights; see [TRADEMARKS.md](TRADEMARKS.md).

Project vocabulary is defined in [GLOSSARY.md](GLOSSARY.md). If a term here does not match the glossary, the glossary wins.
