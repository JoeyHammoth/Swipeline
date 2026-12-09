import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  checkDocsLinks,
  collectMarkdownFiles,
  fragmentOf,
  htmlTargetsIn,
  pageAnchors,
  pageFile,
  resolves,
} from './check-docs-links.mjs'

const ROOT = new URL('..', import.meta.url).pathname

test('resolves directory link to ../packages/ via README.md', () => {
  assert.equal(resolves(join(ROOT, 'adapters', 'README.md'), '../packages/'), true)
})

test('rejects broken relative link from CONTRIBUTING.md', () => {
  assert.equal(
    resolves(join(ROOT, 'CONTRIBUTING.md'), '../docs/adr/0014-biome-lint-format.md'),
    false,
  )
})

test('resolves site-absolute link against docs/', () => {
  assert.equal(resolves(join(ROOT, 'README.md'), '/roadmap'), true)
})

test('checks every RFC page, because an RFC links into docs/', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-docs-links-'))
  try {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' })
    mkdirSync(join(dir, 'rfcs'), { recursive: true })
    writeFileSync(join(dir, 'rfcs', '0005-proposal.md'), '[ADR](/adr/0014-biome-lint-format)\n')

    const files = collectMarkdownFiles(dir)
    assert.deepEqual(files, [join(dir, 'rfcs', '0005-proposal.md')])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  // A site-absolute link inside an RFC resolves against docs/ just like one in a
  // docs page, which is the case that was silent before rfcs/ was walkable.
  const rfc = join(ROOT, 'rfcs', '0001-card-and-swipe-event-schemas.md')
  assert.equal(resolves(rfc, '/contributing/rfcs'), true)
  assert.equal(resolves(rfc, '/no-such-page'), false)
})

test('checks example READMEs, whose table links sibling folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-docs-links-'))
  try {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' })
    mkdirSync(join(dir, 'examples', 'papers-html'), { recursive: true })
    const readme = join(dir, 'examples', 'README.md')
    writeFileSync(readme, '| [`papers-html`](./papers-html) |\n')

    assert.deepEqual(collectMarkdownFiles(dir), [readme])
    // The folder exists and is the intended target, so the link resolves even
    // though it has no README of its own.
    assert.equal(resolves(readme, './papers-html'), true)
    assert.equal(resolves(readme, './no-such-example'), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('does not treat a site-absolute directory as a page', () => {
  // A nav link has to name a page: docs/architecture/ holds pages but no index,
  // and the directory allowance above must not leak into site-absolute links.
  assert.equal(resolves(join(ROOT, 'README.md'), '/architecture/'), false)
})

test('takes heading ids from VitePress, so a leading digit is prefixed', async () => {
  const ids = await pageAnchors(
    '## 3. Form factor\n\n## 5.8.1 Making it framework agnostic\n\n## 17.3 Name check\n',
  )
  assert.ok(ids.has('_3-form-factor'))
  assert.equal(ids.has('3-form-factor'), false)
  assert.ok(ids.has('_5-8-1-making-it-framework-agnostic'))
  assert.ok(ids.has('_17-3-name-check'))
})

test('a repeated heading is suffixed, and inline markup contributes its text', async () => {
  const ids = await pageAnchors('## Dupe\n\n## Dupe\n\n## `pnpm docs:links` and [links](/x)\n')
  assert.deepEqual([...ids], ['dupe', 'dupe-1', 'pnpm-docs-links-and-links'])
})

test('reads raw HTML targets, and leaves a fenced example alone', () => {
  const markdown = [
    '<a href="https://example.com/a">A</a>',
    '<img src="/brand/logo.png">',
    '```html',
    '<a href="https://example.com/fenced">x</a>',
    '```',
  ].join('\n')
  assert.deepEqual(htmlTargetsIn(markdown), ['https://example.com/a', '/brand/logo.png'])
})

test('reads the fragment a link names, decoded and only when it names one', () => {
  assert.equal(fragmentOf('/reference/a11y-audit#known-gaps'), 'known-gaps')
  assert.equal(fragmentOf('/reference/a11y-audit#'), undefined)
  assert.equal(fragmentOf('/reference/a11y-audit'), undefined)
  assert.equal(fragmentOf('#token-contrast'), 'token-contrast')
})

test('finds the Markdown page a fragment belongs to, and stops at a non-page', () => {
  const from = join(ROOT, 'docs', 'roadmap.md')
  assert.equal(
    pageFile(from, '/reference/stability#security-fixes'),
    join(ROOT, 'docs', 'reference', 'stability.md'),
  )
  assert.equal(pageFile(from, '../CONTRIBUTING.md#setup'), join(ROOT, 'CONTRIBUTING.md'))
  assert.equal(pageFile(from, '/brand/icons8/open-source-and-coding.png'), undefined)
  assert.equal(pageFile(from, '/no-such-page'), undefined)
})

test('checks a whole fixture repository, fragments included', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-docs-links-'))
  try {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' })
    mkdirSync(join(dir, 'docs', 'guide'), { recursive: true })
    mkdirSync(join(dir, 'docs', 'public', 'brand'), { recursive: true })
    writeFileSync(join(dir, 'docs', 'public', 'brand', 'logo.png'), '')
    writeFileSync(
      join(dir, 'docs', 'index.md'),
      [
        '# Home',
        '',
        '[in page](#home)',
        '[in page, missing](#missing)',
        '[page, present](/guide#present)',
        '[page, missing](/guide#absent)',
        '[an image](/brand/logo.png#whatever)',
        '',
      ].join('\n'),
    )
    writeFileSync(join(dir, 'docs', 'guide', 'index.md'), '# Guide\n\n## Present\n')

    const { failures, files, fragments, links } = await checkDocsLinks(dir)
    assert.equal(files, 2)
    // Every internal target, including the two that fail and the image.
    assert.equal(links, 5)
    // The image's fragment is not a fragment of a page, so it is not counted.
    assert.equal(fragments, 4)
    assert.deepEqual(failures, [
      '/docs/index.md -> #missing names no anchor the page has',
      '/docs/index.md -> /guide#absent names #absent, which /docs/guide/index.md does not have',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ignores untracked root Markdown files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-docs-links-'))
  try {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' })
    writeFileSync(join(dir, 'README.md'), '# Tracked\n')
    execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'ignore' })
    writeFileSync(join(dir, 'scratch-notes.md'), '[broken](./does-not-exist.md)\n')

    const files = collectMarkdownFiles(dir)
    assert.deepEqual(files, [join(dir, 'README.md')])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
