/**
 * The archived docs under `/v0/` are a build output, so nothing that reads the
 * repository's Markdown checks them: `pnpm docs:links` walks `docs/`, and the
 * archive is a second VitePress build of a tag's tree, copied into the current
 * site's `dist/v0/` (ADR-0016).
 *
 * A build that exits 0 says nothing about the copy. `DOCS_BASE` could have been
 * left off, so the pages load the current site's stylesheet and links; the
 * banner could be missing from a page a reader lands on from a search result; the
 * directory could be empty after a failed copy; or a page could be missing, or
 * left over from a different ref. This walks the built HTML, compares it with the
 * page list `docs:archive` wrote from the archived markdown, and fails on any of
 * those. A link or asset under the archive's base is resolved against the files the
 * copy actually holds, and a `#fragment` against the ids of the page it names, so a
 * page whose link lost its target or its anchor fails here rather than on a
 * reader's click. It also compares each page's `<title>` and headings with the markdown that
 * built it, and its text with the text the build wrote into it, so a copy that is
 * really another page — or an older revision of the right one — is caught here too.
 * It never builds anything, so it is cheap enough to run beside the deploy and
 * before the docs suite serves the site.
 *
 * Usage:
 *   pnpm docs:archive:check                   # after `pnpm docs:build && pnpm docs:archive`
 *   pnpm docs:archive:check --allow-missing   # a deploy before the first v0 tag
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ARCHIVE_MANIFEST, archiveBase, pageText, pageTextDigest } from './docs-archive.mjs'

export const DEFAULT_ARCHIVE_DIR = 'docs/.vitepress/dist/v0'

/** The base a deploy builds the current site at; `docs-archive.mjs` derives `/v0/` from it. */
export const DEFAULT_SITE_BASE = '/Swipeline/'

/**
 * Every file under `dir`, sorted, so two reports name the files the same way. A
 * link inside the archive is resolved against this list rather than against the
 * pages alone: a page can point at an asset, and a missing one is as dead as a
 * missing page.
 */
export function archiveFiles(dir) {
  const files = []
  const walk = (current) => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry)
      if (statSync(path).isDirectory()) walk(path)
      else files.push(path)
    }
  }
  walk(dir)
  return files
}

/** Every built page under `dir`, sorted. */
export function archivePages(dir) {
  return archiveFiles(dir).filter((path) => path.endsWith('.html'))
}

/**
 * Extensions the site serves as files rather than pages. A page's route can hold
 * dots — `releases/0.4.1` is a page named after a version, not a file ending in
 * `.1` — so only one of these keeps the URL as it is.
 */
const FILE_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.map',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.txt',
  '.xml',
  '.webmanifest',
  '.pdf',
  '.mp4',
  '.webm',
  '.wasm',
  '.md',
])

/**
 * The file inside the archive a root-absolute URL names, relative to the archive
 * root with `/` separators, or null when the URL leaves the archive or cannot be
 * decoded. VitePress keeps the extension on a link to a file and drops it on a link
 * to a page, and a directory URL is that directory's `index.html`; a query or
 * fragment is not part of the path.
 */
