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

function trackErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

test.describe('the archived docs', () => {
  test.skip(!built, 'No /v0/ build: run the suite through playwright.docs.config.ts.')

  test('an archived page says it is frozen and leads home', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/Swipeline/v0/')

    const banner = page.locator('.version-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(expectedLabel)

    // The banner points at the site root rather than at the same page: the page
    // may not exist in the current docs any more.
    await banner.getByRole('link', { name: 'Read the current docs' }).click()
    await expect(page).toHaveURL(/\/Swipeline\/$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('a deep page is styled by the archive and passes the WCAG A/AA rules', async ({ page }) => {
    await page.goto('/Swipeline/v0/reference/config')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.version-banner')).toBeVisible()

    // Assets under the archive's own base: a stylesheet served from
    // `/Swipeline/assets/` means `DOCS_BASE` was not applied and the page is only
    // pretending to be a build of that tag. VitePress emits `rel="preload
    // stylesheet"`, so the href is what identifies it.
    const sheet = await page.locator('link[href$=".css"]').first().getAttribute('href')
    expect(sheet).toContain('/v0/')

    expect(await accessibilityViolations(page)).toEqual([])
  })
})
