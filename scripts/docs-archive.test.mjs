import assert from 'node:assert/strict'
import test from 'node:test'
import { archiveBase, archiveRef, latestV0Tag, tagParts } from './docs-archive.mjs'

test('reads the numeric parts of a v0 tag', () => {
  assert.deepEqual(tagParts('v0.4.1'), [0, 4, 1, 0])
  assert.deepEqual(tagParts('v0.10'), [0, 10, 0, 0])
  assert.equal(tagParts('v1.0.0'), null)
  assert.equal(tagParts('0.4.1'), null)
  assert.equal(tagParts('v0.x'), null)
})

test('picks the newest v0 tag by number, not by string order', () => {
  assert.equal(latestV0Tag(['v0.4.1', 'v0.10.0', 'v0.9.9']), 'v0.10.0')
  assert.equal(latestV0Tag(['v0.4.1', 'v1.0.0', 'v2.1.0']), 'v0.4.1')
  assert.equal(latestV0Tag(['v1.0.0']), null)
  assert.equal(latestV0Tag([]), null)
})

test('keeps tags trimmed and ignores blank lines from git', () => {
  assert.equal(latestV0Tag(['', ' v0.5.0 ', '\n']), 'v0.5.0')
})

test('archives a tag when there is one, the working tree only on request', () => {
  assert.equal(archiveRef(['v0.4.1', 'v0.10.0'], undefined, false), 'v0.10.0')
  assert.equal(archiveRef([], undefined, false), null)
  assert.equal(archiveRef([''], undefined, false), null)
  assert.equal(archiveRef([], undefined, true), 'HEAD')
  assert.equal(archiveRef(['v0.4.1'], undefined, true), 'v0.4.1')
  assert.equal(archiveRef(['v0.4.1'], 'abc123', false), 'abc123')
  assert.equal(archiveRef(['v0.4.1'], '  ', true), 'v0.4.1')
})

test('appends v0 to a project-pages base', () => {
  assert.equal(archiveBase('/Swipeline/'), '/Swipeline/v0/')
  assert.equal(archiveBase('/Swipeline'), '/Swipeline/v0/')
  assert.equal(archiveBase('/'), '/v0/')
})
