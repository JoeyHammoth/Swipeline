/**
 * The docs suite is served at a deploy base that is not `/`, so a spec that writes
 * the base into a URL is asserting where the site happens to live today rather than
 * what it does. It also hides a real failure on case-insensitive filesystems: a
 * misspelt base resolves locally and 404s in CI, which is how a run here spent time
 * on a "PAGE NOT FOUND" that never existed on Linux.
 *
 * Navigation is relative to `baseURL`; assertions compare a pathname suffix. This
 * check fails when a spec names the base itself.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const SPEC_DIR = 'e2e/docs'

/** The site's deploy base, as it appears in the config and in the built pages. */
export const SITE_BASE = '/Swipeline'

/**
 * Lines that name the deploy base inside a string, which is what a spec must not do.
 * Comments are allowed to mention it — the ADR and the config both do — so only
 * quoted occurrences count.
 */
export function baseLiterals(source) {
  const isComment = (line) => /^\s*(\/\/|\/\*|\*)/.test(line)
  return source
    .split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => !isComment(line) && /['"`][^'"`]*\/Swipeline\//.test(line))
    .map(({ line, number }) => ({ number, line: line.trim() }))
}

/** Every offending line in the specs under `dir`, tagged with its file. */
export function checkDocsSpecs(dir = SPEC_DIR) {
  const problems = []
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.spec.ts'))) {
    const source = readFileSync(join(dir, file), 'utf8')
    for (const { number, line } of baseLiterals(source)) {
      problems.push(`${join(dir, file)}:${number}: ${line}`)
    }
  }
  return problems
}

function main() {
  const problems = checkDocsSpecs()
  if (problems.length > 0) {
    console.error(`The docs specs name the deploy base (${SITE_BASE}/) instead of using baseURL:\n`)
    for (const problem of problems) console.error(`  ${problem}`)
    console.error('\nNavigate with a relative path and compare a pathname suffix.')
    process.exitCode = 1
    return
  }
  console.log('Docs specs navigate relative to baseURL and name no deploy base.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