export function archiveTarget(url, base) {
  if (!url.startsWith(base)) return null
  let path
  try {
    path = decodeURIComponent(url.slice(base.length).split(/[?#]/)[0])
  } catch {
    return null
  }
  if (!path) return 'index.html'
  if (path.endsWith('/')) return `${path}index.html`
  return FILE_EXTENSIONS.has(extname(path).toLowerCase()) ? path : `${path}.html`
}

/** A fragment's own percent-encoding, as the page shows it; leave an undecodable one alone. */
function decodeAnchor(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Every element id a built page carries, which is what a fragment can land on. A
 * heading's permalink, a `{#custom-id}` on a heading and an id written into an HTML
 * block are all here; a fragment that names none of them lands nowhere.
 */
export function pageAnchors(html) {
  return new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((match) => decodeAnchor(match[1])))
}

/** The fragment a URL names, decoded; null when it names none or an empty one. */
function fragmentOf(url) {
  const index = url.indexOf('#')
  if (index === -1) return null
  const fragment = url.slice(index + 1)
  return fragment ? decodeAnchor(fragment) : null
}

/**
 * The in-page fragments a page links (`href="#usage"`). They do not appear in
 * `rootUrls`, which wants a root-absolute URL, and they resolve against the page
 * that carries them.
 */
export function localFragments(html) {
  return [...html.matchAll(/href="#([^"]+)"/g)].map((match) => decodeAnchor(match[1]))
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
 * `files` is the set of files the copy holds, relative to the archive root; when it
 * is given, a link under the base has to name one of them. `anchors` maps each of
 * those files to the element ids its page carries and `page` is the page being
 * checked; with both, a fragment has to land on an id — on the page it names, or on
 * the page itself for an in-page `#…` link — rather than on nothing.
 */
export function pageProblems(html, { base, siteRoot, files, anchors, page }) {
  const problems = []
  if (!html.includes('class="version-banner"')) {
    problems.push('has no archive banner')
  } else if (!/Archived docs for <strong>v0\.\d/.test(html)) {
    problems.push('the banner does not name a v0.x snapshot')
  }
  const own = anchors && page ? anchors.get(page) : undefined
  if (anchors && own) {
    for (const fragment of new Set(localFragments(html))) {
      if (!own.has(fragment)) {
        problems.push(`#${fragment} points at an anchor this page does not carry`)
      }
    }
  }
  // The same link can appear twice in one page's chrome and content; one report
  // of a broken one is enough.
  for (const url of new Set(rootUrls(html))) {
    if (url === siteRoot) continue
    if (!url.startsWith(base)) {
      problems.push(`${url} is outside the archive (expected ${base})`)
      continue
    }
    if (!files && !anchors) continue
    const target = archiveTarget(url, base)
    if (!target) continue
    if (files && !files.has(target)) {
      problems.push(`${url} points at ${target}, which the archive does not have`)
      continue
    }
    // A fragment on a file (a stylesheet, an image) names a part of it that this
    // check cannot read; only a page's ids are anchors.
    const fragment = fragmentOf(url)
    const ids = fragment && target.endsWith('.html') ? anchors?.get(target) : undefined
    if (fragment && ids && !ids.has(fragment)) {
      problems.push(`${url} points at #${fragment}, which ${target} has no anchor for`)
    }
  }
  return problems
}

/** The text of the built page's `<title>`, which is the page title and site title. */
export function pageTitle(html) {
  const match = /<title>([\s\S]*?)<\/title>/i.exec(html)
  return match ? pageText(match[1]) : undefined
}

/**
 * The headings a built page shows, in order. The site's own chrome comes off first:
 * the sidebar's group titles are headings too, and only the page's belong here.
 */
export function pageHeadings(html) {
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
  for (const tag of ['header', 'aside', 'nav', 'footer']) {
    body = body.replace(new RegExp(`<${tag}[\\s\\S]*?<\\/${tag}>`, 'gi'), '')
  }
  body = body.replace(/<a class="header-anchor"[\s\S]*?<\/a>/gi, '')
  return [...body.matchAll(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi)].map((match) => ({
    level: Number(match[1]),
    text: pageText(match[2]),
  }))
}

/**
 * Compare one built page with the markdown it was built from: the `<title>` names
 * the page's `#` heading, and the page shows the markdown's headings in the order
 * the markdown has them. A copy that is really another page — the failure a reader
 * notices first — fails here even though its banner and links are right. Headings
 * the markdown does not have are allowed: the home layout's hero and an HTML block
 * inside a page add headings of their own, and they belong to the page rather than
 * being evidence of the wrong one. The text is compared with what the archive's own
 * build wrote, which is what `docs:archive` recorded from that build.
 */
export function contentProblems(html, { title, headings, text }) {
  const problems = []
  const builtTitle = pageTitle(html)
  if (title && !(builtTitle ?? '').startsWith(title)) {
    problems.push(
      `<title> says ${JSON.stringify(builtTitle ?? '')}, but the markdown titles the page ${JSON.stringify(title)}`,
    )
  }
  const built = pageHeadings(html)
  let cursor = 0
  let headingsMatch = true
  for (const heading of headings) {
    let found = false
    for (let index = cursor; index < built.length; index += 1) {
      if (built[index].level === heading.level && built[index].text === heading.text) {
        cursor = index + 1
        found = true
        break
      }
    }
    if (!found) {
      problems.push(
        `the markdown's ${'#'.repeat(heading.level)} ${JSON.stringify(heading.text)} heading is not on the page`,
      )
      headingsMatch = false
      break
    }
  }
  // Two problems for one cause read as two: a copy of another page fails on its
  // headings, and its text would fail for the same reason.
  if (headingsMatch && text) {
    const shown = pageTextDigest(html)
    if (shown.digest !== text.digest) {
      problems.push(
        `the page's text is ${shown.characters} characters where the build wrote ${text.characters}`,
      )
    }
  }
  return problems
}

/** One page entry in the manifest `docs-archive.mjs` writes beside the copy. */
function isPageEntry(entry) {
  return (
    typeof entry?.page === 'string' &&
    (entry.title === null || typeof entry.title === 'string') &&
    Array.isArray(entry.headings) &&
    entry.headings.every(
      (heading) =>
        Number.isInteger(heading?.level) &&
        heading.level >= 1 &&
        heading.level <= 6 &&
        typeof heading.text === 'string',
    ) &&
    Number.isInteger(entry.text?.characters) &&
    entry.text.characters >= 0 &&
    typeof entry.text.digest === 'string' &&
    /^[0-9a-f]{64}$/.test(entry.text.digest)
  )
}

/**
 * The page list `docs-archive.mjs` wrote beside the copy: the ref it built and, per
 * page, the title and headings the archived markdown gives it and the text the build
 * wrote. `null` means the archive was copied by hand or by an older script, and
 * there is nothing to compare the built pages with.
 */
export function readManifest(dir) {
  const path = join(dir, ARCHIVE_MANIFEST)
  if (!existsSync(path)) return null
  try {
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof manifest?.ref !== 'string') return null
    const pages = manifest.pages
    if (!Array.isArray(pages) || !pages.every(isPageEntry)) return null
    return { ref: manifest.ref, label: String(manifest.label ?? manifest.ref), pages }
  } catch {
    return null
  }
}

/**
 * Compare the built pages with the markdown the archive was built from. A page
 * the docs tree has but the copy does not is a partial copy; a page the copy has
 * but the tree does not is left over from an earlier ref. Neither is visible in a
 * browser unless a reader clicks that one page.
 */
export function pageSetProblems(dir, pages, { ref, pages: expected }) {
  const built = new Set(pages.map((page) => relative(dir, page).split(sep).join('/')))
  const documented = new Set(expected.map((entry) => entry.page))
  const problems = []
  for (const page of [...documented].sort()) {
    if (!built.has(page)) {
      problems.push(
        `${join(dir, page)}: ${ref} has this page in its markdown but the archive is missing it`,
      )
    }
  }
  for (const page of [...built].sort()) {
    if (!documented.has(page)) {
      problems.push(`${join(dir, page)}: no markdown at ${ref} builds this page`)
    }
  }
  return problems
}

/**
 * Compare the built archive with what a reader is promised: a page per build, a
 * banner on every one, no asset or link that leaves `/v0/` for the current site —
 * except the banner's own way back — no link under `/v0/` that names a file the copy
 * does not have, and no `#fragment`, on a link or inside a page, that names no
 * element the page it lands on carries.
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
  // Every file, not only the pages: a link resolves to whichever one it names.
  const files = new Set(archiveFiles(dir).map((path) => relative(dir, path).split(sep).join('/')))
  const sources = new Map(pages.map((page) => [page, readFileSync(page, 'utf8')]))
  // What a fragment in the copy can land on, per page, read once for the whole
  // copy rather than per link.
  const anchors = new Map(
    [...sources].map(([page, html]) => [
      relative(dir, page).split(sep).join('/'),
      pageAnchors(html),
    ]),
  )
  const problems = []
  if (pages.length === 0) problems.push(`${dir}: the archive holds no pages`)

  // An empty copy is already named above; otherwise the pages have to match the
  // markdown tree the archive was built from, which only the build itself knows.
  const manifest = readManifest(dir)
  const expected = manifest && new Map(manifest.pages.map((entry) => [entry.page, entry]))
  if (pages.length > 0) {
    if (!manifest) {
      problems.push(
        `${dir}: no usable ${ARCHIVE_MANIFEST}; rebuild with pnpm docs:archive so the copy lists the pages, titles and headings it promised`,
      )
    } else {
      problems.push(...pageSetProblems(dir, pages, manifest))
    }
  }

  const siteRoot = base.replace(/v0\/$/, '')
  for (const page of pages) {
    const html = sources.get(page)
    const name = relative(dir, page).split(sep).join('/')
    for (const problem of pageProblems(html, { base, siteRoot, files, anchors, page: name }))
      problems.push(`${page}: ${problem}`)
    // A page the markdown does not have is already named by the page-set check;
    // there is no expectation to compare it with here.
    const entry = expected?.get(name)
    if (entry) {
      for (const problem of contentProblems(html, entry)) problems.push(`${page}: ${problem}`)
    }
  }
  return { pages, problems, manifest }
}

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter((arg) => arg !== '--allow-missing')
  if (unknown.length > 0) {
    console.error(`Unknown argument${unknown.length === 1 ? '' : 's'}: ${unknown.join(' ')}`)
    console.error('Usage: pnpm docs:archive:check [--allow-missing]')
    process.exit(2)
  }

  const { pages, problems, manifest } = checkArchive({
    allowMissing: args.includes('--allow-missing'),
  })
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
    `The archive holds ${pages.length} pages, one per markdown page at ${manifest?.ref ?? 'the archived ref'}: each names its v0.x snapshot, matches the title and headings of its markdown, holds the text its build wrote, and keeps its assets and links inside /v0/, where every one of them resolves and every fragment lands on an element the page it names carries.`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
