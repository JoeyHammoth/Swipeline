# API surface and promises

Every symbol in [the API reference](/reference/api) carries one of three
promises. The levels are decided in [ADR-0015](/adr/0015-public-api-freeze);
this page is the current classification, and the review that produced it.

| Level | Promise |
|---|---|
| **Contract** | Named in [the contracts](/architecture/contracts) or taught by a guide as how to use the package. Covered by [the stability policy](/reference/stability); a change needs an RFC and a `breaking` label. |
| **Supported** | Types, option objects, errors and helpers that make a contract usable. Same stability; a change needs a changeset and, if it breaks compatibility, a `breaking` label — not an RFC. |
| **Internal** | Exported for tests, fixtures, the CLI's dispatcher or the scaffolder's data. May change in any release without notice. Not taught anywhere. |
| **Decision** | Fits none of the above, or a consumer would plausibly reach for it. Listed under [Decisions](#recorded-decisions); it stays unresolved until one is recorded. |

## How a symbol gets classified

1. Named in [the contracts](/architecture/contracts): **contract**.
2. Taught by a quickstart, guide or package README as the way to use the
   package: **contract** for the entry point, **supported** for the types and
   helpers that make it usable.
3. A parameter, return type or thrown error of a contract or supported symbol:
   **supported**.
4. Reachable only from tests, fixtures, the CLI's own dispatcher, the benchmark
   harness or the scaffolder's data: **internal**.
5. Anything else: **decision**, with a line saying what has to be decided.

A new export is classified in the same pull request that adds it. Adding one is
not a breaking change, but leaving it unclassified is what this page exists to
prevent.

## Classification

Thirty-four packages, 287 exports. Each row gives the default level for the package and
the symbols that differ from it.

| Package | Default | Exceptions |
|---|---|---|
| `@swipeline/core` | contract | `Engine`, `MemoryEventStore`, `createUlid`, `isUlid`, `ULID_PATTERN`, `compareEvents`, `RebuildProfileOptions`: supported |
| `@swipeline/gestures` | supported | `computeSwipeIntent`, `createGestureController`, `actionButtons`: contract |
| `@swipeline/rank` | supported | `RankStage`, `RankContext`, `Candidate`, `pipeline`, `defaultPipeline`, `explain`, `hardFilters`, `seenFilter`, `popularityRecency`, `tagAffinity`, `prefVector`, `epsilonRandom`, `mmr`, `thompson`: contract |
| `@swipeline/theme` | supported | `TOKEN_NAMES`, `TokenName`, `Theme`, `lightTheme`, `darkTheme`, `mergeTheme`, `themeCss`: contract |
| `@swipeline/vector` | supported | `VectorIndex`, `VectorEntry`, `VectorMatch`, `SqliteVecDriver`, `memoryVectorIndex`, `sqliteVecIndex`: contract |
| `@swipeline/i18n` | supported | `createTranslator`, `en`, `Messages`, `Translator`: contract |
| `@swipeline/cards` | supported | `CARD_TEMPLATES`, `CardTemplate`, `cardView`, `stackedCards`, `CardRenderContext`, `CardLayer`: contract |
| `@swipeline/embed` | supported | `Embedder`, `openAiCompatibleEmbedder`, `transformersEmbedder`: contract |
| `@swipeline/sinks` | supported | `consoleSink`, `jsonlFileSink`, `webhookSink`, `verifyWebhookSignature`: contract |
| `@swipeline/server` | contract | `RunningServer`, `createRequestBudget`, `isLoopbackHost`, `RequestBudget`, `RequestBudgetOptions`, `BudgetDecision`, `DEFAULT_BUDGET_CAPACITY`, `DEFAULT_BUDGET_REFILL_PER_SECOND`, `DEFAULT_BUDGET_MAX_KEYS`: supported |
| `@swipeline/store-remote` | supported | `createOutbox`, `httpEventStore`, `CursorStore`, `Outbox`: contract |
| `@swipeline/store-memory` | supported | `createMemoryStores`: contract |
| `@swipeline/store-sqlite` | supported | `createSqliteStores`: contract |
| `@swipeline/store-indexeddb` | supported | `createIndexedDbStores`: contract |
| `@swipeline/store-postgres` | supported | `createPostgresStores`, `PostgresClient`: contract |
| `@swipeline/adapter-http-json` | supported | `createHttpJsonAdapter`, `httpJson`: contract |
| `@swipeline/adapter-openlibrary` | supported | `createOpenLibraryAdapter`: contract |
| `@swipeline/adapter-themealdb` | supported | `createTheMealDbAdapter`: contract |
| `@swipeline/adapter-tmdb` | supported | `createTmdbAdapter`: contract |
| `@swipeline/adapter-arxiv` | supported | `createArxivAdapter`: contract; `parseArxivFeed`: internal |
| `@swipeline/adapter-hackernews` | supported | `createHackerNewsAdapter`: contract |
| `@swipeline/adapter-gutendex` | supported | `createGutendexAdapter`: contract |
| `@swipeline/adapter-musicbrainz` | supported | `createMusicBrainzAdapter`: contract |
| `@swipeline/adapter-openbrewerydb` | supported | `createOpenBreweryDbAdapter`: contract |
| `@swipeline/adapter-testkit` | supported | `assertAdapterConformance`: contract |
| `@swipeline/binding-testkit` | supported | `assertBindingConformance`, `BindingFixture`, `BindingHandle`: contract |
| `@swipeline/react` | contract | — |
| `@swipeline/react-native` | supported | `SwipeDeck`, `SwipeDeckProps`, `useDeck`: contract |
| `@swipeline/element` | contract | — |
| `@swipeline/vue` | contract | — |
| `@swipeline/svelte` | contract | — |
| `@swipeline/bench` | supported | `runBenchmark`: internal |
| `@swipeline/cli` | internal | — |
| `create-swipeline` | supported | `TEMPLATES`: internal |

## What the review changed

- **The generated reference was incomplete.** `pnpm api:docs` missed every
  `export async function` — so the IndexedDB and Postgres store factories,
  `runBenchmark`, `scaffold`, the CLI's `run` and `validateHistoryFile` were real
  exports nobody could look up — and it could not see the Svelte component,
  which is a compiled default export. It also documented `deck` for
  `create-swipeline`, a symbol that exists only inside a template literal in that
  package's source. All three are fixed in `scripts/api-reference.mjs`, and the
  reference gained eight symbols while losing the phantom one. A fourth gap —
  `export { local as name }` with no specifier — was closed after the freeze and
  recovered `normalizeVector` from `@swipeline/vector` (see
  [Recorded decisions](#recorded-decisions)).
- **The classification itself.** This page is the result: 287 exports, one level
  each, with the 92 that are not the package default listed above. The eight
  `@swipeline/server` budget symbols arrived with the SEC-02 fix and are
  classified here in the same change, as the rule above requires.

## Recorded decisions

The review left five choices that the three levels did not settle. Each is
resolved here, as of 2026-12-03; the code or the docs were changed to match in the
same pull request.

- **`@swipeline/cli` is a program, not a library — all ten exports stay
  internal.** A consumer embedding the server uses `@swipeline/server`; the CLI's
  `run`, `CliDeps`, `parseServeOptions`, `USAGE` and validators exist so the
  command can be tested. There is no supported programmatic CLI entry point, and
  the [CLI page](/reference/cli) now says so instead of claiming the opposite. If
  embedding is ever wanted, it gets its own documented entry point — it does not
  arrive by promoting these.
- **`compareEvents` is no longer re-exported from
  `@swipeline/store-indexeddb` — removed.** It is a `@swipeline/core` helper with
  nothing to do with IndexedDB, and no package or example imported it from the
  store. It stays supported in `core`, where event ordering belongs. Removing it
  changed no row in the generated reference at the time, because a bare
  `export { x }` was invisible to the generator. That gap is closed: the
  generator now resolves bare exports against the file's own declarations and
  imports, with regression tests, and closing it immediately surfaced a second
  symbol nobody had looked up — `normalizeVector` from `@swipeline/vector`,
  supported like the rest of that package.
- **`runBenchmark` is internal.** `@swipeline/bench` exists so CI and
  `swipeline bench` can measure the default pipeline; the types are supported
  because a report is data a consumer may type, but an app calling the benchmark
  inside its own request path is not a use we support or would keep stable.
- **`parseArxivFeed` stays where it is and is internal.** Moving it behind a
  test-only entry point would buy a second package entry point and a build change
  for a function whose only consumer is the adapter's own fixtures. Calling it
  internal is the honest label; it is not taught anywhere and may change with the
  feed format.
- **`@swipeline/core`'s ULID helpers stay supported.** `createUlid`, `isUlid`,
  `ULID_PATTERN` and `compareEvents` are the vocabulary of anyone writing a store,
  which is a documented extension point. They are not the `DeckStore` contract,
  so they do not need an RFC — a changeset, and the compatibility rules in the
  table above, are the right weight.

## Freeze status

**Frozen on 2026-12-03.** The table above is the surface: a contract or supported
symbol changes only under [the stability policy](/reference/stability), and
anything absent from it is internal. The freeze is what makes the policy
answerable — before it, any accidental export was as public as `createEngine`.

Four things keep it from drifting: `pnpm api:docs` fails CI when the generated
reference and the source disagree, `pnpm api:surface` fails it when a package has
no row here or the counts above disagree with the tree, a new export is classified
in the pull request that adds it, and the removal of an internal shortcut is a
changeset rather than a silent edit.
