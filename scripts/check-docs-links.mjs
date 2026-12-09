/**
 * Checks internal links across docs/, rfcs/, examples/, root Markdown files,
 * adapters/README.md, and package READMEs, plus every sidebar/nav `link:` in
 * the VitePress config. External URLs are ignored, and a target that is not a
 * page needs only to exist. A link that names a page must resolve, and a
 * `#fragment` must be an id that page actually emits. Exits 1 and lists every
 * broken target.
 *
 * The ids come from VitePress's own Markdown renderer, not from a copy of its
 * slug rule: `## 3. Form factor` is `#_3-form-factor`, a repeated heading gains
 * `-1`, and inline code or a link contributes only its text. Rendering the page
 * is what makes a link to `/reference/a11y-audit#known-gaps` fail the day that
 * heading is renamed, without reading a build output first.
 *
 * The report counts the files, the internal links and the fragments it checked,
 * so a run that walked fewer pages is visible in the log rather than inferred
 * from a green tick.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('..', import.meta.url).pathname
const DOCS = join(ROOT, 'docs')
const LINK = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
const HTML_TARGET = /(?:href|src)\s*=\s*["']([^"']+)["']/g

function isFile(path) {
  return existsSync(path) && statSync(path).isFile()
}

function isDir(path) {
  return existsSync(path) && statSync(path).isDirectory()
}

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.vitepress') continue
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) walk(path, files)
    else if (entry.endsWith('.md')) files.push(path)
  }
  return files
}

function trackedRootMarkdown(root) {
  const out = execFileSync('git', ['ls-files', '--', '*.md'], {
    cwd: root,
    encoding: 'utf8',
  })
  return out
    .split(/\r?\n/)
    .filter((entry) => entry && !entry.includes('/') && !entry.includes('\\'))
    .map((entry) => join(root, entry))
    .filter((full) => isFile(full))
}

export function collectMarkdownFiles(root = ROOT) {
  const docs = join(root, 'docs')
  const files = isDir(docs) ? [...walk(docs)] : []
  files.push(...trackedRootMarkdown(root))
  // An RFC cites ADRs and reference pages that only exist in docs/, so its links
  // break exactly like a docs page's and are checked the same way.
  const rfcDir = join(root, 'rfcs')
  if (isDir(rfcDir)) files.push(...walk(rfcDir))
  // An example README carries setup steps, key handling and the store it uses;
  // its links rot like a docs page's, so they are checked the same way.
  const examplesDir = join(root, 'examples')
  if (isDir(examplesDir)) files.push(...walk(examplesDir))
  const adaptersReadme = join(root, 'adapters', 'README.md')
  if (isFile(adaptersReadme)) files.push(adaptersReadme)
  const packagesDir = join(root, 'packages')
  if (isDir(packagesDir)) {
    const pkgRootReadme = join(packagesDir, 'README.md')
    if (isFile(pkgRootReadme)) files.push(pkgRootReadme)
    for (const entry of readdirSync(packagesDir)) {
      const readme = join(packagesDir, entry, 'README.md')
      if (isFile(readme)) files.push(readme)
    }
  }
  return files
}

/** Lines that are prose, with fenced code left out: a link shown as an example
 * is not a link a reader can take. */
function* proseLines(markdown) {
  let fenced = false
  for (const line of markdown.split('\n')) {
    if (line.trim().startsWith('```')) {
      fenced = !fenced
      continue
    }
    if (!fenced) yield line
  }
}

export function targetsIn(markdown) {
  const targets = []
  for (const line of proseLines(markdown)) {
    for (const match of line.matchAll(LINK)) targets.push(match[1])
  }
  return targets
}

/** Targets written as raw HTML (`<a href>`, `<img src>`), outside fenced code. */
export function htmlTargetsIn(markdown) {
  const targets = []
  for (const line of proseLines(markdown)) {
    for (const match of line.matchAll(HTML_TARGET)) targets.push(match[1])
  }
  return targets
}

export function resolves(fromFile, target, docs = DOCS) {
  const clean = decodeURIComponent(target.split('#')[0].split('?')[0])
  if (!clean) return true
  const bases = clean.startsWith('/')
    ? [join(docs, clean), join(docs, 'public', clean)]
    : [resolve(dirname(fromFile), clean)]
  for (const base of bases) {
    if (isFile(base)) return true
    if (isFile(`${base}.md`)) return true
    if (isFile(join(base, 'index.md'))) return true
    if (isFile(join(base, 'README.md'))) return true
    // `examples/README.md` links to a sibling folder (`./papers-html`), which
    // GitHub renders as a directory listing. Only relative targets may be a
    // bare directory: a site-absolute nav link still has to be a real page.
    if (!clean.startsWith('/') && isDir(base)) return true
  }
  return false
}

/**
 * The page a link names, when it names a Markdown page: `page.md`, a directory's
 * `index.md` or its `README.md`. `resolves` stays the authority on whether a link
 * works — an image or a folder is a fine target and has no anchors — so this only
 * answers the narrower question a `#fragment` asks.
 */
