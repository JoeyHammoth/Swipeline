import { expect, type Page, test } from '@playwright/test'
import { accessibilityViolations } from '../axe'

/**
 * The docs site under the same WCAG 2.0/2.1/2.2 A and AA tag set as the decks.
 *
 * The pages below are the shapes a reader meets, not every URL: the home page,
 * a prose page with cards and code, a reference page built from generated
 * Markdown, and an ADR. Both colour schemes are scanned: the code block palette
 * is the only thing that differs between them for contrast, and it has failed in
 * exactly one mode before.
 *
 * Three states are scanned as well as pages, because a page can pass while the
 * thing a reader opens on it fails: the search dialog with results in it, the
 * playground after a swipe (the taste bars and the "why this card" line only
 * exist then), and the phone menu while it is open. VitePress's dialog failed
 * `nested-interactive` and `label-content-name-mismatch` until the theme patched
 * its markup — what each patch corrects, and why, is in
 * `docs/.vitepress/theme/index.ts`.
 *
 * Forced colours and reduced motion get their own scans at the end: the first
 * owns the palette and so only checks structure and names, the second makes sure
 * the dialog and the phone menu still open when motion is reduced.
 */
const PAGES = [
  { name: 'home', path: './' },
  { name: 'contributing', path: './contributing/' },
  { name: 'guide', path: './guides/write-an-adapter' },
  { name: 'live deck', path: './live-deck' },
  { name: 'reference', path: './reference/api' },
  { name: 'adr', path: './adr/0017-scoped-vite-override' },
] as const

const MODES = [
  { name: 'light', use: {}, expectDark: false },
  { name: 'dark', use: { colorScheme: 'dark' as const }, expectDark: true },
] as const

for (const mode of MODES) {
  test.describe(`in ${mode.name} mode`, () => {
    test.use(mode.use)

    for (const { name, path } of PAGES) {
      test(`${name} page passes the WCAG A/AA rules`, async ({ page }) => {
        await page.goto(path)
        // A blank page passes every rule, so require the page's own content first.
        // VitePress has no `<main>`; its content wrapper is the landmark equivalent.
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.locator('.VPContent')).toBeVisible()
        expect(await page.locator('html').evaluate((el) => el.classList.contains('dark'))).toBe(
          mode.expectDark,
        )

        expect(await accessibilityViolations(page)).toEqual([])
      })
    }

    test('the search dialog passes the WCAG A/AA rules', async ({ page }) => {
      await page.goto('./')
      await page.locator('.DocSearch-Button').click()
      const input = page.locator('#localsearch-input')

      await input.fill('adapt')
      // The index is fetched on first use, so the first result is slower than
      // typing; an empty dialog would pass every rule.
      await expect(page.locator('.result').first()).toBeVisible({ timeout: 15_000 })
      expect(await page.locator('.result').count()).toBeGreaterThan(3)
      expect(await accessibilityViolations(page)).toEqual([])

      // Moving the selection rewrites `aria-selected` on the results, and typing
      // replaces the result elements, so the theme's patch has to survive both.
      await page.keyboard.press('ArrowDown')
      expect(await accessibilityViolations(page)).toEqual([])

      await input.fill('adapter')
      await expect(page.locator('.result').first()).toBeVisible({ timeout: 15_000 })
      expect(await accessibilityViolations(page)).toEqual([])
    })

    test('the playground deck passes the WCAG A/AA rules after a swipe', async ({ page }) => {
      await page.goto('./playground')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      await page.getByRole('button', { name: 'Like', exact: true }).click()
      // The taste bars, the next-card line and the live region only render once
      // something is in the history, and those are the tightest text on the page.
      await expect(page.locator('.swl-taste li').first()).toBeVisible()
      await expect(page.locator('.swl-live')).toContainText('Liked:')

      expect(await accessibilityViolations(page)).toEqual([])
    })

    test('the playground empty deck passes the WCAG A/AA rules', async ({ page }) => {
      await page.goto('./playground')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      // Swipe until the deck empties rather than counting the fixture's cards:
      // the end state — an empty card, disabled exports, a full taste panel — is
      // a different set of controls and the only one where they are disabled.
      const like = page.getByRole('button', { name: 'Like', exact: true })
      for (let swipe = 0; swipe < 12; swipe += 1) {
        if (!(await like.isEnabled().catch(() => false))) break
        await like.click()
      }
      await expect(
        page.getByRole('heading', { name: 'You have seen every card in this deck' }),
      ).toBeVisible()

      expect(await accessibilityViolations(page)).toEqual([])
    })
  })
}

