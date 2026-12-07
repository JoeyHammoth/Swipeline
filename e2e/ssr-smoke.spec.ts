import { expect, test } from '@playwright/test'
import { accessibilityViolations } from './axe'
import { deckText } from './deck'

/**
 * The server-rendering smoke test M2 asks for.
 *
 * `/ssr.html` is turned into markup by `renderToString` in the Vite config's
 * Node process (`examples/conformance/ssr-plugin.ts`), so the bytes on the wire
 * are server-rendered rather than a client render of an empty shell. The page
 * then hydrates them with the real `hydrateRoot` and refills. React reports a
 * mismatch through `console.error`, so a clean console is the assertion — plus,
 * because a page that rendered nothing would also have a clean console, a card
 * has to appear afterwards and the hydrated deck has to keep working.
 */
test('the React deck hydrates server markup without a mismatch, then goes live', async ({
  page,
  request,
}) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))

  // What the server sent, before the browser ran anything.
  const response = await request.get('/ssr.html')
  expect(response.ok()).toBe(true)
  const markup = await response.text()
  expect(markup).toContain('role="application"')
  expect(markup).toContain('Server-rendered deck')

  await page.goto('/ssr.html')
  await expect
    .poll(() =>
      page.evaluate(() => {
        const fixture = window as Window & { __swipelineSsr?: { settled?: boolean } }
        return fixture.__swipelineSsr?.settled === true
      }),
    )
    .toBe(true)

  await expect.poll(() => deckText(page)).toContain('First card')
  expect(await page.locator('[role="application"]').count()).toBe(1)
  expect(errors.filter((message) => /hydrat/i.test(message))).toEqual([])
  expect(errors).toEqual([])
  expect(await accessibilityViolations(page)).toEqual([])
})
