import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  BUDGET_BYTES,
  FINGERPRINT,
  fingerprintOf,
  OUT_DIR,
  SCHEMES,
  shotProblems,
  textDigest,
} from './capture-docs-shots.mjs'

const BRAND = join('docs', 'public', 'brand', 'screenshots')
const TEXT = 'Swipeline\n  A book card\n\nLike · Later'

/** A PNG header of the requested size, plus `extra` bytes, which is all the checker reads. */
function png(width, height, extra = 0) {
  const bytes = Buffer.alloc(24 + extra)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12)
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return bytes
}

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-shots-'))
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }
  return root
}

/** A committed pair and its fingerprint: what `pnpm docs:shots` leaves behind. */
function captured(width = 1248, height = 1644, text = TEXT) {
  const shots = {}
  for (const scheme of SCHEMES) shots[scheme] = { width, height, text }
  return fixture({
    [`${BRAND}/playground-light.png`]: png(width, height),
    [`${BRAND}/playground-dark.png`]: png(width, height),
    [`${BRAND}/${FINGERPRINT}`]: `${JSON.stringify(fingerprintOf(shots), null, 2)}\n`,
  })
}

function live(width = 1248, text = TEXT) {
  const shots = {}
  for (const scheme of SCHEMES) shots[scheme] = { width, text }
  return shots
}

test('the fingerprint records both schemes with their size and a text digest', () => {
  const fingerprint = fingerprintOf(live(1248))
  assert.deepEqual(Object.keys(fingerprint.shots), ['light', 'dark'])
  assert.equal(fingerprint.shots.light.width, 1248)
  assert.equal(fingerprint.shots.light.text, textDigest(TEXT))
  assert.equal(fingerprint.viewport.deviceScaleFactor, 2)
})

test('the digest folds whitespace, so re-wrapping a block is not a new picture', () => {
  assert.equal(textDigest('a\n  b'), textDigest('a b'))
  assert.notEqual(textDigest('a b'), textDigest('a c'))
  assert.equal(textDigest(TEXT).length, 16)
})

test('a committed pair that matches the page has no problems', () => {
  const root = captured()
  try {
    assert.deepEqual(shotProblems(root, live()), [])
    // Offline — no fresh render — the files still have to agree with the record.
    assert.deepEqual(shotProblems(root), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a missing screenshot is reported with the command that writes it', () => {
  const root = captured()
  try {
    rmSync(join(root, BRAND, 'playground-dark.png'))
    const problems = shotProblems(root).join('\n')
    assert.match(problems, /playground-dark\.png: missing; run `pnpm docs:shots`/)
    assert.doesNotMatch(problems, /playground-light/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a missing or unreadable fingerprint is a problem, not a pass', () => {
  const root = captured()
  try {
    rmSync(join(root, BRAND, FINGERPRINT))
    assert.match(shotProblems(root).join('\n'), /fingerprint\.json: missing/)
    writeFileSync(join(root, BRAND, FINGERPRINT), '{ not json')
    assert.match(shotProblems(root).join('\n'), /fingerprint\.json: is not valid JSON/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a capture over the budget is a problem, not a warning', () => {
  const root = captured()
  try {
    writeFileSync(join(root, BRAND, 'playground-light.png'), png(1248, 1644, BUDGET_BYTES))
    assert.match(shotProblems(root).join('\n'), /over the 600 KB budget/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the two schemes must be one size', () => {
  const root = captured()
  try {
    writeFileSync(join(root, BRAND, 'playground-dark.png'), png(1248, 1600))
    assert.match(
      shotProblems(root).join('\n'),
      /the two schemes are different sizes \(1248×1644 vs 1248×1600\)/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a PNG replaced by hand disagrees with the fingerprint', () => {
  const root = captured()
  try {
    writeFileSync(join(root, BRAND, 'playground-light.png'), png(1000, 1200))
    assert.match(
      shotProblems(root).join('\n'),
      /records a 1248×1644 light shot, but the PNG is 1000×1200/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a copy change on the playground is what makes the pair stale', () => {
  const root = captured()
  try {
    const problems = shotProblems(
      root,
      live(1248, TEXT.replace('Like · Later', 'Superlike · Later')),
    ).join('\n')
    assert.match(problems, /the playground's text changed since the light shot was taken/)
    assert.match(problems, /run `pnpm docs:shots` and commit the pair/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a layout change is caught by the width the page renders at', () => {
  const root = captured()
  try {
    assert.match(
      shotProblems(root, live(1100)).join('\n'),
      /is 1100 px wide now and the light shot is 1248/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a height difference alone is not staleness, because text metrics differ by machine', () => {
  const root = captured()
  try {
    const shorter = live()
    for (const scheme of SCHEMES) shorter[scheme].height = 1500
    assert.deepEqual(shotProblems(root, shorter), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the capture writes to the screenshots directory the README and quickstart use', () => {
  assert.equal(OUT_DIR.endsWith(join('docs', 'public', 'brand', 'screenshots')), true)
})
