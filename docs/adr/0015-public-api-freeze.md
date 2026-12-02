# 0015: Three promise levels, and a frozen public surface

**Status:** accepted — surface frozen 2026-12-03

Every export carries one of three promises: **contract** (named in
[the contracts](/architecture/contracts) or taught by a guide — covered by the
deprecation policy from 1.0), **supported** (types, option objects and helpers that
make a contract usable — same stability, no RFC needed unless a change breaks
compatibility), or **internal** (exported for tests, fixtures, the CLI's own
dispatcher or the scaffolder's data — may change in any release without notice).

Without the split, a symbol that leaked into `export` is as public as
`createEngine`, and the 1.0 freeze either freezes everything or nothing. With it,
[the surface page](/reference/api-surface) can state the promise for each of the
263 exports, and a new export has to be classified in the PR that adds it rather
than inheriting the strongest promise by accident.

## What the freeze settled

Classifying 262 exports left five symbols that no level fit. Each was decided in
the same change that froze the surface:

| Symbol | Decision |
|---|---|
| Everything exported by `@swipeline/cli` | Internal. The CLI is a program; programmatic use is `@swipeline/server`. |
| `compareEvents` re-exported from `@swipeline/store-indexeddb` | Removed. Event ordering belongs to `@swipeline/core`, which keeps it supported. The bare re-export was never in the generated reference, which is how it went unnoticed; that blind spot is now fixed and tested, and closing it recovered `normalizeVector` in `@swipeline/vector`. |
| `runBenchmark` in `@swipeline/bench` | Internal. CI and `swipeline bench` call it; an app does not. |
| `parseArxivFeed` in `@swipeline/adapter-arxiv` | Internal, kept in place. A test-only entry point would cost more than the leak. |
| `createUlid`, `isUlid`, `ULID_PATTERN`, `compareEvents` in `core` | Supported. They are the vocabulary of a store author, not part of `DeckStore`. |

Because the levels are promises rather than descriptions, the freeze needed a
policy to point at: [Stability and deprecation policy](/reference/stability) says
what a bump carries, what counts as breaking, and how a symbol is retired. The
roadmap's M5 line was split so the policy and the freeze could close separately
from the security review, which has not run.
