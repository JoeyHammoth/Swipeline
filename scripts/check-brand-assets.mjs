/**
 * The brand assets a reader sees are committed files with budgets, and nothing
 * else in the repository would notice them drifting.
 *
 * A docs build fails on a broken *import*, not on an `<img src>` in Markdown or
 * a `<picture>` pair in a README, so a renamed banner or a deleted icon reaches
 * production as a blank box. This checks four things a redesign gets wrong:
 *
 * 1. Every brand asset a page references exists in `docs/public/brand/`.
 * 2. The banner pair is within the size budget (40 KB, section 19.4), both halves
 *    are the same 1280 × 320 design and carry the same alt text, so a rewrite of
 *    one scheme cannot silently leave the other stale.
 * 3. The social preview is the 1280 × 640 PNG GitHub recommends and stays under
 *    its 1 MB limit, which is a hard rejection at upload time.
 * 4. No Icons8 artwork is served again: the earlier illustrations were removed
 *    for licence and consistency reasons, and one pasted back in would
 *    reintroduce both. Prose that records the removal is fine; a reference to
 *    the host or to a `brand/icons8/` file is not.
 *
 * Each icon under `icons/` must also be used; an orphan is what a half-finished
 * redesign leaves behind.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('..', import.meta.url).pathname
export const BRAND = 'docs/public/brand'

/** Section 19.4: a 1280 × 320 banner stays under ~40 KB. */
export const BANNER_MAX_BYTES = 40 * 1024
export const SOCIAL_MAX_BYTES = 1024 * 1024
export const SOCIAL_SIZE = { width: 1280, height: 640 }

/** The host the artwork came from, and the directory it used to sit in. */
const ICONS8_REFERENCE = /icons8\.com|brand\/icons8\//i

/** PNG width and height from the IHDR chunk every PNG starts with. */
export function pngSize(bytes) {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/** The `width`/`height` an SVG declares, when it declares both as numbers. */
export function svgSize(svg) {
  const tag = /<svg[\s>][\s\S]*?>/.exec(svg)?.[0] ?? ''
  const width = /\swidth="([\d.]+)(?:px)?"/.exec(tag)?.[1]
  const height = /\sheight="([\d.]+)(?:px)?"/.exec(tag)?.[1]
  return width && height ? { width: Number(width), height: Number(height) } : undefined
}

/**
 * Every brand asset path a document refers to, as a path inside the brand
 * directory. Three spellings reach the same file: the repository-relative path a
 * README uses, the site-absolute path a docs page uses, and the raw URL a wiki
 * or a package README needs.
 */
export function brandTargets(markdown) {
  const targets = new Set()
  const pattern =
    /(?:docs\/public\/brand\/|\/brand\/|brand\/)([\w@./-]+\.(?:svg|png|webp|jpe?g|gif))/g
  for (const match of markdown.matchAll(pattern)) targets.add(match[1])
  return [...targets]
}

/** Files that may reference a brand asset, from git when the tree is a repository. */
export function documentFiles(root) {
  let tracked
  try {
    tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean)
  } catch {
    tracked = undefined
  }
  if (tracked) {
    return tracked
      .filter((file) => /\.(md|vue|ts)$/.test(file))
      .map((file) => join(root, file))
      .filter(existsSync)
  }
  const out = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'dist', 'test-results'].includes(entry.name)) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.(md|vue|ts)$/.test(entry.name)) out.push(path)
    }
  }
  walk(root)
  return out
}

/** Problems with the assets under `root`, each naming the file and the rule. */
export function brandProblems(root = ROOT) {
  const problems = []
  const brandDir = join(root, BRAND)
  const assetPath = (target) => join(brandDir, target)

  if (!existsSync(brandDir)) {
    return [`${BRAND}: missing`]
  }

  // 1. A reference to a file that is not there is a broken image on a page.
  const referenced = new Set()
  for (const file of documentFiles(root)) {
    const where = relative(root, file)
    for (const target of brandTargets(readFileSync(file, 'utf8'))) {
      referenced.add(target)
      if (!existsSync(assetPath(target))) {
        problems.push(`${where}: references ${BRAND}/${target}, which does not exist`)
      }
    }
  }

  // 2. The banner pair: both schemes, one design, within budget.
  const banners = ['banner-light.svg', 'banner-dark.svg']
  const alt = new Set()
  const design = new Set()
  for (const name of banners) {
    const file = assetPath(name)
    if (!existsSync(file)) {
      problems.push(`${BRAND}/${name}: missing; the README banner pair needs both schemes`)
      continue
    }
    const svg = readFileSync(file, 'utf8')
    alt.add(/aria-label="([^"]*)"/.exec(svg)?.[1] ?? '')
    const size = svgSize(svg)
    design.add(size ? `${size.width}×${size.height}` : 'none')
    if (!size) problems.push(`${BRAND}/${name}: declares no numeric width and height`)
    const bytes = statSync(file).size
    if (bytes > BANNER_MAX_BYTES) {
      problems.push(
        `${BRAND}/${name}: ${Math.round(bytes / 1024)} KB, over the ${BANNER_MAX_BYTES / 1024} KB banner budget`,
      )
    }
  }
  if (alt.size > 1) problems.push(`${BRAND}/banner-*.svg: the two schemes carry different alt text`)
  if (design.size > 1) {
    problems.push(
      `${BRAND}/banner-*.svg: the two schemes are different designs (${[...design].join(' vs ')})`,
    )
  }

  // 3. The social preview is uploaded by hand, so the upload is the only check.
  const social = assetPath('social-preview.png')
  if (!existsSync(social)) {
    problems.push(
      `${BRAND}/social-preview.png: missing; it is what Settings → Social preview uploads`,
    )
  } else {
    const bytes = readFileSync(social)
    const size = pngSize(bytes)
    if (size.width !== SOCIAL_SIZE.width || size.height !== SOCIAL_SIZE.height) {
      problems.push(
        `${BRAND}/social-preview.png: ${size.width}×${size.height}, GitHub wants ${SOCIAL_SIZE.width}×${SOCIAL_SIZE.height}`,
      )
    }
    if (bytes.length > SOCIAL_MAX_BYTES) {
      problems.push(
        `${BRAND}/social-preview.png: ${Math.round(bytes.length / 1024)} KB, over GitHub's 1 MB limit`,
      )
    }
  }

  // 4. Every icon is used by something; an orphan is a redesign left unfinished.
  const iconsDir = join(brandDir, 'icons')
  if (existsSync(iconsDir)) {
    for (const icon of readdirSync(iconsDir).sort()) {
      if (!referenced.has(`icons/${icon}`)) {
        problems.push(`${BRAND}/icons/${icon}: not referenced by any page or README`)
      }
    }
  }

  // 5. The removed Icons8 artwork stays removed.
  for (const file of documentFiles(root)) {
    if (ICONS8_REFERENCE.test(readFileSync(file, 'utf8'))) {
      problems.push(
        `${relative(root, file)}: points at Icons8; that artwork was replaced with authored SVGs`,
      )
    }
  }

  return problems
}

async function main() {
  const problems = brandProblems()
  if (problems.length > 0) {
    console.error(`Brand assets drifted (${problems.length}):\n`)
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    process.exit(1)
  }
  const iconsDir = join(ROOT, BRAND, 'icons')
  const icons = existsSync(iconsDir) ? readdirSync(iconsDir).length : 0
  console.log(
    `Brand assets OK (banner light/dark pair, social preview, ${icons} icons, every reference resolves).`,
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main()
}
