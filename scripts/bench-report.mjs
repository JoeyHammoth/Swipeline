/**
 * Records the seeded ranking benchmark and diffs a run against the baseline.
 *
 * `ci.yml` gates pull requests on absolute thresholds. That catches a pipeline
 * that breaks the mechanics, not one that quietly gets worse while staying
 * above them. This adds the comparison the benchmarks page promises: a run is
 * recorded, the numbers on `main` are kept in `packages/bench/baseline.json`,
 * and a pull request gets a comment showing what moved.
 *
 * The benchmark is deterministic for a seed, so a difference is a change in the
 * ranking code, not noise. The nightly job fails when `main` no longer matches
 * the baseline; a pull request is told about the change and updates the file
 * when the change is deliberate.
 *
 * Usage:
 *   node scripts/bench-report.mjs --out packages/bench/baseline.json
 *   node scripts/bench-report.mjs --baseline packages/bench/baseline.json --markdown bench.md
 *
 * The second form also accepts `--fail-on-regression` (nightly only).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Tells this script's pull-request comments apart from everyone else's. */
export const MARKER = '<!-- benchmark-diff -->'

/** The fixed run the gate and the docs page use, so numbers are comparable. */
export const SEEDED = Object.freeze({ seed: 42, users: 20, cards: 60, k: 10 })

/** Where the numbers measured on `main` live. */
export const BASELINE = 'packages/bench/baseline.json'

/**
 * How far the shipped pipeline may fall before it counts as a regression. The
 * benchmark is synthetic, so these are guards, not quality claims; the gate's
 * thresholds stay in `packages/bench/test/gate.test.ts`.
 */
export const TOLERANCE = Object.freeze({
  precisionAtK: 0.02,
  diversity: 0.01,
  coverage: 0.02,
  regret: 2,
})

export const STRATEGIES = Object.freeze(['default', 'random', 'popularity', 'tagOnly'])

/** Run the seeded benchmark through the built package. */
export async function runSeeded() {
  let module
  try {
    module = await import(new URL('../packages/bench/dist/index.js', import.meta.url).href)
  } catch (cause) {
    throw new Error(`Build the workspace first (pnpm build): ${cause.message}`)
  }
  return module.runBenchmark(SEEDED)
}

/** The metrics this script compares, for one strategy. */
export function metricsOf(report, strategy = 'default') {
  const metrics = report.strategies[strategy]
  return {
    precisionAtK: metrics.precisionAtK,
    regret: metrics.regret,
    diversity: metrics.diversity,
    coverage: metrics.coverage,
    exploration: metrics.exploration,
  }
}

function fixed(value) {
  return value.toFixed(3)
}

function signed(value) {
  const rounded = value.toFixed(3)
  return value > 0 ? `+${rounded}` : rounded
}

/**
 * The shipped pipeline against the baseline. Lower-is-better metrics are checked
 * in their own direction, and only `default` is compared: the gate owns the
 * baselines.
 */
export function regressions(current, baseline, tolerance = TOLERANCE) {
  const now = metricsOf(current)
  const before = metricsOf(baseline)
  const found = []

  const lowerIsBetter = [
    { metric: 'regret', drop: now.regret - before.regret, limit: tolerance.regret },
  ]
  for (const { metric, drop, limit } of lowerIsBetter) {
    if (drop > limit) found.push({ metric, from: before[metric], to: now[metric] })
  }

  const higherIsBetter = [
    {
      metric: 'precisionAtK',
      drop: before.precisionAtK - now.precisionAtK,
      limit: tolerance.precisionAtK,
    },
    { metric: 'diversity', drop: before.diversity - now.diversity, limit: tolerance.diversity },
    { metric: 'coverage', drop: before.coverage - now.coverage, limit: tolerance.coverage },
  ]
  for (const { metric, drop, limit } of higherIsBetter) {
    if (drop > limit) found.push({ metric, from: before[metric], to: now[metric] })
  }

  return found
}

