import { expect, type Page, test } from '@playwright/test'
import { deckText } from './deck'

/**
 * Touch, rather than a mouse standing in for a finger.
 *
 * Playwright's pointer helpers are mouse input; `page.touchscreen` can only tap.
 * These tests inject finger touches through Chromium's DevTools protocol with
 * touch emulation on, so the browser generates `pointerdown`/`pointermove` with
 * `pointerType === 'touch'` and applies the card's `touch-action: pan-y` the way
 * it would on a phone. The assertions are the two halves a physical finger gets
 * right: a committed swipe advances the deck, and a short, slow drag does not.
 *
 * No device is involved, and what a real finger feels like stays in the manual
 * checklist (`docs/reference/a11y-audit.md`).
 */
const FIXTURES = ['react', 'element', 'vue', 'svelte'] as const

type Point = { x: number; y: number }

/**
 * The centre of the card, where a finger lands. Aiming at the deck's container
 * instead can touch a spot with no `touch-action` contract, and the browser then
 * treats the drag as a pan and cancels it — a real behaviour, but not the one
 * this spec is testing.
 */
async function deckCentre(page: Page): Promise<Point> {
  const box = await page.locator('.swl-card').first().boundingBox()
  if (!box) throw new Error('The card has no box to aim a touch at')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Drag one finger from `start` by `delta`, in `steps` moves `pause` ms apart.
 * The pauses matter: velocity is computed from the pointer samples' timestamps,
 * so a fast 40 px flick commits while the same 40 px over 400 ms must not.
 */
async function touchSwipe(
  page: Page,
  start: Point,
  delta: { dx: number; dy: number },
  { steps = 6, pause = 16 }: { steps?: number; pause?: number } = {},
): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const point = (fraction: number) => ({
    x: start.x + delta.dx * fraction,
    y: start.y + delta.dy * fraction,
  })

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0)] })
  for (let step = 1; step <= steps; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [point(step / steps)],
    })
    await page.waitForTimeout(pause)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

for (const name of FIXTURES) {
  test.describe(`${name} by touch`, () => {
    test.use({ hasTouch: true, viewport: { width: 393, height: 851 } })

    test(`${name}: a finger swipe right advances the deck`, async ({ page }) => {
      // Record the pointer type the browser actually dispatched, so a regression
      // that quietly turns this back into mouse input fails here.
      await page.addInitScript(() => {
        const types: string[] = []
        ;(window as Window & { __swlPointerTypes?: string[] }).__swlPointerTypes = types
        window.addEventListener('pointerdown', (event) => types.push(event.pointerType), {
          capture: true,
        })
      })

      await page.goto(`/${name}.html`)
      await expect.poll(() => deckText(page)).toContain('First card')
      const before = await deckText(page)

      await touchSwipe(page, await deckCentre(page), { dx: 140, dy: 0 })

      await expect.poll(() => deckText(page)).not.toBe(before)
      const types = await page.evaluate(
        () => (window as Window & { __swlPointerTypes?: string[] }).__swlPointerTypes ?? [],
      )
      expect(types).toContain('touch')
    })

    test(`${name}: a short, slow finger drag does not swipe`, async ({ page }) => {
      await page.goto(`/${name}.html`)
      await expect.poll(() => deckText(page)).toContain('First card')
      const before = await deckText(page)

      // 40 px over roughly 400 ms: below the 96 px distance threshold and under
      // the 0.6 px/ms flick speed, so it is neither a swipe nor a flick.
      await touchSwipe(page, await deckCentre(page), { dx: 40, dy: 0 }, { steps: 10, pause: 40 })
      await page.waitForTimeout(100)

      expect(await deckText(page)).toBe(before)
    })
  })
}
