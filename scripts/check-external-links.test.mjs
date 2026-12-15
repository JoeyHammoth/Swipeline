import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  checkExternalLinks,
  externalTargets,
  SKIPPED_HOSTS,
  skipLines,
} from './check-external-links.mjs'

const A = 'https://example.com/a'
const B = 'https://example.com/b'

/** A throwaway repository with one docs page whose links are `targets`. */
function withFixture(targets, run) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-external-links-'))
  try {
    mkdirSync(join(root, 'docs'), { recursive: true })
    const file = join(root, 'docs', 'page.md')
    writeFileSync(file, `${targets.map((target) => `[link](${target})`).join('\n')}\n`)
    return run({ root, files: [file] })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** A fetch that answers with the status in `statuses`, 200 otherwise. */
const answering =
  (statuses = {}) =>
  async (url) => ({
    status: statuses[url] ?? 200,
    body: null,
  })

test('accepts a target that answers, whatever the redirect ended at', async () => {
  await withFixture([A, B], async ({ files, root }) => {
    const result = await checkExternalLinks({ files, root, fetchImpl: answering({ [B]: 301 }) })
    assert.deepEqual(result.failures, [])
    assert.equal(result.checked, 2)
    assert.equal(result.answered, 2)
  })
})

test('names a dead target once, with the page that links it', async () => {
  await withFixture([A, A], async ({ files, root }) => {
    const { failures, checked } = await checkExternalLinks({
      files,
      root,
      fetchImpl: answering({ [A]: 404 }),
    })
    assert.equal(checked, 1)
    assert.deepEqual(failures, [`${A} answered 404 (linked from /docs/page.md)`])
  })
})

test('names every page a dead target appears on', () => {
  const a = join('docs', 'a.md')
  const b = join('docs', 'b.md')
  const targets = externalTargets([a, b], (path) =>
    path === a ? `[x](${A})\n` : `[x](${A}) [y](${B})\n`,
  )
  assert.deepEqual(targets.get(A), [a, b])
  assert.deepEqual(targets.get(B), [b])
})

test('skips a host that refuses automated requests, and says it did', async () => {
  const refused = 'https://icons8.com/icon/abc'
  await withFixture([refused, A], async ({ files, root }) => {
    let calls = 0
    const { failures, skipped, answered } = await checkExternalLinks({
      files,
      root,
      fetchImpl: async () => {
        calls += 1
        return { status: 200, body: null }
      },
    })
    assert.equal(calls, 1)
    assert.deepEqual(failures, [])
    assert.deepEqual(
      skipped.map((entry) => entry.host),
      ['icons8.com'],
    )
    assert.equal(answered, 1)
  })
})

test('leaves the domain that does not exist yet to the issue that tracks it', () => {
  assert.match(SKIPPED_HOSTS.get('swipeline.dev'), /#18/)
})

test('names each skipped host with the reason and how many links wait on it', () => {
  const skipped = [
    { host: 'icons8.com', url: 'https://icons8.com/icon/a' },
    { host: 'icons8.com', url: 'https://icons8.com/icon/b' },
    { host: 'swipeline.dev', url: 'https://swipeline.dev/' },
  ]
  assert.deepEqual(skipLines(skipped), [
    `  icons8.com: 2 links — ${SKIPPED_HOSTS.get('icons8.com')}`,
    `  swipeline.dev: 1 link — ${SKIPPED_HOSTS.get('swipeline.dev')}`,
  ])
})

test('treats a network error as unreachable, not as a pass', async () => {
  await withFixture([A], async ({ files, root }) => {
    const { failures } = await checkExternalLinks({
      files,
      root,
      fetchImpl: async () => {
        throw new Error('boom')
      },
    })
    assert.deepEqual(failures, [
      `${A} could not be reached (Error: boom) (linked from /docs/page.md)`,
    ])
  })
})

test('checks a raw HTML anchor too, but not one shown as an example', async () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-external-links-'))
  try {
    mkdirSync(join(root, 'docs'), { recursive: true })
    const file = join(root, 'docs', 'page.md')
    writeFileSync(
      file,
      [`<a href="${A}">a</a>`, '```html', `<a href="${B}">b</a>`, '```', ''].join('\n'),
    )

    const { checked } = await checkExternalLinks({
      files: [file],
      root,
      fetchImpl: answering(),
    })
    assert.equal(checked, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('skips a localhost link and a session-only project board, saying why', async () => {
  const local = 'http://localhost:5173/Swipeline/playground'
  const board = 'https://github.com/users/someone/projects/12'
  await withFixture([local, board, A], async ({ files, root }) => {
    let calls = 0
    const { failures, skipped, checked } = await checkExternalLinks({
      files,
      root,
      fetchImpl: async () => {
        calls += 1
        return { status: 200, body: null }
      },
    })
    assert.equal(calls, 1, 'neither skipped link is requested')
    assert.deepEqual(failures, [])
    assert.equal(checked, 3)
    assert.deepEqual(
      skipped.map((entry) => entry.host),
      ['localhost:5173', 'github.com'],
    )
    assert.match(skipped[0].reason, /starts locally/)
    assert.match(skipped[1].reason, /signed-in/)
  })
})

test('prints a per-link skip reason instead of falling back to no reason', () => {
  const skipped = [
    { host: 'localhost:5173', url: 'http://localhost:5173/x', reason: 'starts locally' },
  ]
  assert.deepEqual(skipLines(skipped), ['  localhost:5173: 1 link — starts locally'])
})

test('checks external targets only', async () => {
  await withFixture(['#top', '/guide', 'https://example.com/x'], async ({ files, root }) => {
    const { checked } = await checkExternalLinks({ files, root, fetchImpl: answering() })
    assert.equal(checked, 1)
  })
})