/** The run as a markdown table: each strategy, and its distance from `main`. */
export function formatTable(current, baseline) {
  const before = baseline ? metricsOf(baseline) : undefined
  const lines = [
    '| Strategy | Precision@10 | Δ | Regret | Diversity | Coverage | Exploration |',
    '|---|---|---|---|---|---|---|',
  ]
  for (const strategy of STRATEGIES) {
    const metrics = metricsOf(current, strategy)
    const delta =
      strategy === 'default' && before ? signed(metrics.precisionAtK - before.precisionAtK) : '—'
    lines.push(
      `| ${strategy} | ${fixed(metrics.precisionAtK)} | ${delta} | ${fixed(metrics.regret)} | ${fixed(metrics.diversity)} | ${fixed(metrics.coverage)} | ${fixed(metrics.exploration)} |`,
    )
  }
  return lines.join('\n')
}

/** The pull-request comment, or the nightly run's report, as markdown. */
export function renderComment({ current, baseline, runUrl }) {
  const found = regressions(current, baseline)
  const lines = [
    MARKER,
    `## Ranking benchmark (seed ${current.seed}, ${current.users} users, ${current.cards} cards, k=${current.k})`,
    '',
    formatTable(current, baseline),
    '',
  ]

  if (found.length === 0) {
    lines.push(
      'No regression against the baseline on `main`. A deliberate change to the numbers updates `packages/bench/baseline.json` in the same pull request.',
    )
  } else {
    lines.push('**The shipped pipeline regressed against the baseline on `main`:**')
    for (const entry of found) {
      lines.push(
        `- \`${entry.metric}\`: ${fixed(entry.from)} → ${fixed(entry.to)} (beyond the recorded tolerance)`,
      )
    }
    lines.push(
      '',
      'If the trade-off is intended, update `packages/bench/baseline.json` in this pull request and say why in the description.',
    )
  }

  if (runUrl) lines.push('', `Run: ${runUrl}`)
  return lines.join('\n')
}

function usage(message) {
  if (message) console.error(`error: ${message}\n`)
  console.error('Usage:')
  console.error('  node scripts/bench-report.mjs --out <file>')
  console.error(
    '  node scripts/bench-report.mjs --baseline <file> [--markdown <file>] [--fail-on-regression]',
  )
  process.exit(2)
}

function parseArgs(args) {
  const options = { failOnRegression: false }
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--fail-on-regression') {
      options.failOnRegression = true
      continue
    }
    if (argument === '--out' || argument === '--baseline' || argument === '--markdown') {
      const value = args[index + 1]
      if (!value || value.startsWith('--')) usage(`${argument} needs a path`)
      options[argument.slice(2)] = value
      index += 1
      continue
    }
    usage(`unknown argument: ${argument}`)
  }
  if (!options.out && !options.baseline) usage('nothing to do: pass --out or --baseline')
  return options
}

function write(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  console.log(`Wrote ${path}`)
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const current = await runSeeded()

  if (options.out) {
    write(options.out, `${JSON.stringify(current, null, 2)}\n`)
  }

  if (!options.baseline) {
    console.log(formatTable(current))
    return
  }

  const baseline = JSON.parse(readFileSync(options.baseline, 'utf8'))
  const runUrl =
    process.env.GITHUB_RUN_ID && process.env.GITHUB_REPOSITORY
      ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined
  const comment = renderComment({ current, baseline, runUrl })

  if (options.markdown) write(options.markdown, `${comment}\n`)
  else console.log(`\n${comment}`)

  if (process.env.GITHUB_STEP_SUMMARY) {
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${comment}\n`, { flag: 'a' })
  }

  const found = regressions(current, baseline)
  if (found.length > 0) {
    console.error(
      `\n${found.length} metric${found.length === 1 ? '' : 's'} regressed against ${join(BASELINE)}.`,
    )
    if (options.failOnRegression) process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
