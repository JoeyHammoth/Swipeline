import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { generateApiReference } from './api-reference.mjs'

/** A throwaway packages tree; `files` maps a path under it to its contents. */
function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-api-'))
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, 'packages', path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
  return root
}

function manifest(name, description = '') {
  return JSON.stringify({ name, description })
}

function withFixture(files, run) {
  const root = fixture(files)
  try {
    return run(generateApiReference(root))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('documents a bare export of a local declaration under its alias', () => {
  withFixture(
    {
      'demo/package.json': manifest('@demo/core', 'Demo package.'),
      'demo/src/index.ts': [
        'const normalized = (vector: number[]) => vector',
        '',
        '/** Scales a vector to unit length. */',
        'export { normalized as normalizeVector }',
        '',
      ].join('\n'),
    },
    (markdown) => {
      assert.match(markdown, /\| `normalizeVector` \| const \| Scales a vector to unit length\. \|/)
      assert.doesNotMatch(markdown, /`normalized`/)
    },
  )
})

test('documents a bare export of an import from another package', () => {
  withFixture(
    {
      'demo/package.json': manifest('@demo/store'),
      'demo/src/index.ts': [
        "import { compareEvents } from '@demo/core'",
        '',
        'export { compareEvents }',
        '',
      ].join('\n'),
    },
    (markdown) => {
      // The other package is not on disk, so the kind is what is knowable.
      assert.match(markdown, /\| `compareEvents` \| re-export \| {2}\|/)
    },
  )
})

test('resolves a bare export through a relative import', () => {
  withFixture(
    {
      'demo/package.json': manifest('@demo/core'),
      'demo/src/helper.ts': '/** Helps callers. */\nexport function helper(): void {}\n',
      'demo/src/index.ts': [
        "import { helper } from './helper.js'",
        '',
        'export { helper as help }',
        '',
      ].join('\n'),
    },
    (markdown) => {
      assert.match(markdown, /\| `help` \| function \| Helps callers\. \|/)
    },
  )
})

test('still follows a named re-export with a specifier', () => {
  withFixture(
    {
      'demo/package.json': manifest('@demo/core'),
      'demo/src/helper.ts': '/** Helps callers. */\nexport const helper = 1\n',
      'demo/src/index.ts': "export { helper } from './helper.js'\n",
    },
    (markdown) => {
      assert.match(markdown, /\| `helper` \| const \| Helps callers\. \|/)
    },
  )
})

test('does not document an export inside a template literal', () => {
  withFixture(
    {
      'demo/package.json': manifest('@demo/create'),
      'demo/src/index.ts': [
        'const TEMPLATE = `',
        'export const deck = {}',
        'export { hidden }',
        '`',
        'export const template = TEMPLATE',
        '',
      ].join('\n'),
    },
    (markdown) => {
      assert.match(markdown, /\| `template` \| const \|/)
      assert.doesNotMatch(markdown, /`deck`/)
      assert.doesNotMatch(markdown, /`hidden`/)
    },
  )
})
