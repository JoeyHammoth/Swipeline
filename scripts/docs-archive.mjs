/**
 * Builds the archived docs for the newest `v0.*` tag and copies them into the
 * current site at `/v0/`. See ADR-0016.
 *
 * The archive is generated from a commit, never hand-copied: a worktree of the
 * tag and a second VitePress build of it with `DOCS_BASE=<base>/v0/` and
 * `DOCS_ARCHIVE_LABEL=<tag>`. Until a `v0.*` tag exists the script prints a
 * notice and exits 0, so a deploy pays nothing for a feature that has no content
 * yet. `--fallback-head` archives the last commit instead, which is what the docs
 * suite uses so its archive specs run before the first tag.
 *
 * With the copy it writes `.archive.json`: the ref and one HTML page per markdown
 * file in that ref's docs tree. `check-archive.mjs` reads it to compare what was
 * built with what the archived tree promised.
 */
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('..', import.meta.url).pathname

/** Numeric segments of a `v0.x.y` tag, or null for anything else. */
export function tagParts(tag) {
  const match = /^v0\.(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(tag)
  if (!match) return null
  return [0, Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

/** The newest `v0.*` tag, by numeric segments rather than string order. */
export function latestV0Tag(tags) {
  let best = null
  let bestParts = null
  for (const tag of tags) {
    const parts = tagParts(tag.trim())
    if (!parts) continue
    if (!bestParts || compareParts(parts, bestParts) > 0) {
      best = tag.trim()
      bestParts = parts
    }
  }
  return best
}

function compareParts(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/**
 * The ref to archive: an explicit one, else the newest `v0.*` tag, else (with
 * `--fallback-head`) the last commit, which is what the docs suite uses so its
 * archive specs run before the first tag exists.
 */
export function archiveRef(tags, requested, fallbackHead) {
  const explicit = requested?.trim()
  if (explicit) return explicit
  const tag = latestV0Tag(tags)
  if (tag) return tag
  return fallbackHead ? 'HEAD' : null
}

/** Label for a snapshot that is not a release: still `v0.x`, which the banner says. */
export const UNRELEASED_LABEL = 'v0.0.0-unreleased'

/**
 * The banner label: an explicit one wins, a tag build names the tag, and the HEAD
 * snapshot gets the placeholder rather than borrowing a version nobody published.
 */
export function archiveLabel(ref, requested) {
  const explicit = requested?.trim()
  if (explicit) return explicit
  return ref === 'HEAD' ? UNRELEASED_LABEL : ref
}

/** `/Swipeline/` → `/Swipeline/v0/`; `/` → `/v0/`. */
export function archiveBase(base) {
  const trimmed = base.endsWith('/') ? base.slice(0, -1) : base
  return `${trimmed}/v0/`
}

/** The page list written beside the copy, read by `check-archive.mjs`. */
export const ARCHIVE_MANIFEST = '.archive.json'

/**
 * The HTML page a markdown file is built into. VitePress routes `foo.md` to
 * `foo.html` and `foo/index.md` to `foo/index.html`, so the page is the path with
 * its extension swapped; `index.md` at the docs root is the site root.
 */
export function documentedRoute(relativePath) {
  return relativePath.replace(/\.md$/, '.html')
}

/**
 * Every page a build of `docsDir` emits, from the markdown that build reads.
 * `.vitepress` holds the config and theme rather than pages. Markdown under
 * `public/` counts: VitePress copies those files verbatim *and* builds each one as
 * a page, which is how `public/brand/ATTRIBUTION.md` becomes an openable page.
 *
 * Paths are relative to the docs root with `/` separators, so the list means the
 * same pages on any platform.
 */
export function documentedPages(docsDir) {
  const pages = []
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      if (entry === '.vitepress' || entry === 'node_modules') continue
      const path = join(current, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (entry.endsWith('.md')) {
        pages.push(documentedRoute(relative(docsDir, path).split(sep).join('/')))
      }
    }
  }
  walk(docsDir)
  return pages.sort()
}

function run(command, args, cwd, env = {}) {
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })
}

function gitTags() {
  try {
    return execFileSync('git', ['tag', '--list', 'v0.*'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
  } catch {
    return []
  }
}

function main() {
  const args = process.argv.slice(2)
  const intoIndex = args.indexOf('--into')
  const into = resolve(
    intoIndex === -1 ? join(ROOT, 'docs/.vitepress/dist/v0') : (args[intoIndex + 1] ?? ''),
  )
  const base = process.env.DOCS_BASE ?? '/Swipeline/'
  const requested = process.env.DOCS_ARCHIVE_REF
  const ref = archiveRef(gitTags(), requested, args.includes('--fallback-head'))
  const label = archiveLabel(ref, process.env.DOCS_ARCHIVE_LABEL)

  if (args.includes('--check') || !ref) {
    console.log(
      ref
        ? `Would archive ${label} into ${into} (base ${archiveBase(base)})`
        : 'No v0.* tag yet — nothing to archive. The first release tag turns this on.',
    )
    return
  }

  if (!existsSync(join(ROOT, 'docs/.vitepress/dist'))) {
    console.error('Build the current site first: the archive is copied into it.')
    process.exitCode = 1
    return
  }

  // A deploy archives a tag or nothing; the docs suite passes --fallback-head so
  // its archive specs run before the first tag (ADR-0016, amended). Both go
  // through the worktree, so a snapshot is always a committed tree and the run
  // exercises the same build a release does.
  const worktree = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  console.log(`Archiving ${ref} from a worktree at ${worktree}`)
  try {
    run('git', ['worktree', 'add', '--detach', worktree, ref], ROOT)
    run('pnpm', ['install', '--frozen-lockfile'], worktree)
    run('pnpm', ['build'], worktree)
    run('pnpm', ['schemas:export'], worktree)
    run('pnpm', ['docs:build'], worktree, {
      DOCS_BASE: archiveBase(base),
      DOCS_ARCHIVE_LABEL: label,
    })
    cpSync(join(worktree, 'docs/.vitepress/dist'), into, { recursive: true })
    // What this build promised, for the static check. Writing it after the copy
    // means a rebuild of another ref cannot leave the previous ref's list behind.
    const pages = documentedPages(join(worktree, 'docs'))
    writeFileSync(
      join(into, ARCHIVE_MANIFEST),
      `${JSON.stringify({ ref, label, pages }, null, 2)}\n`,
    )
    console.log(
      `Archived ${label} into ${into}: ${pages.length} pages, one per markdown page at ${ref}`,
    )
  } finally {
    try {
      run('git', ['worktree', 'remove', '--force', worktree], ROOT)
    } catch {
      rmSync(worktree, { recursive: true, force: true })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
