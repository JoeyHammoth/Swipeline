/**
 * Keeps docs/reference/api-surface.md and the workspace in step.
 *
 * The freeze table is prose, so `pnpm api:docs` cannot see it: that command
 * regenerates the reference and CI diffs it, and a package that never appears in
 * the table still has a reference section. The result was a new package shipping
 * unclassified while the page's own "thirty packages" line quietly disagreed with
 * `packages/` — found by adding one.
 *
 * Two things are checked. Every package with a source entry has exactly one row,
 * and no row names something that is not a package. The prose counts — packages in
 * words, exports in digits — match what the tree and the generated reference say.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateApiReference } from './api-reference.mjs'

const ROOT = new URL('..', import.meta.url).pathname
const PAGE = 'docs/reference/api-surface.md'
const SECTION = '## Classification'
const NEXT_SECTION = '## What the review changed'

const LEVELS = new Set(['contract', 'supported', 'internal', 'decision'])

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const TEENS = [
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** `31` → `thirty-one`. The page spells the package count out, so the check does too. */
export function numberWord(n) {
  if (n < 10) return ONES[n] ?? String(n)
  if (n < 20) return TEENS[n - 10] ?? String(n)
  if (n < 100) {
    const tens = TENS[Math.floor(n / 10)]
    return n % 10 === 0 ? String(tens) : `${tens}-${ONES[n % 10]}`
  }
  return String(n)
}

/** Packages that have a public entry point, which is what the reference documents. */
export function surfacePackages(root = ROOT) {
  const dir = join(root, 'packages')
  const names = []
  for (const entry of readdirSync(dir)) {
    let manifest
    try {
      manifest = JSON.parse(readFileSync(join(dir, entry, 'package.json'), 'utf8'))
    } catch {
      continue
    }
    const hasEntry = ['src/index.ts', 'src/index.tsx'].some((file) =>
      existsSync(join(dir, entry, file)),
    )
    if (hasEntry && manifest.name) names.push(manifest.name)
  }
  return names.sort()
}

export function surfaceProblems(root = ROOT) {
  const problems = []
  const page = readFileSync(join(root, PAGE), 'utf8')
  const start = page.indexOf(SECTION)
  const end = page.indexOf(NEXT_SECTION)
  if (start === -1 || end === -1 || end < start) {
    return [
      `${PAGE}: cannot find the classification table between "${SECTION}" and "${NEXT_SECTION}"`,
    ]
  }
  const table = page.slice(start, end)
  const records = [...table.matchAll(/^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|$/gm)].map(
    (match) => ({
      name: match[1],
      level: match[2].replace(/[*`]/g, '').trim(),
      exceptions: match[3],
    }),
  )
  const rows = records.map((record) => record.name)

  const packages = surfacePackages(root)
  const seen = new Set()
  for (const record of records) {
    if (!LEVELS.has(record.level)) {
      problems.push(
        `${record.name}: default level "${record.level}" is not contract, supported, internal or decision`,
      )
    }
  }
  for (const row of rows) {
    if (seen.has(row)) problems.push(`${row}: listed twice in the table`)
    seen.add(row)
    if (!packages.includes(row)) {
      problems.push(`${row}: has a row but is not a workspace package with a source entry`)
    }
  }
  for (const name of packages) {
    if (!seen.has(name)) {
      problems.push(`${name}: no row in the table, so its exports are unclassified`)
    }
  }

  const reference = generateApiReference(root)
  // Every exception names a symbol from the package's section in the generated
  // reference. A renamed export leaves the table promising a symbol nobody can
  // import, and the table's own promise of a counted surface hides it.
  const referenceSymbols = new Map()
  let section
  for (const line of reference.split('\n')) {
    const heading = line.match(/^## `([^`]+)`$/)
    if (heading) {
      section = heading[1]
      referenceSymbols.set(section, new Set())
      continue
    }
    const row = line.match(/^\| `([^`]+)` \|/)
    if (row && section) referenceSymbols.get(section).add(row[1])
  }
  for (const record of records) {
    if (record.exceptions.trim() === '—') continue
    for (const group of record.exceptions.split(';')) {
      const [names, exceptionLevel] = group.split(':')
      if (!names?.trim() || !exceptionLevel?.trim()) {
        problems.push(
          `${record.name}: cannot read the exception cell "${record.exceptions.trim()}"`,
        )
        continue
      }
      for (const name of names
        .split(',')
        .map((entry) => entry.replace(/[`*\s]/g, ''))
        .filter(Boolean)) {
        const symbols = referenceSymbols.get(record.name)
        if (!symbols) {
          problems.push(
            `${record.name}: has an exception (\`${name}\`) but no section in the reference`,
          )
          break
        }
        if (!symbols.has(name)) {
          problems.push(
            `${record.name}: exception \`${name}\` is not a symbol in the generated reference`,
          )
        }
      }
    }
  }

  // `component` is the Svelte binding's compiled default export, the one kind that is
  // not a TypeScript declaration.
  const exportRow = /^\| `[^`]+` \| (?:const|function|class|interface|type|enum|component) \|/gm
  const exportsCount = [...reference.matchAll(exportRow)].length

  const counts = page.match(/([A-Za-z]+(?:-[A-Za-z]+)?) packages, (\d+) exports/)
  if (!counts) {
    problems.push(`${PAGE}: no "N packages, N exports" line to check`)
  } else {
    const [, word, digits] = counts
    if (word.toLowerCase() !== numberWord(packages.length)) {
      problems.push(
        `count: page says "${word}" packages, the workspace has ${packages.length} (${numberWord(packages.length)})`,
      )
    }
    if (Number(digits) !== exportsCount) {
      problems.push(`count: page says ${digits} exports, the reference has ${exportsCount}`)
    }
  }
  for (const match of page.matchAll(/(\d+) exports/g)) {
    if (Number(match[1]) !== exportsCount) {
      problems.push(
        `count: page says ${match[1]} exports elsewhere, the reference has ${exportsCount}`,
      )
    }
  }
  return problems
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = surfaceProblems()
  if (problems.length === 0) {
    const packages = surfacePackages().length
    console.log(`API surface OK (${packages} packages classified).`)
  } else {
    for (const problem of problems) console.error(`- ${problem}`)
    process.exitCode = 1
  }
}
