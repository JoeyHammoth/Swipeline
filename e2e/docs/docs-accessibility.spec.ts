import { expect, test } from '@playwright/test'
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
 * The search dialog is not scanned. VitePress 1.6 marks the dialog's root as
 * `role="button"` around the whole form and gives each result an `aria-label`
 * that drops the visible breadcrumb separators, which axe reports as
 * `nested-interactive` and `label-content-name-mismatch`. Those are structure and
 * labels inside the vendored component: passing would mean replacing the search
 * UI, not restyling it, so the limitation is recorded rather than hidden.
 */
const PAGES = [
  { name: 'home', path: './' },
  { name: 'contributing', path: './contributing/' },
  { name: 'guide', path: './guides/write-an-adapter' },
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
  })
}
