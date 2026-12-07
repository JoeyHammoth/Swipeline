import type { Page } from '@playwright/test'

/**
 * The deck's text, including a shadow root when the binding renders into one.
 * A role locator finds the deck inside open shadow trees; `textContent` alone
 * would miss the Web Component's contents.
 */
export async function deckText(page: Page): Promise<string> {
  const deck = page.locator('[role="application"]').first()
  return deck.evaluate((element) =>
    `${element.textContent ?? ''} ${element.shadowRoot?.textContent ?? ''}`
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

/**
 * The computed `touch-action` of the element a finger lands on, found through open
 * shadow trees because the Web Component renders its card inside one. It is what
 * decides whether the browser keeps a horizontal drag for the gesture controller
 * (`pan-y`) or hands it to the page as a pan, which cancels the pointer mid-drag.
 */
export async function cardTouchAction(page: Page): Promise<string> {
  return page.evaluate(() => {
    const find = (root: ParentNode): Element | null => {
      const direct = root.querySelector('.swl-card')
      if (direct) return direct
      for (const node of root.querySelectorAll('*')) {
        if (!node.shadowRoot) continue
        const found = find(node.shadowRoot)
        if (found) return found
      }
      return null
    }
    const card = find(document)
    if (!card) throw new Error('No .swl-card for a finger to land on')
    return getComputedStyle(card).touchAction
  })
}