test.describe('with forced colours', () => {
  test.use({ forcedColors: 'active' })

  test('a guide page passes the WCAG A/AA rules', async ({ page }) => {
    await page.goto('./guides/write-an-adapter')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    expect(await accessibilityViolations(page)).toEqual([])
  })

  test('the search dialog passes every rule but contrast', async ({ page }) => {
    await page.goto('./')
    await page.locator('.DocSearch-Button').click()
    await page.locator('#localsearch-input').fill('adapter')
    await expect(page.locator('.result').first()).toBeVisible({ timeout: 15_000 })

    // Forced colours hands the palette to the operating system, and contrast is
    // then not the page's to decide: Chromium paints the highlighted match black
    // on yellow, while axe resolves the page's own white highlight text against
    // the forced yellow background and reports 1.07:1. The light and dark scans
    // above measure contrast; this scan checks the structure and names that
    // forced colours cannot mask.
    expect(await accessibilityViolations(page, { disabledRules: ['color-contrast'] })).toEqual([])
  })
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the search dialog still opens and searches', async ({ page }) => {
    await page.goto('./')
    await page.locator('.DocSearch-Button').click()
    await page.locator('#localsearch-input').fill('adapter')
    await expect(page.locator('.result').first()).toBeVisible({ timeout: 15_000 })

    expect(await accessibilityViolations(page)).toEqual([])
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } })

    test('the menu still opens', async ({ page }) => {
      await page.goto('./')
      await page.locator('.VPNavBarHamburger').click()
      await expect(page.locator('.VPNavScreen')).toBeVisible()
      await expect(page.locator('.VPNavScreen').getByRole('link', { name: 'Guide' })).toBeVisible()
    })
  })
})

/** True when the document is wider than the viewport it is laid out in. */
async function scrollsHorizontally(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

test.describe('at 320 CSS px', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  // Code blocks and tables are allowed to scroll inside themselves — that is how
  // a long line stays readable on a phone — but the page around them must not.
  for (const { name, path } of PAGES) {
    test(`${name} page does not scroll horizontally`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await scrollsHorizontally(page), 'the page scrolls horizontally at 320px').toBe(false)
    })
  }

  test('the search dialog does not scroll horizontally', async ({ page }) => {
    await page.goto('./')
    await page.locator('.DocSearch-Button').click()
    await page.locator('#localsearch-input').fill('adapter')
    await expect(page.locator('.result').first()).toBeVisible({ timeout: 15_000 })

    expect(await scrollsHorizontally(page), 'the dialog scrolls horizontally at 320px').toBe(false)
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  for (const mode of MODES) {
    test(`the open menu passes the WCAG A/AA rules in ${mode.name} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode.name })
      await page.goto('./')

      await page.locator('.VPNavBarHamburger').click()
      await expect(page.locator('.VPNavScreen')).toBeVisible()
      // The menu fades in over 250 ms. A half-transparent menu fails contrast for
      // a reason that has nothing to do with the colours chosen for it.
      await expect(page.locator('.VPNavScreen')).toHaveCSS('opacity', '1')
      await expect(page.locator('.VPNavScreen').getByRole('link', { name: 'Guide' })).toBeVisible()

      expect(await accessibilityViolations(page)).toEqual([])
    })
  }
})
