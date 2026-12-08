# 0016: Versioned docs as a tag-built archive under `/v0/`

**Status:** accepted

The docs site is one VitePress build with one URL. Once 1.0 ships, someone
pinned to `0.4.x` needs the 0.x pages to keep existing, and a reader on the
current site should not land in them by accident. This records how that works
before there is anything to archive.

## Decision

**The archive is generated from a git tag and published under `/v0/`.**

- `scripts/docs-archive.mjs` finds the newest `v0.*` tag, checks it out in a
  temporary worktree, builds and installs that tree, then builds its docs with
  `DOCS_BASE=<base>/v0/` and `DOCS_ARCHIVE_LABEL=<tag>` and copies the output
  into the current site's `dist/v0/`.
- The archive is therefore the *site as it was at that tag*, with that tag's
  packages, config and pages — not a copy of today's markdown with the version
  number changed.
- `DOCS_ARCHIVE_LABEL` adds one banner to the top of every archived page:
  "Archived docs for vX — read the current docs". The link points at the site
  root, not at the same page, because the page may no longer exist.
- `DOCS_ARCHIVE_LINK` makes the current site's nav say "Older versions" and link
  to `/v0/`. The Docs workflow sets it only when a `v0.*` tag exists, so the link
  is never dead. That entry carries `target="_self"` on purpose: the archive is a
  separate build, not a page of this site, and VitePress's router claims any
  same-origin link without a `target` — it then fetches a page neither build has
  and renders its own 404 in place of the archive. The docs suite clicks the link
  and lands on the banner, because that failure is invisible to a check that only
  compares an `href`.
- No `v0.*` tag means no archive: the script prints a notice and exits 0. The
  first release tag switches the feature on without a code change.
- `/v0/` is deliberately not versioned further. `v0.4.1` → `v0.5.0` is a minor
  inside the same major, and the point of the archive is the major line a reader
  is pinned to.

## What this costs, and what it does not solve

- **A second install and build, once per deploy, only when a tag exists.** That
  is minutes on a release-shaped push and nothing on a normal docs change.
- **The archive's own sitemap and search index are discarded.** Local search only
  searches the site you are on, so archived pages are findable by URL and by the
  selector, not by searching from the current docs. Accepted: a version switcher
  over a shared index is a different product.
- **The old Pages URL does not change.** The site keeps its project-pages base
  until the organisation transfer; the archive lives under the same base and needs
  no redirect. When the custom domain lands, `DOCS_BASE` and `SITE_URL` move
  together and the archive follows.
- **`pnpm docs:links` does not check the archive.** It reads the repository's
  Markdown, and the archive is a build output. The tagged tree's own links were
  checked by the checks of that release.
- **The archive is checked as the build output it is.** `pnpm docs:archive:check`
  walks the built HTML and fails a page with no banner, an asset or link served
  from the current site instead of `/v0/`, or an archive with no pages. It also
  compares the copy with the page list `docs:archive` writes beside it
  (`.archive.json`, one HTML page per markdown file in the archived tree), so a
  page the tag has and the copy lost, or one left over from a different ref,
  fails too. That list also carries each page's title, heading list and a digest
  of the text its build wrote, and the checker compares the copy with them, so a
  page swapped for a different one — or an older revision of it — fails as well.
  Every link and asset under `/v0/` is resolved against the files the copy holds,
  and every `#fragment` against the ids of the page it lands on, so a link whose
  target the copy does not have — or whose anchor the page lost — fails before a
  reader clicks it. The docs suite's server runs it before it serves the site, and the
  deploy runs it after the archive step (allowing the no-tag case, where there is
  nothing to check). A wrong `DOCS_BASE`, a partial copy and a stale page all fail
  there rather than on a reader's first click.

## Alternatives rejected

- **A version switcher that swaps the docs tree in place.** VitePress has no
  first-class multi-version support, so this means either a plugin that rewrites
  every link or a fork of the theme; both are more machinery than one archived
  build, and both make the current site responsible for content it no longer has.
- **Copying the markdown into `docs/archive/` and building it as part of the main
  site.** Cheaper, but the copy rots: it drifts from the tag, and its links to
  `/reference/...` would resolve against the *current* pages, which is exactly the
  confusion the archive is meant to avoid.
- **A separate repository or branch per major.** Permanent maintenance for a
  handful of files, and it splits issue history away from the code that produced
  the docs.

## Amendment, 2026-12-06

The docs suite shipped two archive specs that never ran: the archive exists only
when a `v0.*` tag does, and there is none yet, so both skipped on every push and
none of their assertions had ever been executed. `scripts/docs-archive.mjs` now
takes `--fallback-head`, which archives the last commit when no tag exists, and
`playwright.docs.config.ts` passes it so those specs run on every run. A snapshot
is always a committed tree built in a worktree, so the run exercises the same
install-and-build path a release does, not a cheaper second build in place.

A deploy does not pass the flag, so this decision stands for the published site:
no tag means no archive, and the first release tag switches it on unchanged. Only
the test run gains the snapshot, and the tag takes precedence over it whenever
one exists.

One consequence is visible in the snapshot and not on the site: the banner is
labelled from the ref it was built from, so a HEAD snapshot says "Archived docs for
v0.0.0-unreleased". That string is deliberate — on a test build it reads as
"nothing has been released", where borrowing a version number nobody published
would be a lie — and no deploy produces it. The archive spec asserts the
`Archived docs for v0.` prefix rather than an exact label for this reason: the
label is the tag on a release build and this placeholder in the snapshot, and a
spec pinned to either one would fail the other.

## Amendment, 2026-12-08

The snapshot proves the install-and-build path, but not the part that picks a ref:
the docs suite passes `--fallback-head`, so before the first release nothing in CI
would tell a working tag lookup from one that silently falls back to `HEAD`. The
`tag-archive` job in `docs-site.yml` covers it. It creates a placeholder `v0.99.99`
tag in its own clone (never pushed; no release carries that number), builds the
archive with `pnpm docs:archive` and no fallback flag, runs the checker, and
asserts the copy's `.archive.json` names that tag as its ref. The tag is the newest
`v0.*` in that clone, so the job runs the deploy's own selection. From the first
release tag on, adding a tag changes nothing: the job keeps using the placeholder
it creates, and a deploy keeps taking the newest real tag.

The job then drives that copy with the archive specs in Chromium and WebKit. The
archive is a second build served at a base of its own, and one engine's run says
nothing about the other's, so the copy a deploy publishes is exercised in both.
Those are separate `playwright test` invocations, so `pnpm audit:docs --archive`
compares the two reports test for test: a WebKit run that skipped one of the
archive specs would otherwise pass on its own.
