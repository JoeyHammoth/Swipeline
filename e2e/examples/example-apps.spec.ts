import { expect, test } from '@playwright/test'
import { accessibilityViolations } from '../axe'

/**
 * axe over the example decks. They render whatever their live source returns —
 * a card, a spinner, or an error with a retry button — and every one of those
 * states is something a person has to be able to use, so the scan runs on
 * whichever state the page settled in.
 */
const APPS = [
  { name: 'books-react', port: 4181 },
  { name: 'recipes-react', port: 4182 },
  { name: 'movies-tmdb', port: 4183 },
  { name: 'papers-html', port: 4184 },
  { name: 'breweries-html', port: 4185 },
] as const

for (const app of APPS) {
  test(`${app.name}: the deck page passes the WCAG A/AA rules`, async ({ page, request }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await page.goto(`http://127.0.0.1:${app.port}/`)
    await expect(page.getByRole('application')).toBeVisible()

    const state = await page.getByRole('application').evaluate((deck) => {
      const text = `${deck.textContent ?? ''} ${deck.shadowRoot?.textContent ?? ''}`.trim()
      if (deck.querySelector('[data-state]')?.getAttribute('data-state') === 'error') return 'error'
      if (deck.shadowRoot?.querySelector('[data-state="error"]')) return 'error'
      return text === '' ? 'empty' : 'content'
    })

    expect(await accessibilityViolations(page), `${app.name} (${state})`).toEqual([])
    expect(pageErrors).toEqual([])

    // Papers is the one that serves its cards from `@swipeline/server` in the dev
    // server, so its route is checkable from here: the page fetched it already,
    // and the cache the route was configured with must say so to the browser.
    if (app.name === 'papers-html') {
      const cards = await request.get(`http://127.0.0.1:${app.port}/cards`)
      expect(cards.status()).toBe(200)
      expect(cards.headers()['cache-control']).toBe('public, max-age=30')

      // The search page asks `/cards` for a query, then follows its nextCursor
      // for more, so both halves of the route are exercised in a browser.
      await page.goto(`http://127.0.0.1:${app.port}/search.html`)
      await expect(page.getByRole('heading', { name: 'Search arXiv papers' })).toBeVisible()
      await expect(
        page.getByRole('list', { name: 'Papers' }).getByRole('link').first(),
      ).toBeVisible()

      const searched = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.pathname === '/cards' && url.searchParams.get('query') === 'attention'
      })
      await page.getByRole('searchbox', { name: 'Search papers' }).fill('attention')
      await page.getByRole('button', { name: 'Search' }).click()
      expect((await searched).status()).toBe(200)

      const list = page.getByRole('list', { name: 'Papers' })
      await expect(list.getByRole('link').first()).toBeVisible()
      const before = await list.getByRole('listitem').count()

      const paged = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.pathname === '/cards' && url.searchParams.get('cursor') !== null
      })
      await page.getByRole('button', { name: 'More results' }).click()
      expect((await paged).status()).toBe(200)
      await expect.poll(() => list.getByRole('listitem').count()).toBeGreaterThan(before)

      expect(await accessibilityViolations(page), `${app.name} (search page)`).toEqual([])
      expect(pageErrors).toEqual([])
    }
  })
}
