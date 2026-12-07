import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  archiveBase,
  archiveLabel,
  archiveRef,
  documentedPages,
  latestV0Tag,
  tagParts,
  UNRELEASED_LABEL,
} from './docs-archive.mjs'

const workflow = (name) =>
  readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')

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

test('a tag build is labelled with its tag, a HEAD snapshot with the placeholder', () => {
  assert.equal(archiveLabel('v0.9.9', undefined), 'v0.9.9')
  assert.equal(archiveLabel('HEAD', undefined), UNRELEASED_LABEL)
  assert.equal(archiveLabel('HEAD', '  '), UNRELEASED_LABEL)
  assert.equal(archiveLabel('HEAD', 'hand-made'), 'hand-made')
  assert.equal(archiveLabel('v0.9.9', ' hand-made '), 'hand-made')
})

// The archive is built from a tag only during a deploy, and a checkout that does
// not fetch tags makes it silently fall back to nothing. The browser suite passes
// --fallback-head, so its own green run cannot notice that.
test('workflows that build the archive fetch tags and full history', () => {
  for (const name of ['docs.yml', 'docs-site.yml']) {
    assert.match(workflow(name), /fetch-depth: 0/, `${name} must fetch tags for the archive`)
  }
})

test('the deploy archives a tag, never the working tree', () => {
  const deploy = workflow('docs.yml')
  assert.match(deploy, /pnpm docs:archive/)
  assert.doesNotMatch(deploy, /--fallback-head/)
})

test('lists the page each markdown file in the docs tree builds', () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-docs-'))
  try {
    for (const dir of ['reference', '.vitepress', 'public/brand']) {
      mkdirSync(join(root, dir), { recursive: true })
    }
    for (const file of [
      'index.md',
      'reference/config.md',
      'reference/index.md',
      '.vitepress/config.md',
      'public/brand/ATTRIBUTION.md',
    ]) {
      writeFileSync(join(root, file), '')
    }
    // `index.md` is the site root, a nested `index.md` is a directory page, and a
    // markdown file under `public/` is copied verbatim *and* built as a page, so
    // all three are pages a reader can open.
    assert.deepEqual(documentedPages(root), [
      'index.html',
      'public/brand/ATTRIBUTION.html',
      'reference/config.html',
      'reference/index.html',
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('appends v0 to a project-pages base', () => {
  assert.equal(archiveBase('/Swipeline/'), '/Swipeline/v0/')
  assert.equal(archiveBase('/Swipeline'), '/Swipeline/v0/')
  assert.equal(archiveBase('/'), '/v0/')
})
