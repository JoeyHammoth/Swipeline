/**
 * Gzipped size budget for the packages whose weight a browser actually pays.
 *
 * The design plan (§15.1) asks for an enforced budget set after a measured
 * build; the numbers below come from the build on 2026-12-07 and leave room for
 * small additions, not for a dependency or a stage arriving unnoticed. Sizes are
 * measured after gzip, because that is what a browser downloads from a CDN.
 *
 * Usage: node scripts/check-bundle-size.mjs
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

/**
 * `maxGzip` is the budget, in bytes. `packages/react/dist/index.js` re-exports
 * from the workspace packages rather than bundling them, so this is the code the
 * binding itself adds.
 */
export const BUDGETS = Object.freeze([
  { package: '@swipeline/core', file: 'packages/core/dist/index.js', maxGzip: 7_000 },
  { package: '@swipeline/react', file: 'packages/react/dist/index.js', maxGzip: 2_600 },
  { package: '@swipeline/react stylesheet', file: 'packages/react/styles.css', maxGzip: 1_100 },
])

/** One budget row, measured. Throws when the file is missing (build first). */
export function measure(root, budget) {
  const bytes = readFileSync(join(root, budget.file))
  return {
    ...budget,
    raw: bytes.byteLength,
    gzip: gzipSync(bytes, { level: 9 }).byteLength,
  }
}

/** Every budget row, measured in the order the list declares. */
export function measureAll(root, budgets = BUDGETS) {
  return budgets.map((budget) => measure(root, budget))
}

/** The rows over budget. Empty means pass. */
export function overBudget(rows) {
  return rows.filter((row) => row.gzip > row.maxGzip)
}

function kb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`
}

/** A markdown table for the job log and the pull request. */
export function formatTable(rows) {
  const lines = ['| Package | File | Gzipped | Budget |', '|---|---|---|---|']
  for (const row of rows) {
    const state = row.gzip > row.maxGzip ? 'over' : 'within'
    lines.push(
      `| ${row.package} | \`${row.file}\` | ${kb(row.gzip)} | ${kb(row.maxGzip)} (${state}) |`,
    )
  }
  return lines.join('\n')
}

function main() {
  const args = process.argv.slice(2)
  if (args.length > 0) {
    console.error(`Unknown argument${args.length === 1 ? '' : 's'}: ${args.join(' ')}`)
    console.error('Usage: node scripts/check-bundle-size.mjs')
    process.exit(2)
  }

  let rows
  try {
    rows = measureAll(process.cwd())
  } catch (cause) {
    const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined
    if (code === 'ENOENT') {
      console.error('A dist file is missing; run `pnpm build` before checking bundle size.')
      process.exit(1)
    }
    throw cause
  }

  console.log(formatTable(rows))
  const over = overBudget(rows)
  if (over.length > 0) {
    console.error('\nOver budget:')
    for (const row of over) {
      console.error(`  ✗ ${row.package}: ${kb(row.gzip)} > ${kb(row.maxGzip)}`)
    }
    console.error(
      '\nShrink the change, or raise the budget in scripts/check-bundle-size.mjs with the reason in the pull request.',
    )
    process.exit(1)
  }
  console.log('\nEvery package is within its gzipped budget.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
