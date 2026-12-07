/**
 * Compares the arXiv adapter's published categories with arXiv's own taxonomy.
 *
 * The list is a snapshot, so a category arXiv adds becomes a pick that 400s and
 * one it retires becomes a pick that returns nothing. This reads
 * https://arxiv.org/category_taxonomy — whose `<h4>` headings are the subject
 * categories — and reports what the list is missing or still carries.
 *
 * Network-dependent, so it is not part of `pnpm test`. Run it when arXiv
 * announces a taxonomy change and before a release.
 *
 * Usage: pnpm arxiv:taxonomy [--url <taxonomy page>]
 */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PAGE = 'https://arxiv.org/category_taxonomy'
const SOURCE = fileURLToPath(
  new URL('../packages/adapter-arxiv/src/categories.ts', import.meta.url),
)

/**
 * The categories on arXiv's taxonomy page. Every one is a heading like
 * `<h4>cs.AI <span>(Artificial Intelligence)</span></h4>`; an archive with no
 * subcategories is a heading too (`gr-qc`), which is why a value need not have a
 * dot. The page's legend headings start with a capital, so the lower-case pattern
 * is what separates a category from prose.
 */
export function parseTaxonomy(html) {
  const ids = [...html.matchAll(/<h4>\s*([a-z-]+(?:\.[A-Za-z-]+)?)[\s<]/g)].map((match) => match[1])
  return [...new Set(ids)].sort()
}

/** What the page publishes that the adapter does not, and the other way round. */
export function taxonomyDrift(published, declared) {
  const has = new Set(declared)
  const seen = new Set(published)
  return {
    missing: published.filter((id) => !has.has(id)),
    stale: declared.filter((id) => !seen.has(id)),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = process.argv.indexOf('--url')
  const url = flag === -1 ? PAGE : process.argv[flag + 1]
  const response = await fetch(url)
  if (!response.ok) {
    console.error(`arxiv-taxonomy: ${url} answered ${response.status}`)
    process.exitCode = 1
  } else {
    const published = parseTaxonomy(await response.text())
    if (published.length === 0) {
      // A page that parses to nothing has changed shape; saying "no drift" here
      // would be a lie wearing a green check.
      console.error(
        `arxiv-taxonomy: no categories found at ${url}; the page may have changed shape`,
      )
      process.exitCode = 1
    } else {
      const { ARXIV_CATEGORIES } = await import(SOURCE)
      const { missing, stale } = taxonomyDrift(published, ARXIV_CATEGORIES)
      if (missing.length === 0 && stale.length === 0) {
        console.log(
          `arXiv taxonomy matches (${published.length} categories, all published by the adapter).`,
        )
      } else {
        for (const id of missing) {
          console.error(`- missing from categories.ts: ${id} (arXiv publishes it)`)
        }
        for (const id of stale) {
          console.error(`- no longer published: ${id} (categories.ts still lists it)`)
        }
        console.error(
          `arxiv-taxonomy: ${missing.length} missing, ${stale.length} stale; the adapter accepts ${ARXIV_CATEGORIES.length} values, arXiv publishes ${published.length}`,
        )
        process.exitCode = 1
      }
    }
  }
}
