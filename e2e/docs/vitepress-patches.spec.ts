import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { expect, test } from '@playwright/test'

/**
 * The theme corrects VitePress 1.6's search markup at runtime (see
 * `docs/.vitepress/theme/index.ts`), because five of the rules the site is held
 * to fail inside the vendored components. Those patches are only worth having
 * while the markup they correct is still there.
 *
 * This reads the installed components and fails when a pattern is gone: a
 * VitePress upgrade that fixes the search lands here first, naming the patch to
 * delete, instead of leaving dead DOM surgery in the theme for the next reader to
 * wonder about. It runs in the docs workflow, which is already triggered by a
 * lockfile change.
 */
const require = createRequire(import.meta.url)
const components = dirname(require.resolve('vitepress/theme'))

function read(name: string): string {
  return readFileSync(join(components, 'components', name), 'utf8')
}

const SEARCH_BOX = read('VPLocalSearchBox.vue')
const SEARCH_BUTTON = read('VPNavBarSearchButton.vue')

const PATCHES = [
  {
    what: 'marks the search dialog root as `role="button"` around the form',
    source: SEARCH_BOX,
    pattern: /role="button"\s+:aria-owns/,
    remove: 'the root attributes in `patchSearchDialog`',
  },
  {
    what: 'lists search results as `listbox`',
    source: SEARCH_BOX,
    pattern: /results\?\.length\s*\?\s*'listbox'/,
    remove: 'the list role removal in `patchSearchDialog`',
  },
  {
    what: 'wraps each result link in `role="option"`',
    source: SEARCH_BOX,
    pattern: /role="option"/,
    remove: 'the `li` loop in `patchSearchDialog`',
  },
  {
    what: 'labels a result with `>` between the visible titles',
    source: SEARCH_BOX,
    pattern: /\.\.\.p\.titles, p\.title\]\.join\(' > '\)/,
    remove: 'the result `aria-label` removal in `patchSearchDialog`',
  },
  {
    what: 'names the footer key glyphs with `aria-label` on a `kbd`',
    source: SEARCH_BOX,
    pattern: /kbd :aria-label="translate\('modal\.footer/,
    remove: 'the `kbd` loop in `patchSearchDialog`',
  },
  {
    what: 'labels the search button "Search" while showing the shortcut beside it',
    source: SEARCH_BUTTON,
    pattern: /aria-label="translate\('button\.buttonAriaLabel'\)"/,
    remove: '`patchSearchButton`',
  },
  {
    what: 'puts the shortcut key text in the DOM',
    source: SEARCH_BUTTON,
    pattern: /DocSearch-Button-Key">K</,
    remove: '`patchSearchButton` and the `::after` rule in `custom.css`',
  },
] as const

test.describe('the VitePress markup the theme patches', () => {
  for (const patch of PATCHES) {
    test(`still ${patch.what}`, () => {
      expect(
        patch.source,
        `VitePress no longer ${patch.what}, so the patch is not needed. Remove ${patch.remove}, let the axe scans in docs-accessibility.spec.ts decide whether anything is left to fix, and close the upstream report if it is fixed.`,
      ).toMatch(patch.pattern)
    })
  }
})
