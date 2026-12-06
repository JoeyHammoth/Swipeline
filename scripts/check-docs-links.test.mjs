import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { collectMarkdownFiles, resolves } from './check-docs-links.mjs'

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
