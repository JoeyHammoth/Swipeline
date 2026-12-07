import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTaxonomy, taxonomyDrift } from './check-arxiv-taxonomy.mjs'

const PAGE = `<!doctype html>
<html>
  <body>
    <h3>Archive Name (Archive ID)</h3>
    <h4>Category Name<br>
    <div class="column is-one-fifth">
      <h4>cs.AI <span>(Artificial Intelligence)</span></h4>
    </div>
    <div class="column is-one-fifth">
      <h4>cs.LG <span>(Machine Learning)</span></h4>
    </div>
    <div class="column is-one-fifth">
      <h4>eess.SY <span>(Systems and Control)</span></h4>
    </div>
    <div class="column is-one-fifth">
      <h4>gr-qc <span>(General Relativity and Quantum Cosmology)</span></h4>
    </div>
  </body>
</html>`

test('reads the category headings and ignores the legend', () => {
  assert.deepEqual(parseTaxonomy(PAGE), ['cs.AI', 'cs.LG', 'eess.SY', 'gr-qc'])
})

test('keeps a category whose name is also an archive', () => {
  // `gr-qc` has no subcategories, so arXiv lists it as one heading; it is a
  // category a reader can filter on, unlike the group archives (`cs`, `math`).
  assert.ok(parseTaxonomy(PAGE).includes('gr-qc'))
})

test('drops a heading repeated by the accordion markup', () => {
  assert.deepEqual(parseTaxonomy(`${PAGE}<h4>cs.AI <span>(again)</span></h4>`), [
    'cs.AI',
    'cs.LG',
    'eess.SY',
    'gr-qc',
  ])
})

test('finds nothing in a page that has changed shape', () => {
  assert.deepEqual(parseTaxonomy('<html><body><p>Maintenance</p></body></html>'), [])
})

test('reports what the list is missing and what it still carries', () => {
  const drift = taxonomyDrift(['cs.AI', 'cs.LG', 'nlin.PS'], ['cs.AI', 'cs.LG', 'cs.SF'])
  assert.deepEqual(drift, { missing: ['nlin.PS'], stale: ['cs.SF'] })
})
