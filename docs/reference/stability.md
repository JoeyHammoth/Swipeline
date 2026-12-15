# Stability and deprecation policy

What a version bump promises, what counts as a breaking change, and how a symbol
is retired. The promise carried by each export is on
[API surface and promises](/reference/api-surface); this page is the policy behind
it. The surface was frozen on 2026-12-03 under
[ADR-0015](/adr/0015-public-api-freeze).

## The three levels

| Level | Promise | A change needs |
|---|---|---|
| **Contract** | Named in [the contracts](/architecture/contracts) or taught by a guide as how to use the package. | An RFC and a major. |
| **Supported** | Types, option objects, errors and helpers that make a contract usable. Same stability. | A changeset, and a major if compatibility breaks. No RFC. |
| **Internal** | Exported for tests, fixtures, the CLI's dispatcher, the benchmark runner or the scaffolder's data. | Nothing. It may change in any release. |

Anything not listed on the surface page is internal by default. An export is not
made public by existing — only by being classified.

## Versions

Every package follows SemVer. All thirty-three `@swipeline/*` packages plus
`create-swipeline` are in one Changesets `fixed` group, so one release moves them
together: a version number is a workspace release stamp, not a claim that every
package gained something. Pin one version for the whole set.

| Bump | Carries |
|---|---|
| **patch** | Fixes that restore documented behaviour; internal changes; no new export. |
| **minor** | New exports, new optional options, deprecations. Before 1.0, a breaking change may also land in a minor. |
| **major** | After 1.0, the only place a breaking change may land. |

Current versions are `0.4.1` and nothing is on npm yet — the
[first publish runbook](/operations/first-publish) is what changes that. While the
project is on `0.x`, a minor may break: the changeset says so in its first line,
the release note repeats it under *Breaking changes*, and
[Upgrading](/guides/upgrading) gains a row. Once 1.0 ships, that escape hatch
closes.

## What counts as a breaking change

| Change | Breaking? |
|---|---|
| Removing or renaming a contract or supported export | Yes |
| Adding a required parameter or option | Yes |
| Removing an option, or rejecting a value that used to be accepted | Yes |
| Narrowing an accepted input type or a returned type | Yes |
| Widening an accepted input type | No |
| Changing an error's `code` or class, or throwing where a call did not | Yes |
| Adding a field to a schema published as `.strict()` | Yes — new data fails an old validator |
| Changing `schemaVersion`, or a storage layout, without a migration on the read path | Yes |
| Removing or renaming a `--swl-*` custom property | Yes — theme tokens are API |
| Changing a documented binding contract: element names, `data-*` hooks, ARIA roles, keyboard bindings, the conformance behaviours | Yes |
| Changing the default rank pipeline in a way that reorders what a deck shows | No for types, but a minor with benchmark numbers and a note — users notice |
| Removing a CLI command or flag, or changing an exit code's meaning | Yes |
| Raising the Node floor or dropping a browser the suite runs in | Yes, and only in a major |
| A bug fix that makes behaviour match the documentation | No |
| A performance change with identical output | No |
| A new export | No, but it is classified in the pull request that adds it |

## Deprecating something

1. Mark it in the source with `@deprecated`, naming the replacement and the
   version that added the warning.
2. Mark it on [the surface page](/reference/api-surface) and, if a guide teaches
   it, in the guide.
3. Write the changeset so the release note reads as an instruction, not a notice:
   what to call instead, and when the old call stops working.
4. Warn at runtime only where the call is not on a hot path, and at most once per
   process or binding — a warning inside a render loop is a bug of its own.
5. Remove it no earlier than the next major, and never in the same release that
   deprecated it. After 1.0, a removal also needs at least one minor release in
   between, so a deprecation is visible in a published version before it bites.

The removal is a breaking change under the table above: it gets a `breaking`
label and a row in [Upgrading](/guides/upgrading).

**Before the first publish there is one shortcut.** No published version exists to
carry a warning, so a symbol may be removed in the next minor instead of being
deprecated first — provided the changeset opens with `Breaking:`, the removal is
recorded in [Upgrading](/guides/upgrading), and the surface page says why. That is
how the `compareEvents` re-export was retired: the first and so far only case to go
through this policy, and the reason it landed as a removal rather than a warning.
Once 1.0 is on the registry, the window above applies and this paragraph is
deleted.

**Deprecated today:** none. Nothing has been retired since the surface was frozen.

## Security fixes

Report privately as described in
[SECURITY.md](https://github.com/JoeyHammoth/Swipeline/blob/main/SECURITY.md).
A security fix ships as a patch on the latest release, and it is the one
exception to the deprecation window: a dangerous behaviour may be removed in a
patch, with the release note saying why. The advisory is published after the fix
is available.

## Data, history and schemas

The event log is the source of truth, so it is the most conservative part of the
surface. `SwipeEvent` and `Profile` carry `schemaVersion: 1`; a new version needs
a migration on the read path in `@swipeline/core`, so an old database keeps
opening. JSONL written by `swipeline export` must stay readable by later versions
of `swipeline import` — a history outlives the package that wrote it.

## Runtime support

Node `>=24` is declared in every package's `engines` and checked by CI on Nodes 24
and 26. In browsers, Chromium is what the binding conformance suite and the axe
audit run in, and jsdom covers the SSR path; no other engine is promised, which is
why [binding status](/reference/binding-status) records runs rather than
intentions. Raising either floor is a major.

## Changing the surface

- **Contract:** open an RFC as described in [RFCs](/contributing/rfcs). The RFC
  is the record of why it is worth breaking.
- **Supported:** open a pull request with a changeset. Add the `breaking` label
  when the table above says so.
- **Internal:** change it.

`pnpm api:docs` must be up to date — CI fails a pull request whose reference
differs from the generated one — and a new export arrives with its
classification. `pnpm api:surface` closes the other direction: CI also fails when
a package has no row in the [surface table](/reference/api-surface) or when its
stated counts disagree with the tree, so a new package cannot ship unclassified.
Those three checks are what keep this policy from drifting away from the code.