export function pageFile(fromFile, target, docs = DOCS) {
  const clean = decodeURIComponent(target.split('#')[0].split('?')[0])
  if (!clean) return undefined
  const bases = clean.startsWith('/')
    ? [join(docs, clean), join(docs, 'public', clean)]
    : [resolve(dirname(fromFile), clean)]
  for (const base of bases) {
    if (isFile(base)) return base.endsWith('.md') ? base : undefined
    if (isFile(`${base}.md`)) return `${base}.md`
    const index = join(base, 'index.md')
    if (isFile(index)) return index
    const readme = join(base, 'README.md')
    if (isFile(readme)) return readme
  }
  return undefined
}

/** The decoded `#fragment` a target names, if it names one. */
export function fragmentOf(target) {
  const index = target.indexOf('#')
  if (index === -1) return undefined
  const fragment = target.slice(index + 1)
  if (!fragment) return undefined
  try {
    return decodeURIComponent(fragment)
  } catch {
    return fragment
  }
}

const renderers = new Map()

/** VitePress's own Markdown renderer, built once per docs directory. */
async function markdownRenderer(docs) {
  if (!renderers.has(docs)) {
    const { createMarkdownRenderer } = await import('vitepress')
    renderers.set(docs, await createMarkdownRenderer(docs))
  }
  return renderers.get(docs)
}

/**
 * Every id a page carries, which is what a fragment can land on. The page is
 * rendered rather than slugged by hand so the ids are the build's own; an id
 * written into an HTML block counts too, because a reader can reach it.
 */
export async function pageAnchors(markdown, docs = DOCS) {
  const html = (await markdownRenderer(docs)).render(markdown)
  return new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]))
}

function short(path, root) {
  return path.startsWith(root) ? path.slice(root.length) : path
}

/**
 * Check every link under `root`, so a test can point the rules at a repository
 * it built rather than at this one. Returns the broken targets, the number of
 * Markdown files read, and the number of fragments resolved against an id.
 */
export async function checkDocsLinks(root = ROOT) {
  const docs = join(root, 'docs')
  const failures = []
  let fragments = 0
  let links = 0
  const anchors = new Map()
  const idsOf = async (page) => {
    if (!anchors.has(page)) {
      anchors.set(page, await pageAnchors(readFileSync(page, 'utf8'), docs))
    }
    return anchors.get(page)
  }

  const checkedFiles = collectMarkdownFiles(root)
  for (const file of checkedFiles) {
    for (const target of targetsIn(readFileSync(file, 'utf8'))) {
      if (/^(https?:|mailto:)/.test(target)) continue
      links += 1
      const fragment = fragmentOf(target)

      // A page's own headings, which is the only kind of in-page link here.
      if (target.startsWith('#')) {
        if (fragment) {
          fragments += 1
          if (!(await idsOf(file)).has(fragment)) {
            failures.push(`${short(file, root)} -> ${target} names no anchor the page has`)
          }
        }
        continue
      }

      if (!resolves(file, target, docs)) {
        failures.push(`${short(file, root)} -> ${target}`)
        continue
      }

      // Only a page the site builds has ids to check: an image, a folder or a
      // file outside docs/ resolves without one, and a link to it is not wrong.
      const page = pageFile(file, target, docs)
      if (!fragment || !page?.startsWith(`${docs}${sep}`)) continue
      fragments += 1
      if (!(await idsOf(page)).has(fragment)) {
        failures.push(
          `${short(file, root)} -> ${target} names #${fragment}, which ${short(page, root)} does not have`,
        )
      }
    }
  }

  // A fixture repository can have no VitePress config; this one's nav is
  // checked because it is the only place a link lives outside a page.
  const config = join(docs, '.vitepress/config.ts')
  if (isFile(config)) {
    for (const match of readFileSync(config, 'utf8').matchAll(/link:\s*'([^']+)'/g)) {
      const link = match[1]
      if (!link.startsWith('/')) continue
      if (!resolves(join(docs, 'index.md'), link, docs)) {
        failures.push(`${short(config, root)} -> ${link}`)
      }
    }
  }

  return { failures, files: checkedFiles.length, fragments, links }
}

async function main() {
  const { failures, files, fragments, links } = await checkDocsLinks()
  if (failures.length > 0) {
    console.error(`Broken internal docs links (${failures.length}):\n`)
    for (const failure of failures) console.error(`  ✗ ${failure}`)
    process.exit(1)
  }
  const fragmentNote =
    fragments === 0
      ? 'no #fragment links'
      : `${fragments} #fragment link${fragments === 1 ? '' : 's'}, each an id its target page emits`
  const linkNote = `${links} internal link${links === 1 ? '' : 's'}`
  console.log(`Docs links OK (${files} markdown files checked, ${linkNote}, ${fragmentNote})`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
