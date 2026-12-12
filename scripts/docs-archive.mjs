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
 * With the copy it writes `.archive.json`: the ref and, for one HTML page per
 * markdown file in that ref's docs tree, the title and headings that page renders
 * and a digest of the text its build wrote. `check-archive.mjs` reads it to compare
 * what was built with what the archived tree and its build promised.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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
 * Inline markdown as the words a heading shows: a link or image keeps its text,
 * and code ticks, emphasis markers, inline HTML and backslash escapes go. A
 * heading is compared with the rendered HTML, so anything that only exists in
 * the source (a link target, a `{#id}`) has to come off.
 */
function inlineText(markdown) {
  return markdown
    .replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|__)([\s\S]*?)\1/g, '$2')
    .replace(/(?<![\w])([*_])([\s\S]+?)\1(?![\w])/g, '$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The title and headings a markdown page renders: the first `#` heading is the
 * page title VitePress puts in `<title>`, and every heading is listed in order.
 * The frontmatter block is not content, and a `#` inside fenced code is a comment
 * rather than a heading. The docs use ATX headings; a setext one is not part of the
 * list, and the check treats a heading it does not expect as extra rather than as
 * a disagreement.
 */
export function pageHeadings(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let start = 0
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end !== -1) start = end + 1
  }
  const headings = []
  let fence = null
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (open) {
      const marker = open[1]
      if (!fence) fence = { char: marker[0], length: marker.length }
      else if (marker[0] === fence.char && marker.length >= fence.length) fence = null
      continue
    }
    if (fence) continue
    // A closing run of `#` needs the space before it, so `C#` keeps its hash.
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line)
    if (!heading) continue
    headings.push({
      level: heading[1].length,
      text: inlineText(heading[2].replace(/\s*\{#[^}]*\}\s*$/, '')),
    })
  }
  const title = headings.find((heading) => heading.level === 1)?.text ?? null
  return { title, headings }
}

/**
 * Inline text of one piece of HTML: tags, comments, character references and the
 * zero-width space VitePress puts in a heading's permalink anchor all come off, so
 * two renderings of the same words compare equal. The archive records a digest of
 * this for each page it builds, and `check-archive.mjs` compares the copy with it.
 */
export function pageText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\u200b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The text one built page shows, as the archive records it: the character count,
 * for a report a person can read, and a digest, for the comparison. It is taken
 * over the text alone, so a copy served at a different base still matches — `<a
 * href>` targets and asset paths are not text.
 */
export function pageTextDigest(html) {
  const text = pageText(html)
  return { characters: text.length, digest: createHash('sha256').update(text).digest('hex') }
}

/**
 * Every page a build of `docsDir` emits, from the markdown that build reads: the
 * page it becomes and the title and headings it renders. `.vitepress` holds the
 * config and theme rather than pages. Markdown under `public/` counts: VitePress
 * copies those files verbatim *and* builds each one as a page, which is how
 * `public/brand/ATTRIBUTION.md` becomes an openable page.
 *
 * Paths are relative to the docs root with `/` separators, so the list means the
 * same pages on any platform.
 *
 * Directories VitePress excludes with `srcExclude` are not pages. Keep this list
 * in step with `docs/.vitepress/config.ts`: the archive asserts that every
 * markdown page it finds was built, so a source folder the site skips would fail
 * the archive instead of being left out of it.
 */
export const SITE_EXCLUDES = ['wiki/']

export function documentedPages(docsDir) {
  const pages = []
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      if (entry === '.vitepress' || entry === 'node_modules') continue
      const path = join(current, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (entry.endsWith('.md')) {
        const relativePath = relative(docsDir, path).split(sep).join('/')
        if (SITE_EXCLUDES.some((prefix) => relativePath.startsWith(prefix))) continue
        const page = documentedRoute(relativePath)
        pages.push({ page, ...pageHeadings(readFileSync(path, 'utf8')) })
      }
    }
  }
  walk(docsDir)
  return pages.sort((left, right) => (left.page < right.page ? -1 : 1))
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
    // The text comes from the build rather than the markdown, because a rendered
    // page's words are not its source's: a table, a code block and a component all
    // add text the markdown does not spell out.
    const dist = join(worktree, 'docs/.vitepress/dist')
    const pages = documentedPages(join(worktree, 'docs')).map((entry) => {
      const built = join(dist, entry.page)
      if (!existsSync(built)) {
        throw new Error(`${entry.page}: the archived build did not emit this page`)
      }
      return { ...entry, text: pageTextDigest(readFileSync(built, 'utf8')) }
    })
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
