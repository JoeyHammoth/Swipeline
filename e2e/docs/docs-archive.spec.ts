import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { accessibilityViolations } from '../axe'

/**
 * The archived docs under `/v0/`, which `pnpm docs:archive` copies into the build
 * from the newest `v0.*` tag, or from the last commit while there is no tag —
 * the docs server passes `--fallback-head` for exactly that, so these checks run
 * on every push rather than skipping until a release (ADR-0016, amendment).
 *
 * `docs:build` exiting 0 proves nothing about the archive: a wrong `DOCS_BASE`
 * still builds, and the pages it emits then load the current site's assets or
 * none. Only a browser tells the difference.
 */
const ARCHIVE_ROOT = 'docs/.vitepress/dist/v0/index.html'
const built = existsSync(ARCHIVE_ROOT)

/**
 * The banner is labelled from the ref the archive was built from: the tag on a
 * release build, and `v0.0.0-unreleased` for the HEAD snapshot the docs server
 * asks for. The expectation is derived from the same tag list `docs:archive` read,
 * so the placeholder is asserted rather than matched loosely and a change to it
 * fails here instead of passing under a `v0.` prefix.
 */
const tags = execFileSync('git', ['tag', '--list', 'v0.*'], { encoding: 'utf8' }).trim()
const expectedLabel = tags
  ? /Archived docs for v0\.\d+\.\d+/
  : 'Archived docs for v0.0.0-unreleased'

/** Which branch this run took, so a report says it instead of leaving it to be guessed. */
const tag = tags.split('\n')[0]?.trim() ?? ''
const branch = tag ? `tag ${tag}` : 'HEAD snapshot'

/**
 * The current path, so an assertion does not name the deploy base: the suite is
 * served at a base that is not `/`, and writing it here would assert where the site
 * happens to live rather than what it does.
 */
function pathname(page: Page): string {
  return new URL(page.url()).pathname
}

/** True when the document is wider than the viewport it is laid out in. */
async function scrollsHorizontally(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

function trackErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

test.describe(`the archived docs (${branch})`, () => {
  test.skip(!built, 'No /v0/ build: run the suite through playwright.docs.config.ts.')

  test('an archived page says it is frozen and leads home', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('v0/')

    const banner = page.locator('.version-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(expectedLabel)

    // The banner points at the site root rather than at the same page: the page
    // may not exist in the current docs any more.
    await banner.getByRole('link', { name: 'Read the current docs' }).click()
    expect(pathname(page).endsWith('/v0/'), 'the banner leaves the archive').toBe(false)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('a deep page is styled by the archive and passes the WCAG A/AA rules', async ({ page }) => {
    await page.goto('v0/reference/config')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.version-banner')).toBeVisible()

    // Assets under the archive's own base: a stylesheet served from
    // `/Swipeline/assets/` means `DOCS_BASE` was not applied and the page is only
    // pretending to be a build of that tag. VitePress emits `rel="preload
    // stylesheet"`, so the href is what identifies it.
    const sheet = await page.locator('link[href$=".css"]').first().getAttribute('href')
    expect(sheet).toContain('/v0/')

    // The archive's own nav entry points back at its root, and that root is a page
    // this build has, so the router owns the click legitimately. The current
    // site's link to the archive is the opposite case — a separate build — which is
    // why that one carries a `target`; before it did, the router rendered its 404.
    const archiveEntry = page.locator('.VPNav').getByRole('link', { name: /^Archived / })
    await expect(archiveEntry).toHaveAttribute('href', /\/v0\/$/i)

    expect(await accessibilityViolations(page)).toEqual([])
  })

  // The banner is injected into every archived page, so it is the one surface a
  // reader cannot avoid: a long label that pushes the page sideways at 320px, or a
  // note that fails a rule, would fail on all of them.
  test.describe('at 320 CSS px', () => {
    test.use({ viewport: { width: 320, height: 640 } })

    test('an archived page does not scroll horizontally', async ({ page }) => {
      await page.goto('v0/')
      await expect(page.locator('.version-banner')).toBeVisible()
      expect(
        await scrollsHorizontally(page),
        'the archived page scrolls horizontally at 320px',
      ).toBe(false)
    })
  })

  test.describe('with forced colours', () => {
    test.use({ forcedColors: 'active' })

    test('an archived page passes the WCAG A/AA rules', async ({ page }) => {
      await page.goto('v0/reference/config')
      await expect(page.locator('.version-banner')).toBeVisible()
      expect(await accessibilityViolations(page)).toEqual([])
    })
  })
})

test.describe('the archive the site ships', () => {
  test.skip(!built, 'No /v0/ build: run the suite through playwright.docs.config.ts.')

  // The suite always has a `/v0/` build, so the current site always advertises it:
  // the same condition a deploy meets once a tag exists, without waiting for one.
  test('the current site links to it from the nav', async ({ page }) => {
    await page.goto('./')
    const link = page.locator('.VPNav').getByRole('link', { name: 'Older versions' })
    await expect(link).toBeVisible()
    await link.click()
    expect(pathname(page).endsWith('/v0/'), 'the nav link reaches the archive').toBe(true)
    await expect(page.locator('.version-banner')).toBeVisible()
  })
})
