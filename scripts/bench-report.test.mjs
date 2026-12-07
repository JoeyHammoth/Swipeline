import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatTable,
  MARKER,
  metricsOf,
  regressions,
  renderComment,
  SEEDED,
  TOLERANCE,
} from './bench-report.mjs'

const metrics = (overrides = {}) => ({
  precisionAtK: 0.665,
  timeToFirstLike: 1.5,
  regret: 50.44,
  diversity: 0.055,
  coverage: 0.967,
  exploration: 0.39,
  picks: 200,
  likes: 133,
  ...overrides,
})

const report = (defaults = {}, others = {}) => ({
  ...SEEDED,
  strategies: {
    default: metrics(defaults),
    random: metrics({ precisionAtK: 0.6, ...others.random }),
    popularity: metrics({ precisionAtK: 0.63, ...others.popularity }),
    tagOnly: metrics({ precisionAtK: 0.595, ...others.tagOnly }),
  },
})

test('metricsOf keeps the compared metrics and ignores the counters', () => {
  assert.deepEqual(metricsOf(report()), {
    precisionAtK: 0.665,
    regret: 50.44,
    diversity: 0.055,
    coverage: 0.967,
    exploration: 0.39,
  })
})

test('regressions is empty for an unchanged run', () => {
  assert.deepEqual(regressions(report(), report()), [])
})

test('regressions ignores movement inside the tolerance', () => {
  assert.deepEqual(regressions(report({ precisionAtK: 0.65 }), report()), [])
  assert.deepEqual(regressions(report({ diversity: 0.05 }), report()), [])
})

test('regressions reports each metric that fell beyond its tolerance', () => {
  const found = regressions(
    report({ precisionAtK: 0.6, diversity: 0.03, coverage: 0.9, regret: 60 }),
    report(),
  )
  assert.deepEqual(found.map((entry) => entry.metric).sort(), [
    'coverage',
    'diversity',
    'precisionAtK',
    'regret',
  ])
  assert.deepEqual(
    found.find((entry) => entry.metric === 'precisionAtK'),
    { metric: 'precisionAtK', from: 0.665, to: 0.6 },
  )
})

test('regressions treats a higher regret as worse, not better', () => {
  assert.equal(
    regressions(report({ regret: 40 }), report()).length,
    0,
    'less regret is an improvement',
  )
  assert.equal(regressions(report({ regret: 55 }), report()).length, 1)
})

test('tolerances only apply to the shipped pipeline', () => {
  const worseBaselines = report({}, { random: { precisionAtK: 0.9 } })
  assert.deepEqual(
    regressions(report(), worseBaselines),
    [],
    'the gate owns the baseline strategies',
  )
})

test('formatTable shows the delta for the shipped pipeline and a dash for the rest', () => {
  const table = formatTable(report({ precisionAtK: 0.7 }), report())
  assert.match(table, /\| default \| 0\.700 \| \+0\.035 \|/)
  assert.match(table, /\| random \| 0\.600 \| — \|/)
})

test('the comment carries the marker, the table and the run link', () => {
  const body = renderComment({
    current: report(),
    baseline: report(),
    runUrl: 'https://github.com/JoeyHammoth/Swipeline/actions/runs/1',
  })
  assert.ok(body.startsWith(MARKER))
  assert.match(body, /No regression against the baseline on `main`/)
  assert.match(body, /packages\/bench\/baseline\.json/)
  assert.match(body, /actions\/runs\/1/)
})

test('the comment names each regression and how to record it', () => {
  const body = renderComment({ current: report({ precisionAtK: 0.6 }), baseline: report() })
  assert.match(body, /regressed against the baseline/)
  assert.match(body, /`precisionAtK`: 0\.665 → 0\.600/)
  assert.match(body, /update `packages\/bench\/baseline\.json`/)
})

test('the seeded run is the one the gate and the docs page quote', () => {
  assert.deepEqual(SEEDED, { seed: 42, users: 20, cards: 60, k: 10 })
  assert.ok(TOLERANCE.precisionAtK > 0)
})
