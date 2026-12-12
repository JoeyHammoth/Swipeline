# Architecture

Canonical page: [Architecture](https://joeyhammoth.github.io/Swipeline/concepts/architecture). Contracts: [Architecture contracts](https://joeyhammoth.github.io/Swipeline/architecture/contracts).

```text
bindings (element, react, react-native, vue, svelte)
  gestures (vanilla pointer and keyboard)
    core (DeckStore, outbox, undo)
      rank (stages and pipeline)
        data (adapters, stores, embed, vector, sinks)
          optional server (Hono, SQLite or Postgres)
```

Each layer depends only on the layers below it. `core` has one runtime dependency (Zod). UI frameworks appear only in binding packages, and `pnpm check:boundaries` fails CI when one appears elsewhere.

## Invariants

1. The append-only event log is the source of truth. Profiles are derived and rebuildable.
2. Card ids are `${sourceId}:${externalId}`. Event ids are ULIDs.
3. Append is idempotent by event id. Undo is a compensating event, not a deletion.
4. No import-time work. No `window` or `document` outside `gestures` and the binding packages.

## Data flow

A source adapter normalises records to `Card`. The store holds items and the event log. The ranker reads cards, derived profiles and an optional vector index, then returns an ordered deck. A binding renders the deck and dispatches `SwipeEvent`s. Sinks can forward the same events to a webhook or an export file.

The [design and implementation plan](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/swipeline-design-and-implementation-plan.md) explains the reasoning and the rejected alternatives.
