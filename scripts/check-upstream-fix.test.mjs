import assert from 'node:assert/strict'
import test from 'node:test'
import { compareReleases, reportLines } from './check-upstream-fix.mjs'

const probe = (violations = []) => ({ version: '1.7.0', violations })

test('a release with no violation in the corrected surfaces can drop the patch', () => {
  const result = compareReleases('1.6.4', '1.7.0', probe())
  assert.equal(result.fixed, true)
  assert.deepEqual(reportLines(result), [
    'vitepress@1.6.4 is pinned; 1.7.0 is the latest release.',
    '→ 1.7.0 carries the fix: bump the pin, drop the patch, and delete the check that guards it.',
  ])
})

test('a release that still fails a rule keeps the patch', () => {
  const result = compareReleases(
    '1.6.4',
    '1.7.0',
    probe([{ id: 'nested-interactive', targets: ['.VPLocalSearchBox'] }]),
  )
  assert.equal(result.fixed, false)
  assert.deepEqual(reportLines(result), [
    'vitepress@1.6.4 is pinned; 1.7.0 is the latest release.',
    '→ keep the patch; 1.7.0 still fails these rules:',
    '  - nested-interactive at .VPLocalSearchBox',
  ])
})

test('reports every remaining violation, in the order axe found them', () => {
  const result = compareReleases(
    '1.6.4',
    '1.7.0',
    probe([
      { id: 'label-content-name-mismatch', targets: ['.VPLocalSearchBox'] },
      { id: 'nested-interactive', targets: ['.VPLocalSearchBox', '.DocSearch-Button'] },
    ]),
  )
  assert.equal(result.fixed, false)
  assert.equal(result.violations.length, 2)
  assert.deepEqual(reportLines(result).slice(2), [
    '  - label-content-name-mismatch at .VPLocalSearchBox',
    '  - nested-interactive at .VPLocalSearchBox, .DocSearch-Button',
  ])
})

test('names an explicitly probed version as one asked for, not as the latest', () => {
  const result = compareReleases(
    '1.6.4',
    '1.6.3',
    probe([{ id: 'nested-interactive', targets: ['.VPLocalSearchBox'] }]),
  )
  assert.equal(
    reportLines({ ...result, requested: true })[0],
    'vitepress@1.6.4 is pinned; this run probed 1.6.3.',
  )
})

test('treats a probe with no results as fixed only when it found nothing', () => {
  assert.equal(compareReleases('1.6.4', '1.7.0', {}).fixed, true)
  assert.equal(compareReleases('1.6.4', '1.7.0', probe().violations).violations.length, 0)
})
