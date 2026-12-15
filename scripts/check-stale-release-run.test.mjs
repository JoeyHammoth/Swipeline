import assert from 'node:assert/strict'
import test from 'node:test'
import {
  comment,
  fingerprint,
  heldRuns,
  MARKER,
  markerFingerprint,
  queueState,
  shouldComment,
  summary,
} from './check-stale-release-run.mjs'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const hoursAgo = (hours) => new Date(NOW - hours * 3_600_000).toISOString()

function run(overrides = {}) {
  return {
    id: 100,
    name: 'Release',
    path: '.github/workflows/release.yml',
    status: 'waiting',
    head_sha: 'bf3f825000000000000000000000000000000000',
    html_url: 'https://github.com/JoeyHammoth/Swipeline/actions/runs/100',
    created_at: hoursAgo(30),
    ...overrides,
  }
}

test('keeps only held Release runs, oldest first, with their age', () => {
  const held = heldRuns(
    [
      run({ id: 1, created_at: hoursAgo(30) }),
      run({ id: 2, status: 'pending', created_at: hoursAgo(48) }),
      run({ id: 3, status: 'completed', conclusion: 'success', created_at: hoursAgo(99) }),
      run({ id: 4, name: 'CI', path: '.github/workflows/ci.yml', created_at: hoursAgo(50) }),
      run({ id: 5, created_at: hoursAgo(2) }),
    ],
    { now: NOW },
  )
  assert.deepEqual(
    held.map((entry) => [entry.id, entry.status, Math.round(entry.ageHours)]),
    [
      [2, 'pending', 48],
      [1, 'waiting', 30],
      [5, 'waiting', 2],
    ],
  )
  assert.equal(held[0].sha, 'bf3f825')
})

test('splits held runs into stale and still fresh at the threshold', () => {
  const state = queueState(
    [
      run({ id: 1, created_at: hoursAgo(30) }),
      run({ id: 2, created_at: hoursAgo(2) }),
      run({ id: 3, status: 'pending', created_at: hoursAgo(24) }),
    ],
    { now: NOW, staleHours: 24 },
  )
  assert.deepEqual(
    state.stale.map((entry) => entry.id),
    [1, 3],
  )
  assert.equal(state.held.length, 3)
})

test('the fingerprint changes only when the stale set does', () => {
  const stale = queueState([run({ id: 1, created_at: hoursAgo(30) })], {
    now: NOW,
  })
  const withFresh = queueState(
    [run({ id: 1, created_at: hoursAgo(30) }), run({ id: 2, created_at: hoursAgo(1) })],
    { now: NOW },
  )
  assert.equal(fingerprint(stale), 'stale=1:waiting')
  assert.equal(fingerprint(withFresh), fingerprint(stale))
  assert.notEqual(
    fingerprint(
      queueState([run({ id: 9, status: 'pending', created_at: hoursAgo(30) })], { now: NOW }),
    ),
    fingerprint(stale),
  )
  assert.equal(fingerprint(queueState([], { now: NOW })), 'stale=none')
})

test('the summary names the stale run and says how long it has sat', () => {
  const state = queueState([run({ id: 49281407992, created_at: hoursAgo(72) })], { now: NOW })
  const text = summary(state, '2026-12-15')
  assert.match(text, /## Release queue \(2026-12-15\)/)
  assert.match(text, /1 Release run has been in the queue for 24 hours or more/)
  assert.match(
    text,
    /\[49281407992\]\(https:\/\/github\.com\/JoeyHammoth\/Swipeline\/actions\/runs\/100\)/,
  )
  assert.match(text, /\| waiting \| 3 days \| `bf3f825` \|/)
  assert.match(text, /gh run cancel <id>/)
})

test('a clear queue and a fresh prompt read differently from a stale one', () => {
  assert.match(
    summary(queueState([], { now: NOW }), '2026-12-15'),
    /No Release run is waiting or pending/,
  )
  assert.match(
    summary(queueState([run({ created_at: hoursAgo(1) })], { now: NOW }), '2026-12-15'),
    /No Release run has sat in the queue for 24 hours or more \(1 held right now\)/,
  )
})

test('the comment carries its marker and the fingerprint it was judged by', () => {
  const state = queueState([run({ created_at: hoursAgo(30) })], { now: NOW })
  const body = comment(state, '2026-12-15')
  assert.ok(body.startsWith(MARKER))
  assert.equal(markerFingerprint(body), fingerprint(state))
})

test('comments on a new or changed stale set, or when it clears, never silently', () => {
  assert.equal(shouldComment('', 'stale=none'), false, 'no stale run yet is not news')
  assert.equal(shouldComment('', 'stale=1:waiting'), true)
  assert.equal(shouldComment('stale=1:waiting', 'stale=1:waiting'), false)
  assert.equal(shouldComment('stale=1:waiting', 'stale=1:waiting,2:pending'), true)
  assert.equal(
    shouldComment('stale=1:waiting', 'stale=none'),
    true,
    'the queue clearing speaks once',
  )
  assert.equal(shouldComment('stale=none', 'stale=none'), false)
})
