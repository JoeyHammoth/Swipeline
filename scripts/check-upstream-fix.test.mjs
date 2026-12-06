import assert from 'node:assert/strict'
import test from 'node:test'
import { compareReleases, reportLines } from './check-upstream-fix.mjs'

const FIXED = {
  'VPLocalSearchBox.vue': `<div role="dialog" aria-modal="true" :aria-label="buttonText">\n  <span class="visually-hidden">up arrow</span>\n</div>`,
  'VPNavBarSearchButton.vue': `.DocSearch-Button .DocSearch-Button-Key:last-child::after {`,
  'VPSidebarItem.vue': `<div\n  class="caret"\n  aria-hidden="true"\n>`,
}

test('a release that carries every correction can drop the patch', () => {
  const result = compareReleases('1.6.4', '1.7.0', FIXED)
  assert.equal(result.fixed, true)
  assert.deepEqual(result.findings, [])
  assert.deepEqual(reportLines(result), [
    'vitepress@1.6.4 is pinned; 1.7.0 is the latest release.',
    '→ 1.7.0 carries every correction: bump the pin, drop the patch, and delete the check that guards it.',
  ])
})

test('a release that still has a defect keeps the patch', () => {
  const result = compareReleases('1.6.4', '1.7.0', {
    ...FIXED,
    'VPLocalSearchBox.vue': `<div role="button" aria-modal="true" :aria-label="buttonText">\n  <span class="visually-hidden">up arrow</span>\n</div>`,
  })
  assert.equal(result.fixed, false)
  assert.deepEqual(result.findings, [
    'VPLocalSearchBox.vue: the dialog root is a dialog is missing',
  ])
  assert.deepEqual(reportLines(result), [
    'vitepress@1.6.4 is pinned; 1.7.0 is the latest release.',
    '→ keep the patch; 1.7.0 still gets this wrong:',
    '  - VPLocalSearchBox.vue: the dialog root is a dialog is missing',
  ])
})

test('names a component the release no longer ships', () => {
  const { 'VPSidebarItem.vue': _dropped, ...rest } = FIXED
  const result = compareReleases('1.6.4', '2.0.0', rest)
  assert.equal(result.fixed, false)
  assert.deepEqual(result.findings, ['VPSidebarItem.vue: the component is not in the release'])
})

test('reports every correction a release regresses', () => {
  const result = compareReleases('1.6.4', '1.7.0', {
    ...FIXED,
    'VPNavBarSearchButton.vue': `<kbd class="DocSearch-Button-Key">K</kbd>`,
  })
  assert.deepEqual(result.findings, [
    'VPNavBarSearchButton.vue: the shortcut keycap is drawn by CSS is missing',
    'VPNavBarSearchButton.vue: the keycap text is out of the accessible name is back',
  ])
})
