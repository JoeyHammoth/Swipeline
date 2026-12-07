/**
 * The archived docs under `/v0/` are a build output, so nothing that reads the
 * repository's Markdown checks them: `pnpm docs:links` walks `docs/`, and the
 * archive is a second VitePress build of a tag's tree, copied into the current
 * site's `dist/v0/` (ADR-0016).
 *
 * A build that exits 0 says nothing about the copy. `DOCS_BASE` could have been
 * left off, so the pages load the current site's stylesheet and links; the
 * banner could be missing from a page a reader lands on from a search result; or
 * the directory could be empty after a failed copy. This walks the built HTML
 * and fails on any of those. It never builds anything, so it is cheap enough to
 * run beside the deploy and after the docs suite.
 *
 * Usage:
 *   pnpm docs:archive:check                   # after `pnpm docs:build && pnpm docs:archive`
 *   pnpm docs:archive:check --allow-missing   # a deploy before the first v0 tag
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { archiveBase } from './docs-archive.mjs'

export const DEFAULT_ARCHIVE_DIR = 'docs/.vitepress/dist/v0'

/** The base a deploy builds the current site at; `docs-archive.mjs` derives `/v0/` from it. */
export const DEFAULT_SITE_BASE = '/Swipeline/'

/** Every built page under `dir`, sorted, so two reports name the files the same way. */
export function archivePages(dir) {
  const pages = []
  const walk = (current) => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (entry.endsWith('.html')) pages.push(path)
    }
  }
  walk(dir)
  return pages
}

/**
 * The root-absolute URLs a page loads or links, which are the ones a wrong base
 * breaks. Protocol-relative URLs (`//cdn.example/…`) are not root-absolute on this
 * site and resolve outside it on purpose.
 */
export function rootUrls(html) {
  return [...html.matchAll(/(?:href|src)="(\/[^"]*)"/g)]
    .map((match) => match[1])
    .filter((url) => !url.startsWith('//'))
}

/**
 * What is wrong with one archived page. `base` is the archive's own base
 * (`/Swipeline/v0/`), and `siteRoot` the current site's (`/Swipeline/`), which the
 * banner's back-link names on purpose: the page it came from may no longer exist
 * in the current docs, so leading out of the archive is the only honest target.
 */
export function pageProblems(html, { base, siteRoot }) {
  const problems = []
  if (!html.includes('class="version-banner"')) {
    problems.push('has no archive banner')
  } else if (!/Archived docs for <strong>v0\.\d/.test(html)) {
    problems.push('the banner does not name a v0.x snapshot')
  }
  for (const url of rootUrls(html)) {
    if (url === siteRoot) continue
    if (!url.startsWith(base)) {
      problems.push(`${url} is outside the archive (expected ${base})`)
    }
  }
  return problems
}

/**
 * Compare the built archive with what a reader is promised: a page per build, a
 * banner on every one, and no asset or link that leaves `/v0/` for the current
 * site — except the banner's own way back.
 *
 * `allowMissing` is for a deploy before the first `v0.*` tag exists: there is no
 * archive to check, and that is the designed state rather than a failure.
 */
export function checkArchive({
  dir = DEFAULT_ARCHIVE_DIR,
  // The same base `docs-archive.mjs` builds the copy at, so a deploy that moves
  // the site checks the archive it actually produced.
  base = archiveBase(process.env.DOCS_BASE ?? DEFAULT_SITE_BASE),
  allowMissing = false,
} = {}) {
  if (!existsSync(dir)) {
    return allowMissing
      ? { pages: [], problems: [] }
      : { pages: [], problems: [`${dir}: no archived build to check; run pnpm docs:archive first`] }
  }

  // VitePress emits its own `404.html`, which never passes through the markdown
  // pipeline, so it carries no banner by design and has no content to freeze.
  const pages = archivePages(dir).filter((page) => basename(page) !== '404.html')
  const problems = []
  if (pages.length === 0) problems.push(`${dir}: the archive holds no pages`)
  const siteRoot = base.replace(/v0\/$/, '')
  for (const page of pages) {
    for (const problem of pageProblems(readFileSync(page, 'utf8'), { base, siteRoot })) {
      problems.push(`${page}: ${problem}`)
    }
  }
  return { pages, problems }
}

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter((arg) => arg !== '--allow-missing')
  if (unknown.length > 0) {
    console.error(`Unknown argument${unknown.length === 1 ? '' : 's'}: ${unknown.join(' ')}`)
    console.error('Usage: pnpm docs:archive:check [--allow-missing]')
    process.exit(2)
  }

  const { pages, problems } = checkArchive({ allowMissing: args.includes('--allow-missing') })
  if (problems.length > 0) {
    console.error('The archived docs do not match what /v0/ promises:\n')
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    process.exit(1)
  }

  if (pages.length === 0) {
    console.log('No archive to check: no v0.* tag yet, so nothing was built under /v0/.')
    return
  }
  console.log(
    `The archive holds ${pages.length} pages: each names its v0.x snapshot, and its assets and links stay inside /v0/.`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
