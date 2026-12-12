# Contributing

Full policy: [`CONTRIBUTING.md`](https://github.com/JoeyHammoth/Swipeline/blob/main/CONTRIBUTING.md). The docs site has the short version at [Contributing](https://joeyhammoth.github.io/Swipeline/contributing/).

## Setup

```bash
git clone https://github.com/JoeyHammoth/Swipeline.git
cd Swipeline
corepack enable
pnpm install && pnpm build && pnpm test
```

Node 24 or newer; pnpm 12 is pinned by `packageManager`. Biome lints and formats. `tsc` typechecks in strict mode.

## Ground rules

- Sign off commits (`git commit -s`). The project uses the DCO, not a CLA.
- One change per pull request. Squash merges keep `main` linear.
- Add a changeset for every user-facing change.
- Schema or public API changes start as an [RFC](https://joeyhammoth.github.io/Swipeline/contributing/rfcs).
- No framework imports outside binding packages. `pnpm check:boundaries` enforces it.
- Accessibility is not optional: buttons, a keyboard path and reduced motion for every deck.

## Where to start

| Kind | Start with |
|---|---|
| New adapter | [Write a source adapter](https://joeyhammoth.github.io/Swipeline/guides/write-an-adapter) |
| Card templates | [Custom card templates](https://joeyhammoth.github.io/Swipeline/guides/custom-card-template) |
| Docs | Any page with a stale or missing section |
| Ranking | [Write a rank stage](https://joeyhammoth.github.io/Swipeline/guides/write-a-rank-stage) |
| Bindings | [Write a UI binding](https://joeyhammoth.github.io/Swipeline/guides/write-a-binding) |

Issues labelled `good first issue` are scoped to finish in a day, with the files to touch named in the issue.

## Review

CI must be green: lint, typecheck, tests, build, publint, boundaries, licences, one copy of `svelte` and `vite`, DCO, CodeQL and dependency review. One maintainer approval follows. The pull request template asks for evidence and merge risk; filling it in shortens review.
