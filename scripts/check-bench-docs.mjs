/**
 * Keeps the measured-results table on `docs/benchmarks.md` in step with the run
 * recorded in `packages/bench/baseline.json`.
 *
 * The table is transcribed by a person when the baseline moves, and there are
 * two ways for it to go wrong: a stale number left from the previous run, or a
 * margin in the prose that the current numbers no longer produce. `bench.yml`
 * compares runs with each other; nothing looked at the page. This reads both
 * files and compares the cells, the run parameters and the two precision
 * margins, so a pull request that regenerates the baseline has to move the page
 * with it.
 *
 * It takes no measurements, so it cannot fail for a reason the build did not
 * already have to survive.
 *
 * Usage:
 *   pnpm bench:docs
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DOC = 'docs/benchmarks.md'
const BASELINE = 'packages/bench/baseline.json'

/** The table columns after the strategy name, in the order the page writes them. */
const METRICS = [
  ['precisionAtK', 'precision@10'],
  ['regret', 'regret'],
  ['diversity', 'diversity'],
  ['coverage', 'coverage'],
  ['exploration', 'exploration'],
]

/** The run parameters the prose names. */
const PARAMS = ['seed', 'users', 'cards', 'k']

/** One cell, without the markdown that makes `default` and its number bold. */
function plain(cell) {
  return cell.replace(/\*\*/g, '').replace(/`/g, '').trim()
}

/** The `## Measured results` section, up to the next heading. */
export function measuredSection(markdown) {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => line.startsWith('## Measured results'))
  if (start === -1) return undefined
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start, end === -1 ? lines.length : end).join('\n')
}

/** Strategy name to the five metric cells, as the page writes them. */
export function documentedRows(section) {
  const rows = new Map()
  for (const line of section.split('\n')) {
    if (!line.trim().startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map(plain)
    if (cells.length < METRICS.length + 1) continue
    // Skip the header and the `|---|---|` separator.
    if (/^[-\s]*$/.test(cells.join('')) || cells[0].toLowerCase() === 'strategy') continue
    rows.set(cells[0].toLowerCase(), cells.slice(1))
  }
  return rows
}

/** The `seed`/`users`/`cards`/`k` the prose names, if it names them. */
export function documentedParams(section) {
  const call = section.match(/runBenchmark\(\{([^}]*)\}\)/)
  if (!call) return undefined
  const params = {}
  for (const match of call[1].matchAll(/(\w+):\s*(\d+)/g)) params[match[1]] = Number(match[2])
  return params
}

/** The precision margins the prose quotes, as the four numbers it writes. */
export function documentedMargins(section) {
  const text = section.replace(/\*\*/g, '').replace(/\s+/g, ' ')
  const match = text.match(
    /beats random by ([\d.]+) precision@10 \(\+([\d.]+)% relative\) and popularity by ([\d.]+) \(\+([\d.]+)% relative\)/,
  )
  if (!match) return undefined
  return {
    randomDelta: Number(match[1]),
    randomRelative: Number(match[2]),
    popularityDelta: Number(match[3]),
    popularityRelative: Number(match[4]),
  }
}

/**
 * Decimal places a cell shows, or `undefined` when it is not a number. The page
 * rounds for display, so the comparison rounds the recorded value the same way
 * rather than demanding the raw float.
 */
function decimalsOf(cell) {
  const match = /^-?\d+(?:\.(\d+))?$/.exec(cell)
  return match ? (match[1]?.length ?? 0) : undefined
}

