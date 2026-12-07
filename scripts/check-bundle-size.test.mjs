import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { BUDGETS, formatTable, measure, measureAll, overBudget } from './check-bundle-size.mjs'

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-size-'))
  for (const [file, content] of Object.entries(files)) {
    const target = join(root, file)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, content)
  }
  return root
}

function withFixture(files, run) {
  const root = fixture(files)
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const budget = { package: '@swipeline/test', file: 'dist/index.js', maxGzip: 100 }

test('measure reports the raw and gzipped sizes of the built file', () => {
  const content = 'export const answer = 42\n'.repeat(40)
  withFixture({ 'dist/index.js': content }, (root) => {
    const row = measure(root, budget)
    assert.equal(row.raw, Buffer.byteLength(content))
    assert.equal(row.gzip, gzipSync(Buffer.from(content), { level: 9 }).byteLength)
    assert.equal(row.package, '@swipeline/test')
    assert.equal(row.maxGzip, 100)
  })
})

test('measure fails loudly when the build is missing', () => {
  withFixture({}, (root) => {
    assert.throws(() => measure(root, budget), /ENOENT/)
  })
})

test('overBudget flags only the rows above their own budget', () => {
  const rows = [
    { ...budget, gzip: 100 },
    { ...budget, package: '@swipeline/over', gzip: 101 },
    { ...budget, package: '@swipeline/under', gzip: 20 },
  ]
  assert.deepEqual(
    overBudget(rows).map((row) => row.package),
    ['@swipeline/over'],
    'equal to the budget is within it',
  )
})

test('measureAll keeps the declared order and measures each file', () => {
  withFixture({ 'a.js': 'a', 'b.js': 'bb' }, (root) => {
    const rows = measureAll(root, [
      { package: 'a', file: 'a.js', maxGzip: 10 },
      { package: 'b', file: 'b.js', maxGzip: 10 },
    ])
    assert.deepEqual(
      rows.map((row) => row.package),
      ['a', 'b'],
    )
    assert.ok(rows[1].raw > rows[0].raw)
  })
})

test('formatTable states the measured size, the budget and the verdict', () => {
  const table = formatTable([
    { ...budget, file: 'dist/index.js', gzip: 1024, maxGzip: 2048 },
    { ...budget, package: '@swipeline/over', gzip: 3072, maxGzip: 2048 },
  ])
  assert.match(
    table,
    /\| @swipeline\/test \| `dist\/index\.js` \| 1\.00 kB \| 2\.00 kB \(within\) \|/,
  )
  assert.match(table, /@swipeline\/over \| `dist\/index\.js` \| 3\.00 kB \| 2\.00 kB \(over\)/)
})

test('the committed budgets name real build outputs with positive room', () => {
  for (const entry of BUDGETS) {
    assert.match(entry.file, /^packages\//, `${entry.package} measures a built file`)
    assert.ok(entry.maxGzip > 0, `${entry.package} has a budget`)
  }
  assert.equal(
    new Set(BUDGETS.map((entry) => entry.file)).size,
    BUDGETS.length,
    'each budget measures one file',
  )
})
