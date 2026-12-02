# Write a store

A store is the deck's memory: the append-only event log, a cache of the cards it
has shown, and the profile derived from them. Six `@swipeline/store-*` packages
ship, and the seam is real — a second implementation is what keeps the interface
honest, so a new one is a welcome contribution.

## The three interfaces

All three live in `@swipeline/core` and are described in
[the contracts](/architecture/contracts).

```ts
interface EventStore {
  append(events: readonly SwipeEvent[]): Promise<void>
  query(q: EventQuery): Promise<readonly SwipeEvent[]>
  export(q: EventQuery): Promise<readonly SwipeEvent[]>
  erase(actor: string): Promise<number>
}

interface ItemStore {
  get(id: string): Promise<Card | undefined>
  put(cards: readonly Card[]): Promise<void>
  list(): Promise<readonly Card[]>
  delete(ids: readonly string[]): Promise<void>
  clear(): Promise<void>
}

interface ProfileStore {
  get(actor: string, deckId: string): Promise<Profile | undefined>
  put(profile: Profile): Promise<void>
  delete(actor: string, deckId: string): Promise<void>
}
```

`EventQuery` filters by `actor`, `deckId`, `cardId`, `since` (inclusive), `until`
(exclusive), `afterId` (a ULID cursor) and `limit`; the fields combine with AND.

## What the contract asks of you

- **`append` is idempotent by event id and atomic per call.** A retried sync, a
  duplicated outbox delivery or a reload mid-write must not double a swipe. Either
  every event in the batch lands or none does.
- **`query` returns ULID order.** The log is the source of truth and the engine
  replays it; out-of-order events produce a different profile and a different deck.
- **`export` is `query` for a portable file.** It backs `swipeline export`, so it
  must include everything the filter matches and nothing it does not.
- **`erase(actor)` returns how many events it removed** and removes that actor's
  derived profile with them. Erasure is a feature, not a cleanup: if a profile
  survives its events, the store has kept data the user asked it to delete.
- **Items upsert by id.** Cards are a cache — the same card seen twice is one row.
- **Profiles are derived.** The engine rebuilds and writes them; a store never
  invents one by hand.

## Run the conformance suite

`@swipeline/store-memory/conformance` is the spec, not a suggestion: it is the same
suite every shipped store runs.

```ts
// packages/store-mydb/test/conformance.test.ts
import { describeStoreConformance } from '@swipeline/store-memory/conformance'
import { createMyDbStores } from '../src/index.js'

describeStoreConformance('my-store', async () => {
  const stores = await createMyDbStores({ name: 'test' })
  return { ...stores, cleanup: () => stores.close() }
})
```

`store-memory` is a dev dependency for the suite only. For a browser store also run
it under jsdom with a fake implementation, as `store-indexeddb` does with
`fake-indexeddb`.

## Packaging rules

- **One package, one concern:** `@swipeline/store-<thing>`. One entry point and a
  `./package.json` subpath, Apache-2.0 with `LICENSE` and `NOTICE` in the published
  files, `engines.node >= 24`, and `publishConfig.provenance`.
- **No framework imports.** `pnpm check:boundaries` fails a store that reaches for
  React, Vue or Svelte; a store is engine-side code.
- **Version your own schema.** The IndexedDB store bumped its database to v2 to add
  an index, and `upgrade.test.ts` opens a v1 database and asserts the data survives.
  A store that changes its on-disk shape without that test will lose someone's
  history.
- **Say what durability you offer.** A README line — "survives reload", "process
  lifetime", "remote, with an outbox" — is the difference between a store a user
  can reason about and one they have to read.
- **Add a changeset** and classify the new exports on
  [the surface page](/reference/api-surface) in the same pull request.

## Read two implementations first

- `@swipeline/store-memory` is 200 lines of `Map` behind the async interface. Read
  it before writing anything: it is the smallest expression of the contract.
- `@swipeline/store-indexeddb` shows the parts that only appear in a real backend —
  a versioned schema, an upgrade path, and transactions that either commit or
  abort as a unit.
- `@swipeline/store-sqlite` and `@swipeline/store-postgres` are the server-side
  pair; `@swipeline/store-remote` is different in kind — it wraps another store
  with an outbox rather than persisting locally.
