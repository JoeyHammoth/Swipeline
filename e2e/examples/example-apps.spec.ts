import { expect, type Response, test } from '@playwright/test'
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

/**
 * The audit page records how many pages this suite scans, and
 * `pnpm audit:docs --examples` counts the tests carrying this title. A test that
 * checks something else — the recipes filter URL, say — is fine here and cannot
 * inflate the recorded page count.
 */
const AUDIT_TITLE = 'passes the WCAG A/AA rules'

for (const app of APPS) {
  test(`${app.name}: the deck page ${AUDIT_TITLE}`, async ({ page, request }) => {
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
      // The query is in the URL, so the search itself can be shared.
      await expect(page).toHaveURL(/query=attention/)

      const list = page.getByRole('list', { name: 'Papers' })
      await expect(list.getByRole('link').first()).toBeVisible()

      // The adapter declares `category`, and the route takes it as `?filters=`.
      const filtered = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.pathname === '/cards' && url.searchParams.get('filters') !== null
      })
      await page.getByRole('combobox', { name: 'Category' }).selectOption('cs.IR')
      expect((await filtered).status()).toBe(200)

      // The category is in the URL, so the filtered list can be shared or
      // reloaded; the page reads it back instead of starting from scratch.
      await expect(page).toHaveURL(/category=cs\.IR/)
      await page.reload()
      await expect(page.getByRole('status')).toContainText('in cs.IR')
      await expect(list.getByRole('link').first()).toBeVisible()

      const before = await list.getByRole('listitem').count()
      const paged = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.pathname === '/cards' && url.searchParams.get('cursor') !== null
      })
      await page.getByRole('button', { name: 'More results' }).click()
      expect((await paged).status()).toBe(200)
      await expect.poll(() => list.getByRole('listitem').count()).toBeGreaterThan(before)

      // The picker only offers published values, so the only way a person meets
      // a 400 is a hand-sent one; the page must say what the route said instead
      // of showing an empty list. Injecting the option stands in for that.
      await page.evaluate(() => {
        const picker = document.querySelector<HTMLSelectElement>('#paper-category')
        if (!picker) throw new Error('missing #paper-category')
        const typo = document.createElement('option')
        typo.value = 'cs.NOPE'
        typo.textContent = 'cs.NOPE'
        picker.append(typo)
      })
      const refused = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return (
          url.pathname === '/cards' && url.searchParams.get('filters')?.includes('cs.NOPE') === true
        )
      })
      await page.getByRole('combobox', { name: 'Category' }).selectOption('cs.NOPE')
      expect((await refused).status()).toBe(400)
      await expect(page.getByRole('status')).toContainText('must be one of')
      await expect(page.getByRole('button', { name: 'More results' })).toBeDisabled()

      // A pick is a step of its own, so Back returns to the category just left
      // and the page follows the address rather than the failed state.
      const restored = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return (
          url.pathname === '/cards' && url.searchParams.get('filters')?.includes('cs.IR') === true
        )
      })
      await page.goBack()
      expect((await restored).status()).toBe(200)
      await expect(page.getByRole('combobox', { name: 'Category' })).toHaveValue('cs.IR')
      await expect(page.getByRole('button', { name: 'More results' })).toBeEnabled()

      // A Back that lands while a page is in flight used to be dropped, leaving
      // the old results under the new address. The route is held open so Back
      // lands mid-fetch; the page must replay it rather than lose it.
      await page.route(/\/cards\?/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        await route.continue()
      })
      const switching = page.waitForRequest((request) => {
        const url = new URL(request.url())
        return (
          url.pathname === '/cards' && url.searchParams.get('filters')?.includes('cs.CL') === true
        )
      })
      await page.getByRole('combobox', { name: 'Category' }).selectOption('cs.CL')
      await switching
      await page.evaluate(() => history.back())
      await expect(page).toHaveURL(/category=cs\.IR$/)
      await expect(page.getByRole('combobox', { name: 'Category' })).toHaveValue('cs.IR')
      await expect(page.getByRole('status')).toContainText('in cs.IR')
      await expect(page.getByRole('button', { name: 'More results' })).toBeEnabled()
      await page.unroute(/\/cards\?/)

      expect(await accessibilityViolations(page), `${app.name} (search page)`).toEqual([])
      expect(pageErrors).toEqual([])

      // The same list over the deck route, which ranks the adapter's pages and
      // hands back its own cursor for More results.
      await page.goto(`http://127.0.0.1:${app.port}/ranked.html`)
      await expect(page.getByRole('heading', { name: 'Ranked arXiv papers' })).toBeVisible()
      const rankedList = page.getByRole('list', { name: 'Papers' })
      await expect(rankedList.getByRole('link').first()).toBeVisible()

      const ranked = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.pathname === '/deck/arxiv/next' && url.searchParams.get('query') === 'attention'
      })
      await page.getByRole('searchbox', { name: 'Search papers' }).fill('attention')
      await page.getByRole('button', { name: 'Search' }).click()
      expect((await ranked).status()).toBe(200)
      const rankedBefore = await rankedList.getByRole('listitem').count()

      const rankedMore = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.pathname === '/deck/arxiv/next' && url.searchParams.get('cursor') !== null
      })
      await page.getByRole('button', { name: 'More results' }).click()
      expect((await rankedMore).status()).toBe(200)
      await expect
        .poll(() => rankedList.getByRole('listitem').count())
        .toBeGreaterThan(rankedBefore)

      expect(await accessibilityViolations(page), `${app.name} (ranked page)`).toEqual([])
      expect(pageErrors).toEqual([])
    }

    // Breweries declares its filters as Open Brewery DB's own parameters, and the
    // page keeps the chosen ones in the address: a shared link must browse them
    // on arrival, and Back must return to the deck before the pick.
    if (app.name === 'breweries-html') {
      const brewery = (name: string, value: string) => (response: Response) => {
        const url = new URL(response.url())
        return url.hostname === 'api.openbrewerydb.org' && url.searchParams.get(name) === value
      }

      const shared = page.waitForResponse(brewery('by_type', 'micro'))
      await page.goto(`http://127.0.0.1:${app.port}/?by_type=micro`)
      expect((await shared).status()).toBe(200)
      await expect(page.getByRole('textbox', { name: 'Type' })).toHaveValue('micro')

      const picked = page.waitForResponse(brewery('by_city', 'Portland'))
      await page.getByRole('textbox', { name: 'City' }).fill('Portland')
      await page.getByRole('button', { name: 'Apply filters' }).click()
      expect((await picked).status()).toBe(200)
      await expect(page).toHaveURL(/by_city=Portland/)
      await expect(page).toHaveURL(/by_type=micro/)

      await page.goBack()
      await expect(page.getByRole('textbox', { name: 'City' })).toHaveValue('')
      await expect(page.getByRole('textbox', { name: 'Type' })).toHaveValue('micro')
      await expect(page).toHaveURL(/by_type=micro/)
      expect(pageErrors).toEqual([])
    }

    // Recipes keeps its filters in the page URL and has no route of its own to
    // assert against, so the check is the API's filter endpoint: a shared link
    // must browse both values on arrival, and Back must return to the deck it
    // named rather than leaving the page.
    if (app.name === 'recipes-react') {
      const browsed = (name: string, value: string) => (response: Response) => {
        const url = new URL(response.url())
        return url.pathname.endsWith('filter.php') && url.searchParams.get(name) === value
      }

      const category = page.waitForResponse(browsed('c', 'Seafood'))
      const cuisine = page.waitForResponse(browsed('a', 'Italian'))
      await page.goto(`http://127.0.0.1:${app.port}/?category=Seafood&area=Italian`)
      expect((await category).status()).toBe(200)
      expect((await cuisine).status()).toBe(200)

      const categoryPicker = page.getByRole('combobox', { name: 'Category' })
      const cuisinePicker = page.getByRole('combobox', { name: 'Cuisine' })
      await expect(categoryPicker).toHaveValue('Seafood')
      await expect(cuisinePicker).toHaveValue('Italian')

      // A pick is a step of its own, so Back lands on the deck just left.
      const japanese = page.waitForResponse(browsed('a', 'Japanese'))
      await cuisinePicker.selectOption('Japanese')
      expect((await japanese).status()).toBe(200)
      await expect(page).toHaveURL(/area=Japanese/)

      await page.goBack()
      await expect(cuisinePicker).toHaveValue('Italian')
      await expect(page).toHaveURL(/category=Seafood&area=Italian/)
      expect(pageErrors).toEqual([])
    }
  })
}
