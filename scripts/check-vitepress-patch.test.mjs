import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { addedLines, checkVitepressPatch, patchedEntry } from './check-vitepress-patch.mjs'

const WORKSPACE = 'pnpm-workspace.yaml'

const PATCHED = {
  'VPLocalSearchBox.vue': `<div role="dialog" aria-modal="true" :aria-label="buttonText">\n  <span class="visually-hidden">up arrow</span>\n</div>`,
  'VPNavBarSearchButton.vue': `.DocSearch-Button .DocSearch-Button-Key:last-child::after {`,
  'VPSidebarItem.vue': `<div\n  class="caret"\n  aria-hidden="true"\n>`,
}

const PATCH = `diff --git a/${'dist/client/theme-default/components/VPSidebarItem.vue'} b/x
--- a/x
+++ b/x
@@ -1 +1 @@
-        role="button"
+        aria-hidden="true"
`

function fixture(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-patch-'))
  const files = {
    [WORKSPACE]: `packages:\n  - 'packages/*'\n\npatchedDependencies:\n  vitepress@1.6.4: patches/vitepress@1.6.4.patch\n`,
    'node_modules/vitepress/package.json': JSON.stringify({ name: 'vitepress', version: '1.6.4' }),
    'patches/vitepress@1.6.4.patch': PATCH,
    ...Object.fromEntries(
      Object.entries(PATCHED).map(([name, source]) => [
        `node_modules/vitepress/dist/client/theme-default/components/${name}`,
        source,
      ]),
    ),
    ...overrides,
  }
  for (const [path, content] of Object.entries(files)) {
    if (content === null) continue
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}

function withFixture(assertions, overrides = {}) {
  const root = fixture(overrides)
  try {
    assertions(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('accepts an installed, applied patch', () => {
  withFixture((root) => {
    assert.deepEqual(checkVitepressPatch(root).problems, [])
  })
})

test('reads the patched vitepress entry and ignores other keys', () => {
  assert.deepEqual(
    patchedEntry(
      `overrides:\n  vitepress: 1.6.4\n\npatchedDependencies:\n  vitepress@1.6.4: patches/vitepress@1.6.4.patch\n  vite@8.0.0: patches/vite.patch\nnext:\n  key: 1\n`,
    ),
    { version: '1.6.4', patch: 'patches/vitepress@1.6.4.patch' },
  )
  assert.equal(patchedEntry('packages:\n  - packages/*\n'), null)
})

test('counts added lines without the file headers', () => {
  assert.equal(addedLines(PATCH), 1)
  assert.equal(addedLines(`--- a/x\n+++ b/x\n`), 0)
})

test('fails when a correction is missing from the component', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [
        'vitepress/VPLocalSearchBox.vue: the dialog root is a dialog is missing',
      ])
    },
    {
      'node_modules/vitepress/dist/client/theme-default/components/VPLocalSearchBox.vue': `<div role="button" aria-modal="true" :aria-label="buttonText">\n  <span class="visually-hidden">up arrow</span>\n</div>`,
    },
  )
})

test('fails when a corrected defect is back', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [
        'vitepress/VPSidebarItem.vue: the caret is not a named button is back',
      ])
    },
    {
      'node_modules/vitepress/dist/client/theme-default/components/VPSidebarItem.vue':
        '<div class="caret" aria-hidden="true" aria-label="toggle section">',
    },
  )
})

test('fails when the workspace patches a version that is not installed', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [
        'pnpm-workspace.yaml patches vitepress@1.6.5; 1.6.4 is installed',
      ])
    },
    {
      [WORKSPACE]: `patchedDependencies:\n  vitepress@1.6.5: patches/vitepress@1.6.4.patch\n`,
    },
  )
})

test('fails when the patch changes nothing', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [
        'patches/vitepress@1.6.4.patch changes nothing: the corrections have to come from it or upstream',
      ])
    },
    { 'patches/vitepress@1.6.4.patch': 'diff --git a/x b/x\n--- a/x\n+++ b/x\n' },
  )
})

test('fails when the workspace names a patch that is not there', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [
        'pnpm-workspace.yaml names patches/vitepress@1.6.4.patch, which does not exist',
      ])
    },
    { 'patches/vitepress@1.6.4.patch': null },
  )
})

test('accepts a release that carries the corrections without a patch', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [])
    },
    { [WORKSPACE]: `packages:\n  - 'packages/*'\n`, 'patches/vitepress@1.6.4.patch': null },
  )
})

test('fails when the component is not installed at all', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkVitepressPatch(root).problems, [
        'vitepress/VPNavBarSearchButton.vue: the component is not installed',
      ])
    },
    {
      'node_modules/vitepress/dist/client/theme-default/components/VPNavBarSearchButton.vue': null,
    },
  )
})

test('fails when nothing is installed', () => {
  withFixture(
    (root) => {
      const { problems } = checkVitepressPatch(root)
      assert.equal(problems[0], 'node_modules/vitepress: vitepress is not installed')
    },
    { 'node_modules/vitepress/package.json': null },
  )
})
