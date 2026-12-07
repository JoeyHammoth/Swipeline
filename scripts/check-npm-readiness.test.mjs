import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  alreadyFollowedUp,
  collect,
  comment,
  FOLLOWUP_MARKER,
  fingerprint,
  followupComment,
  MARKER,
  markerFingerprint,
  shouldComment,
  summary,
  templateUnblocked,
  writeStepSummary,
} from './check-npm-readiness.mjs'

/** A throwaway repository root holding one empty `packages` directory. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-readiness-'))
  mkdirSync(join(root, 'packages'), { recursive: true })
  return root
}

function addPackage(root, dir, manifest) {
  const target = join(root, 'packages', dir)
  mkdirSync(target, { recursive: true })
  writeFileSync(
    join(target, 'package.json'),
    JSON.stringify({ version: '1.0.0', publishConfig: { access: 'public' }, ...manifest }),
  )
}

function withFixture(run) {
  const root = fixture()
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const state = (overrides = {}) => ({
  total: 2,
  published: 1,
  missing: [{ name: '@swipeline/b', version: '1.0.0' }],
  scopes: [{ scope: '@swipeline', name: 'swipeline', state: 'missing' }],
  date: '2026-12-06',
  ...overrides,
})

test('collect counts registry answers and the scopes the names belong to', () => {
  withFixture((root) => {
    addPackage(root, 'a', { name: '@swipeline/a' })
    addPackage(root, 'b', { name: '@swipeline/b' })
    addPackage(root, 'hidden', { name: '@swipeline/hidden', private: true })
    addPackage(root, 'cli', { name: 'create-swipeline' })

    const asked = []
    const result = collect(root, {
      lookup: (name) => (name === '@swipeline/a' ? 'published' : 'missing'),
      scope: (name) => {
        asked.push(name)
        return { scope: name, name: name.slice(1), state: 'missing' }
      },
    })

    assert.equal(result.total, 3, 'private packages are not published')
    assert.equal(result.published, 1)
    assert.deepEqual(
      result.missing.map((entry) => entry.name),
      ['@swipeline/b', 'create-swipeline'],
    )
    assert.deepEqual(asked, ['@swipeline'], 'an unscoped package has no scope to check')
  })
})

test('fingerprint changes with each fact it reports', () => {
  const base = fingerprint(state())
  assert.equal(base, 'published=1/2 @swipeline:missing')
  assert.notEqual(base, fingerprint(state({ published: 2 })))
  assert.notEqual(
    base,
    fingerprint(state({ scopes: [{ scope: '@swipeline', name: 'swipeline', state: 'exists' }] })),
  )
  assert.equal(
    fingerprint(
      state({ scopes: [{ scope: '@swipeline', name: 'swipeline', state: { error: 'x' } }] }),
    ),
    'published=1/2 @swipeline:unknown',
    'an npm failure is not reported as a missing scope',
  )
})

test('summary states the blocker and the missing versions', () => {
  const text = summary(state())
  assert.match(text, /Nothing is published yet.*0?1 of 2?|1 of 2 manifest versions resolve/)
  assert.match(text, /`@swipeline` scope \| does not exist \(`npm org ls swipeline` → 404\)/)
  assert.match(text, /Missing: `@swipeline\/b@1\.0\.0`/)
})

test('summary reports a finished publish differently', () => {
  const text = summary(state({ published: 2, missing: [], scopes: [] }))
  assert.match(text, /Every manifest version resolves on npm/)
  assert.doesNotMatch(text, /Missing:/)
})

test('comment carries the marker and the fingerprint it was judged by', () => {
  const body = comment(state())
  assert.ok(body.startsWith(MARKER))
  assert.equal(markerFingerprint(body), fingerprint(state()))
})

test('step summary appends the readable half, without the markers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-summary-'))
  const file = join(dir, 'summary.md')
  try {
    writeStepSummary(file, state())
    writeStepSummary(file, state({ published: 2, missing: [] }))
    const written = readFileSync(file, 'utf8')
    assert.match(written, /## npm readiness \(2026-12-06\)/)
    assert.match(written, /Every manifest version resolves on npm/)
    assert.doesNotMatch(written, /npm-readiness|fingerprint:/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a comment is posted only when the answer changed', () => {
  const current = fingerprint(state())
  assert.equal(shouldComment('', current), true, 'no previous comment is worth one')
  assert.equal(shouldComment(current, current), false)
  assert.equal(shouldComment('published=0/2 @swipeline:missing', current), true)
})

test('the template nudge waits for a complete publish, not a partial one', () => {
  assert.equal(templateUnblocked(state({ published: 0 })), false)
  assert.equal(templateUnblocked(state({ published: 1 })), false)
  assert.equal(templateUnblocked(state({ published: 2, missing: [] })), true)
  assert.equal(
    templateUnblocked({ published: 0, total: 0 }),
    false,
    'an empty workspace resolves nothing',
  )
})

test('the template nudge carries its own marker and names the condition', () => {
  const body = followupComment({ total: 31 })
  assert.ok(body.startsWith(FOLLOWUP_MARKER))
  assert.match(body, /31 of 31/)
  assert.doesNotMatch(body, new RegExp(MARKER.slice(4, -3)), 'not the readiness comment')
})

test('the template nudge is posted once, whichever comments are there', () => {
  assert.equal(alreadyFollowedUp([]), false)
  assert.equal(alreadyFollowedUp(['## npm readiness (2026-12-07)']), false)
  assert.equal(alreadyFollowedUp(['notes', followupComment({ total: 31 })]), true)
})
