import { expect, type Page, test } from '@playwright/test'

/**
 * What a reader does with the docs site: land on it, use the menus, search, and
 * find the same page in the dark and on a phone. The build succeeding is not
 * evidence for any of that — VitePress could emit pages whose client router never
 * hydrates and `docs:build` would still exit 0.
 *
 * Console errors fail every test here: a hydration failure, a missing chunk or a
 * 404 for an asset shows up there first, and a docs page that half-renders is
 * worse than one that 500s.
 */
function trackErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

test('the home page renders and lists the site sections', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./')

  await expect(page).toHaveTitle(/Swipeline/)
  await expect(page.locator('h1').first()).toBeVisible()
  await expect(page.locator('.VPNavBarMenuLink').first()).toBeVisible()

  const sections = await page.locator('.VPNavBarMenuLink').allInnerTexts()
  expect(sections.length).toBeGreaterThanOrEqual(6)

  expect(errors).toEqual([])
})

test('a menu link routes to a page through the client router', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./')

  // `Project` is a dropdown: its links are not in the DOM's visible flow until it
  // opens, so a plain link click would hang.
  await page.getByRole('button', { name: 'Project' }).click()
  await page.getByRole('link', { name: 'Contributing', exact: true }).first().click()

  await expect(page).toHaveURL(/\/contributing\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contributing')
  // The sidebar belongs to docs pages and is what tells a reader where they are.
  await expect(page.locator('.VPSidebar a').first()).toBeVisible()

  expect(errors).toEqual([])
})

test('the sidebar reaches a nested page', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./contributing/')

  await page.locator('.VPSidebar a[href*="/contributing/architecture"]').first().click()

  await expect(page).toHaveURL(/architecture-for-contributors$/)
  await expect(
    page.getByRole('heading', { name: 'Architecture for contributors', level: 1 }),
  ).toBeVisible()
  expect(await page.locator('.vp-doc h2').count()).toBeGreaterThan(2)

  expect(errors).toEqual([])
})

test('local search finds pages and opens the chosen heading', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./contributing/')

  await page.locator('.DocSearch-Button').click()
  await page.locator('#localsearch-input').fill('adapter')
  // The index is fetched on first use, so the first result is slower than typing.
  await expect(page.locator('.result').first()).toBeVisible({ timeout: 15_000 })

  expect(await page.locator('.result').count()).toBeGreaterThan(3)
  await page.keyboard.press('Enter')
  // A path and a fragment, without naming the deploy base the suite is served at.
  expect(new URL(page.url()).hash.length).toBeGreaterThan(1)
  await expect(page.getByRole('heading').first()).toBeVisible()

  expect(errors).toEqual([])
})

test('the appearance switch survives a reload', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./')
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  await page.locator('.VPSwitchAppearance').first().click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
  // A page reloaded in dark mode must not flash back to a light body.
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).not.toBe('rgb(255, 255, 255)')

  expect(errors).toEqual([])
})

test('the live deck mounts the element and advances', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./live-deck')

  // The page creates the Web Component in `onMounted` rather than in Markdown, so
  // a card here is what proves hydration ran and the store was wired: a page that
  // server-rendered fine but never mounted shows an empty panel.
  const card = page.locator('.swl-card').first()
  await expect(card).toContainText('Dune')
  // `stack="3"` on the page: the layers behind the card, drawn as decoration.
  await expect(page.locator('.swl-preview')).toHaveCount(3)

  await page.getByRole('button', { name: /^Like/ }).click()
  await expect(card).toContainText('The Left Hand of Darkness')
  await expect(page.locator('.swl-preview')).toHaveCount(3)

  expect(errors).toEqual([])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the menu opens and lists the sections', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('./')

    await page.locator('.VPNavBarHamburger').click()
    await expect(page.locator('.VPNavScreen')).toBeVisible()
    await expect(page.locator('.VPNavScreen').getByRole('link', { name: 'Guide' })).toBeVisible()

    expect(errors).toEqual([])
  })
})
