import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareLists, parseValues, valueDrift } from './check-themealdb-values.mjs'

test('reads one field of a list response, deduplicated and sorted', () => {
  const json = {
    meals: [
      { strArea: 'Italian', strCountry: 'Italy' },
      { strArea: 'Dominican' },
      { strArea: 'Dominican' },
      { strArea: '  ' },
      { strCountry: 'nowhere' },
      { strArea: 42 },
    ],
  }
  assert.deepEqual(parseValues(json, 'strArea'), ['Dominican', 'Italian'])
  assert.deepEqual(parseValues(null, 'strArea'), [])
})

test('reports what the API publishes and what the list still carries', () => {
  assert.deepEqual(compareLists(['a', 'b'], ['b', 'c']), { missing: ['a'], stale: ['c'] })
})

test('a complete list fails on a missing value, a curated one does not', () => {
  const published = ['Beef', 'Chicken', 'Seafood']
  const complete = valueDrift(published, ['Beef', 'Chicken'])
  assert.equal(complete.failure, true)
  assert.deepEqual(complete.missing, ['Seafood'])

  const curated = valueDrift(published, ['Beef', 'Chicken'], { curated: true })
  assert.equal(curated.failure, false)
  assert.deepEqual(curated.missing, ['Seafood'])
})

test('a curated list still fails when it offers a retired value', () => {
  const drift = valueDrift(['Italian'], ['Italian', 'Atlantean'], { curated: true })
  assert.equal(drift.failure, true)
  assert.deepEqual(drift.stale, ['Atlantean'])
})
