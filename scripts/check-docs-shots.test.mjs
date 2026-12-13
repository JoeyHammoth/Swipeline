import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  TARGETS,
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

/** What a capture measured, in the shape `fingerprintOf` and `shotProblems` read. */
function measured({ width = 1248, height = 1644, text = TEXT } = {}) {
  const captures = {}
  for (const scheme of SCHEMES) {
    captures[scheme] = {}
    for (const target of TARGETS) {
      captures[scheme][target.name] = { width, height, text }
    }
  }
  return captures
}

/** A committed set of pictures and its fingerprint: what `pnpm docs:shots` leaves behind. */
function captured(options) {
  const captures = measured(options)
  const files = {}
  for (const scheme of SCHEMES) {
    for (const target of TARGETS) {
      const { width, height } = captures[scheme][target.name]
      files[`${BRAND}/${target.name}-${scheme}.png`] = png(width, height)
    }
  }
  files[`${BRAND}/${FINGERPRINT}`] = `${JSON.stringify(fingerprintOf(captures), null, 2)}\n`
  return fixture(files)
}

test('the fingerprint records every page and scheme with a size and a text digest', () => {
  const fingerprint = fingerprintOf(measured({ width: 1248 }))
  assert.deepEqual(
    Object.keys(fingerprint.shots),
    TARGETS.map((target) => target.name),
  )
  for (const target of TARGETS) {
    assert.deepEqual(Object.keys(fingerprint.shots[target.name]), ['light', 'dark'])
    assert.equal(fingerprint.shots[target.name].light.width, 1248)
    assert.equal(fingerprint.shots[target.name].light.text, textDigest(TEXT))
  }
  assert.equal(fingerprint.viewport.deviceScaleFactor, 2)
})

test('every captured page embeds both of its files, so a picture cannot land unused', () => {
  for (const target of TARGETS) {
    assert.ok(target.embeds.length > 0, `${target.name} names no page that shows it`)
    const pages = target.embeds.map((path) => readFileSync(join(path), 'utf8')).join('\n')
    for (const scheme of SCHEMES) {
      assert.match(
        pages,
        new RegExp(`/brand/screenshots/${target.name}-${scheme}\\.png`),
        `${target.embeds.join(', ')} does not embed ${target.name}-${scheme}.png`,
      )
    }
  }
})

test('each target is a page of its own, not the same route twice', () => {
  const routes = TARGETS.map((target) => target.route)
  assert.deepEqual(routes, [...new Set(routes)])
  const names = TARGETS.map((target) => target.name)
  assert.deepEqual(names, [...new Set(names)])
  for (const target of TARGETS) assert.ok(target.page.startsWith('docs/'), target.page)
})

test('the digest folds whitespace, so re-wrapping a block is not a new picture', () => {
  assert.equal(textDigest('a\n  b'), textDigest('a b'))
  assert.notEqual(textDigest('a b'), textDigest('a c'))
  assert.equal(textDigest(TEXT).length, 16)
})

test('a committed set that matches the pages has no problems', () => {
  const root = captured()
  try {
    assert.deepEqual(shotProblems(root, measured()), [])
    // Offline — no fresh render — the files still have to agree with the record.
    assert.deepEqual(shotProblems(root), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a missing screenshot is reported with the command that writes it', () => {
  const root = captured()
  try {
    rmSync(join(root, BRAND, 'live-deck-dark.png'))
    const problems = shotProblems(root).join('\n')
    assert.match(problems, /live-deck-dark\.png: missing; run `pnpm docs:shots`/)
    assert.doesNotMatch(problems, /live-deck-light\.png: missing/)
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

test('a fingerprint without a record for a page is a problem', () => {
  const root = captured()
  try {
    const path = join(root, BRAND, FINGERPRINT)
    const fingerprint = JSON.parse(readFileSync(path, 'utf8'))
    delete fingerprint.shots['live-deck']
    writeFileSync(path, JSON.stringify(fingerprint))
    assert.match(shotProblems(root).join('\n'), /no record for the live-deck light shot/)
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

test('the two schemes of one page must be one size', () => {
  const root = captured()
  try {
    writeFileSync(join(root, BRAND, 'live-deck-dark.png'), png(1248, 1600))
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
    writeFileSync(join(root, BRAND, 'live-deck-light.png'), png(1000, 1200))
    assert.match(
      shotProblems(root).join('\n'),
      /records a 1248×1644 live-deck light shot, but the PNG is 1000×1200/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a copy change on a page is what makes its pair stale', () => {
  const root = captured()
  try {
    const live = measured()
    live.light['live-deck'] = { width: 1248, text: TEXT.replace('Like · Later', 'Superlike') }
    live.dark['live-deck'] = live.light['live-deck']
    const problems = shotProblems(root, live).join('\n')
    assert.match(
      problems,
      /docs\/live-deck\.md: the page's text changed since the light shot was taken/,
    )
    assert.match(problems, /run `pnpm docs:shots` and commit the pair/)
    // The playground is untouched, so its pair is not named.
    assert.doesNotMatch(problems, /docs\/playground\.md/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a layout change is caught by the width the page renders at', () => {
  const root = captured()
  try {
    assert.match(
      shotProblems(root, measured({ width: 1100 })).join('\n'),
      /docs\/playground\.md: the page is 1100 px wide now and the light shot is 1248/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a height difference alone is not staleness, because text metrics differ by machine', () => {
  const root = captured()
  try {
    const shorter = measured()
    for (const scheme of SCHEMES) shorter[scheme] = { ...shorter[scheme] }
    for (const scheme of SCHEMES) {
      for (const target of TARGETS) {
        shorter[scheme][target.name] = { ...shorter[scheme][target.name], height: 1500 }
      }
    }
    assert.deepEqual(shotProblems(root, shorter), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the capture writes to the screenshots directory the README and pages use', () => {
  assert.equal(OUT_DIR.endsWith(join('docs', 'public', 'brand', 'screenshots')), true)
})
