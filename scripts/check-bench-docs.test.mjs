import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { checkBenchDocs } from './check-bench-docs.mjs'

const BASELINE = {
  seed: 42,
  users: 20,
  cards: 60,
  k: 10,
  strategies: {
    default: {
      precisionAtK: 0.665,
      regret: 50.44232637207228,
      diversity: 0.055,
      coverage: 0.9666666666666667,
      exploration: 0.39,
    },
    random: {
      precisionAtK: 0.6,
      regret: 58.90576459986556,
      diversity: 0.055,
      coverage: 0.9666666666666667,
      exploration: 0.535,
    },
    popularity: {
      precisionAtK: 0.63,
      regret: 60.44600190699702,
      diversity: 0.04,
      coverage: 0.16666666666666666,
      exploration: 0,
    },
    tagOnly: {
      precisionAtK: 0.595,
      regret: 59.79452466153246,
      diversity: 0.045,
      coverage: 0.16666666666666666,
      exploration: 0.4,
    },
  },
}

const DOC = `# Benchmarks

## What the harness does

Nothing here is compared.

## Measured results (2026-11-26)

\`runBenchmark({ seed: 42, users: 20, cards: 60, k: 10 })\` — 200 picks per
strategy over a 60-card synthetic catalog:

| Strategy | Precision@10 | Regret | Diversity | Coverage | Exploration |
|---|---|---|---|---|---|
| **default** | **0.665** | 50.44 | 0.055 | 0.967 | 0.390 |
| random | 0.600 | 58.91 | 0.055 | 0.967 | 0.535 |
| popularity | 0.630 | 60.45 | 0.040 | 0.167 | 0.000 |
| tagOnly | 0.595 | 59.79 | 0.045 | 0.167 | 0.400 |

The default pipeline beats random by **0.065 precision@10 (+10.8% relative)** and
popularity by **0.035 (+5.6% relative)**, with roughly six times the catalog
coverage of the popularity baseline.
`

function write(root, path, content) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

/** A throwaway repository root holding the page and the baseline. */
function fixture({ markdown = DOC, baseline = BASELINE } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-bench-docs-'))
  write(root, 'docs/benchmarks.md', markdown)
  write(root, 'packages/bench/baseline.json', `${JSON.stringify(baseline, null, 2)}\n`)
  return root
}

function withFixture(run, options) {
  const root = fixture(options)
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('accepts a page that matches the recorded run', () => {
  withFixture((root) => {
    assert.deepEqual(checkBenchDocs(root).problems, [])
  })
})

test('fails when a table cell drifts from the baseline', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md: default precision@10 is 0.660; packages/bench/baseline.json records 0.665',
      ])
    },
    { markdown: DOC.replace('**0.665**', '**0.660**') },
  )
})

test('compares at the number of decimals the page shows', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md: default regret is 50.43; packages/bench/baseline.json records 50.44',
      ])
    },
    { markdown: DOC.replace('| 50.44 |', '| 50.43 |') },
  )
})

test('fails when the prose names a different run', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md runs seed 7, users 20, cards 60, k 10; packages/bench/baseline.json records seed 42, users 20, cards 60, k 10',
      ])
    },
    { markdown: DOC.replace('seed: 42', 'seed: 7') },
  )
})

test('fails when a margin no longer follows from the numbers', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md says the default pipeline beats random by 0.06; packages/bench/baseline.json makes that 0.065',
      ])
    },
    { markdown: DOC.replace('0.065 precision@10', '0.060 precision@10') },
  )
})

test('fails when a percentage no longer follows from the numbers', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md says popularity is beaten by 5.7% relative; packages/bench/baseline.json makes that 5.6%',
      ])
    },
    { markdown: DOC.replace('(+5.6% relative)', '(+5.7% relative)') },
  )
})

test('fails when a strategy row is missing from the table', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md: the measured-results table has no tagOnly row',
      ])
    },
    { markdown: DOC.replace('| tagOnly | 0.595 | 59.79 | 0.045 | 0.167 | 0.400 |\n', '') },
  )
})

test('fails when the page has no measured section left', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md: no "## Measured results" section to compare',
      ])
    },
    {
      markdown: DOC.replace('## Measured results (2026-11-26)', '## Numbers'),
    },
  )
})

test('fails when the run parameters are gone', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkBenchDocs(root).problems, [
        'docs/benchmarks.md: no "runBenchmark({ … })" call to compare the run parameters against',
      ])
    },
    {
      markdown: DOC.replace(
        '`runBenchmark({ seed: 42, users: 20, cards: 60, k: 10 })`',
        'the seeded run',
      ),
    },
  )
})