/** Compare the page with the recorded run. */
export function checkBenchDocs(root) {
  const problems = []
  const markdown = readFileSync(join(root, DOC), 'utf8')
  const baseline = JSON.parse(readFileSync(join(root, BASELINE), 'utf8'))
  const strategies = baseline.strategies ?? {}

  const section = measuredSection(markdown)
  if (!section) {
    problems.push(`${DOC}: no "## Measured results" section to compare`)
    return { problems }
  }

  const rows = documentedRows(section)
  for (const [name, metrics] of Object.entries(strategies)) {
    const cells = rows.get(name.toLowerCase())
    if (!cells) {
      problems.push(`${DOC}: the measured-results table has no ${name} row`)
      continue
    }
    METRICS.forEach(([metric, label], index) => {
      const documented = cells[index]
      const value = metrics[metric]
      if (typeof value !== 'number' || !Number.isFinite(value)) return
      const decimals = decimalsOf(documented)
      if (decimals === undefined) {
        problems.push(`${DOC}: ${name} ${label} is "${documented}", not a number`)
        return
      }
      if (documented !== value.toFixed(decimals)) {
        problems.push(
          `${DOC}: ${name} ${label} is ${documented}; ${BASELINE} records ${value.toFixed(decimals)}`,
        )
      }
    })
  }
  const recorded = new Set(Object.keys(strategies).map((name) => name.toLowerCase()))
  for (const name of rows.keys()) {
    if (!recorded.has(name)) {
      problems.push(`${DOC}: the measured-results table has a ${name} row; ${BASELINE} does not`)
    }
  }

  const params = documentedParams(section)
  if (!params) {
    problems.push(`${DOC}: no "runBenchmark({ … })" call to compare the run parameters against`)
  } else if (PARAMS.some((key) => params[key] !== baseline[key])) {
    problems.push(
      `${DOC} runs seed ${params.seed}, users ${params.users}, cards ${params.cards}, k ${params.k}; ${BASELINE} records seed ${baseline.seed}, users ${baseline.users}, cards ${baseline.cards}, k ${baseline.k}`,
    )
  }

  const margins = documentedMargins(section)
  if (!margins) {
    problems.push(`${DOC}: no "beats random by … and popularity by …" sentence to compare`)
  } else if (strategies.default && strategies.random && strategies.popularity) {
    const randomDelta = strategies.default.precisionAtK - strategies.random.precisionAtK
    const popularityDelta = strategies.default.precisionAtK - strategies.popularity.precisionAtK
    if (margins.randomDelta !== Number(randomDelta.toFixed(3))) {
      problems.push(
        `${DOC} says the default pipeline beats random by ${margins.randomDelta}; ${BASELINE} makes that ${randomDelta.toFixed(3)}`,
      )
    }
    if (margins.popularityDelta !== Number(popularityDelta.toFixed(3))) {
      problems.push(
        `${DOC} says the default pipeline beats popularity by ${margins.popularityDelta}; ${BASELINE} makes that ${popularityDelta.toFixed(3)}`,
      )
    }
    const randomRelative = Number(((randomDelta / strategies.random.precisionAtK) * 100).toFixed(1))
    if (margins.randomRelative !== randomRelative) {
      problems.push(
        `${DOC} says random is beaten by ${margins.randomRelative}% relative; ${BASELINE} makes that ${randomRelative}%`,
      )
    }
    const popularityRelative = Number(
      ((popularityDelta / strategies.popularity.precisionAtK) * 100).toFixed(1),
    )
    if (margins.popularityRelative !== popularityRelative) {
      problems.push(
        `${DOC} says popularity is beaten by ${margins.popularityRelative}% relative; ${BASELINE} makes that ${popularityRelative}%`,
      )
    }
  }

  return { problems }
}

function main() {
  const unknown = process.argv.slice(2)
  if (unknown.length > 0) {
    console.error(`Unknown argument${unknown.length === 1 ? '' : 's'}: ${unknown.join(' ')}`)
    console.error('Usage: pnpm bench:docs')
    process.exit(2)
  }

  const { problems } = checkBenchDocs(process.cwd())
  if (problems.length > 0) {
    console.error('The benchmark page does not match the recorded run:\n')
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    process.exit(1)
  }

  console.log(
    'Benchmark page matches the baseline: the four strategy rows, the run parameters and both precision margins agree.',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
