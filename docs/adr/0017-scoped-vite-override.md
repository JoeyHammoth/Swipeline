# 0017: One Vite major for the apps, a scoped override for VitePress

**Status:** accepted

Two kinds of dependency change reach this repository: Dependabot's grouped
minor/patch pull requests, which are merged when CI is green, and majors, which
are migrations rather than bot merges. #94 is the record of the Vite 8 /
TypeScript 7 / Svelte 5.60 migration; majors that cannot land keep an issue and
a pin that cites it.

The workspace used to carry an unscoped override, `vite: ^6.4.4`, added so the
dev-server advisories from 2026-11-24 were fixed everywhere, including inside
VitePress. When the apps moved to Vite 8, that override was the reason a first
attempt appeared to change nothing: an unscoped override wins silently for every
importer, so the manifests said `^8.4.1` while the lockfile still resolved
6.4.6. Raising it to 8 pushed VitePress 1.6 — which declares `vite ^5.4.14` —
onto a bundler it does not support: `pnpm docs:build` still exited 0, but
printed eight *"plugin assigns to bundle variable … not supported by Rolldown"*
warnings, which is a broken docs build that a green job would not report.

So the override is now scoped to one dependent:

```yaml
overrides:
  "vitepress>vite": ^6.4.4
```

The apps, examples and root take 8.x from their own manifests; VitePress keeps
the patched 6.x its own code was written for. Keeping the docs toolchain on a
supported Vite matters more than having one version number in the lockfile:
`docs:build` is part of CI, and the docs site is the public surface of every
other decision here.

To maintain it: when a VitePress release declares support for the Vite major the
apps use, delete the scoped override, run `pnpm docs:build` and confirm it emits
no Rolldown warnings, and let the E2E browser suite run against the result. Do
not widen the override to every importer to make a version fight go away, and do
not add a scoped override without the same two checks.
