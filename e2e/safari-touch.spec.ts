import { expect, type Page, test } from '@playwright/test'
import { cardTouchAction, deckText } from './deck'

/**
 * Safari's half of the touch story.
 *
 * Playwright's WebKit has no DevTools protocol, so the multi-move finger sequence
 * that proves a committed swipe stays in `e2e/touch-gestures.spec.ts`, against
 * Chromium. What WebKit does have is its own input pipeline and a real touch tap,
 * which is enough to check the three things the gesture contract rests on:
 *
 * - the browser reports the input as `pointerType: 'touch'`, not a mouse,
 * - the card's `touch-action` resolves to `pan-y`, so a horizontal drag is the
 *   app's to interpret and only a vertical one pans the page; a consumer
 *   stylesheet that leaves it at `auto` hands the drag to the browser,
 * - a tap on the card is not a commit, while a tap on an action button is.
 *
 * A finger that swipes on a real phone, and how the browser decides pan or commit
 * when the drag starts on text, stays in the manual checklist
 * (`docs/reference/a11y-audit.md`).
 */
const FIXTURES = ['react', 'element', 'vue', 'svelte'] as const

async function cardCentre(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('.swl-card').first().boundingBox()
  if (!box) throw new Error('The card has no box to tap')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

for (const name of FIXTURES) {
  test.describe(`${name} in Safari`, () => {
    test.use({ hasTouch: true, viewport: { width: 393, height: 851 } })

    test(`${name}: a finger tap is a touch pointer and the card keeps the pan`, async ({
      page,
    }) => {
      // Record what WebKit says the input was, so a regression that turns this
      // back into mouse input fails here rather than passing quietly.
      await page.addInitScript(() => {
        const types: string[] = []
        ;(window as Window & { __swlPointerTypes?: string[] }).__swlPointerTypes = types
        window.addEventListener('pointerdown', (event) => types.push(event.pointerType), {
          capture: true,
        })
      })

      await page.goto(`/${name}.html`)
      await expect.poll(() => deckText(page)).toContain('First card')
      expect(await cardTouchAction(page), `${name} hands a drag to the page as a pan`).toBe('pan-y')

      const before = await deckText(page)
      const centre = await cardCentre(page)
      await page.touchscreen.tap(centre.x, centre.y)
      await page.waitForTimeout(100)

      const types = await page.evaluate(
        () => (window as Window & { __swlPointerTypes?: string[] }).__swlPointerTypes ?? [],
      )
      expect(types).toContain('touch')
      // A tap is not a swipe: the deck is where it was.
      expect(await deckText(page)).toBe(before)
    })

    test(`${name}: a finger tap on an action button commits it`, async ({ page }) => {
      await page.goto(`/${name}.html`)
      await expect.poll(() => deckText(page)).toContain('First card')
      const before = await deckText(page)

      await page.locator('[data-action="like"]').first().tap()

      await expect.poll(() => deckText(page)).not.toBe(before)
    })
  })
}
