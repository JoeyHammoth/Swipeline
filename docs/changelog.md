# Changelog

Release notes are generated from [Changesets](https://github.com/changesets/changesets)
and published with each GitHub Release and npm version.

## How a change becomes a release note

1. A contributor runs `pnpm changeset` and writes one or two sentences a consumer
   can act on.
2. CI fails a PR that changes a package without a changeset (docs- and CI-only PRs
   are exempt).
3. On `main`, the Changesets action opens a **"Version Packages"** PR with version
   bumps and changelogs.
4. Merging that PR publishes with provenance and creates the releases.

## Reading a release note

Each entry names the package, the version bump and the user-visible effect:

```md
## @swipeline/store-indexeddb

### Minor Changes

- Breaking: `compareEvents` is no longer re-exported from this package. Import it
  from `@swipeline/core` instead.
```

## Pre-1.0 policy

Before 1.0, a minor version may include breaking changes. They are marked clearly
in the changeset and the release note, with a migration note. After 1.0, breaking
changes require a major and at least one minor release of deprecation warnings.
The normative version of this, with the full list of what counts as breaking, is
[Stability and deprecation policy](/reference/stability);
[Upgrading](/guides/upgrading) is the per-version list of changes to make.

## Releases

| Version | Notes |
|---|---|
| 0.4.1 | [A palette that passes, and the deck running in CI](/releases/0.4.1) |
| 0.4.0 | [Vue, Svelte and React Native bindings](/releases/0.4.0) |
| 0.3.0 | [Server, CLI and the M3 surface](/releases/0.3.0) |

Nothing is on npm yet: the first publish is blocked on the npm `@swipeline`
organisation and an `NPM_TOKEN` secret — the release preflight names whichever is
missing — so these versions exist in the repository and not in a registry.
