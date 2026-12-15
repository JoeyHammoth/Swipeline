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

test('the stacked layers step down and stop at the stage edge', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('./live-deck')
  await expect(page.locator('.swl-card').first()).toContainText('Dune')
  await expect(page.locator('.swl-preview')).toHaveCount(3)

  // A stacked binding can render the right number of layers and still draw them
  // wrong: a vertical `scale` cancels the drop (every layer lands on one edge),
  // and a preview at stage height covers the layers below it. Only the laid-out
  // boxes catch that, so measure them rather than trusting the count.
  const geometry = await page.evaluate(() => {
    const deck = document.querySelector('swipe-deck')
    const root = deck?.shadowRoot
    if (!root) throw new Error('the deck has no shadow root')
    const box = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, width: rect.width }
    }
    const card = root.querySelector<HTMLElement>('.swl-card')
    const stage = root.querySelector<HTMLElement>('.swl-stage')
    const actions = root.querySelector<HTMLElement>('.swl-actions')
    if (!card || !stage || !actions) throw new Error('the deck is missing part of its stage')
    return {
      card: box(card),
      stage: box(stage),
      actions: box(actions),
      previews: [...root.querySelectorAll<HTMLElement>('.swl-preview')].map((preview) => ({
        depth: Number(preview.dataset.depth),
        ...box(preview),
      })),
    }
  })

  // The live-deck showcase theme sets `--swl-stack-offset`; the element's own
  // default is 10px. Read the resolved token so the styling can change without
  // making this geometry check stale.
  const offset = await page.evaluate(() => {
    const deck = document.querySelector<HTMLElement>('swipe-deck')
    if (!deck) throw new Error('the deck is missing')
    return Number.parseFloat(getComputedStyle(deck).getPropertyValue('--swl-stack-offset'))
  })
  expect(offset).toBeGreaterThan(0)
  const layers = [...geometry.previews].sort((a, b) => a.depth - b.depth)
  expect(layers.map((layer) => layer.depth)).toEqual([1, 2, 3])

  for (const layer of layers) {
    // Each layer starts one step lower than the one in front of it, which is the
    // sliver a reader sees beside the card. A scaled height would put every top
    // back at the card's and the stack would read as one edge.
    expect(layer.top - geometry.card.top).toBeCloseTo(layer.depth * offset, 0)
    // Narrower, not shorter: the taper is what separates the visible slivers.
    expect(layer.width).toBeLessThan(geometry.card.width)
    // The deepest layer ends at the edge of the room the stage reserves for it,
    // so nothing reaches the buttons below.
    expect(layer.bottom).toBeLessThanOrEqual(geometry.stage.bottom + 1)
    expect(layer.bottom).toBeLessThanOrEqual(geometry.actions.top + 1)
  }

  expect(layers.at(-1)?.bottom).toBeCloseTo(geometry.stage.bottom, 0)
  expect(layers.at(-1)?.width).toBeLessThan(layers[0]?.width ?? 0)

  expect(errors).toEqual([])
})

for (const width of [1280, 320]) {
  test(`the live deck container and stack stay decorated at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 900 })
    await page.goto('./live-deck')
    await expect(page.locator('.swl-card').first()).toContainText('Dune')
    await expect(page.locator('.swl-preview')).toHaveCount(3)

    const look = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.live-deck')
      const deck = document.querySelector<HTMLElement>('swipe-deck')
      const root = deck?.shadowRoot
      if (!panel || !deck || !root) throw new Error('the live deck is not mounted')
      const card = root.querySelector<HTMLElement>('.swl-card')
      const actions = root.querySelector<HTMLElement>('.swl-actions')
      const previews = [...root.querySelectorAll<HTMLElement>('.swl-preview')]
      if (!card || !actions || previews.length !== 3) {
        throw new Error('the live deck is missing part of its stage')
      }
      const panelStyle = getComputedStyle(panel)
      const deckStyle = getComputedStyle(deck)
      const cardStyle = getComputedStyle(card)
      const previewStyle = getComputedStyle(previews[0] as HTMLElement)
      const cardBox = card.getBoundingClientRect()
      const actionsBox = actions.getBoundingClientRect()
      return {
        panel: {
          radius: Number.parseFloat(panelStyle.borderTopLeftRadius),
          border: panelStyle.borderTopStyle,
          background: panelStyle.backgroundImage,
          shadow: panelStyle.boxShadow,
        },
        tokens: {
          offset: Number.parseFloat(deckStyle.getPropertyValue('--swl-stack-offset')),
          scale: Number.parseFloat(deckStyle.getPropertyValue('--swl-stack-scale')),
        },
        card: {
          background: cardStyle.backgroundImage,
          shadow: cardStyle.boxShadow,
          width: cardBox.width,
        },
        preview: {
          shadow: previewStyle.boxShadow,
          pointerEvents: previewStyle.pointerEvents,
        },
        layers: previews.map((preview) => {
          const box = preview.getBoundingClientRect()
          return {
            depth: Number(preview.dataset.depth),
            top: box.top - cardBox.top,
            width: box.width,
            left: box.left - cardBox.left,
            right: box.right - cardBox.right,
            pastButtons: box.bottom - actionsBox.top,
          }
        }),
        scrollsHorizontally:
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      }
    })

    expect(look.panel.radius).toBeGreaterThanOrEqual(16)
    expect(look.panel.border).toBe('solid')
    expect(look.panel.background).toContain('gradient')
    expect(look.panel.shadow).not.toBe('none')
    expect(look.card.background).toContain('gradient')
    expect(look.card.shadow).not.toBe('none')
    expect(look.preview.shadow).not.toBe('none')
    expect(look.preview.pointerEvents).toBe('none')
    expect(look.tokens.offset).toBeGreaterThan(0)
    expect(look.tokens.scale).toBeGreaterThan(0)
    expect(look.scrollsHorizontally).toBe(false)

    expect(look.layers.map((layer) => layer.depth).sort()).toEqual([1, 2, 3])
    for (const layer of look.layers) {
      expect(layer.top).toBeCloseTo(layer.depth * look.tokens.offset, 0)
      expect(layer.width).toBeLessThan(look.card.width)
      expect(layer.left).toBeGreaterThanOrEqual(-1)
      expect(layer.right).toBeLessThanOrEqual(1)
      expect(layer.pastButtons).toBeLessThanOrEqual(1)
    }
  })
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  // A narrower viewport used to collapse the stack onto one edge, and 320 is the
  // width the reflow checks use, so both narrow widths are measured rather than
  // the one a phone happens to have.
  for (const width of [390, 320]) {
    test(`the live deck keeps its stack out of the buttons at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('./live-deck')
      await expect(page.locator('.swl-preview')).toHaveCount(3)

      const overflow = await page.evaluate(() => {
        const root = document.querySelector('swipe-deck')?.shadowRoot
        const card = root?.querySelector<HTMLElement>('.swl-card')
        const actions = root?.querySelector<HTMLElement>('.swl-actions')
        if (!root || !card || !actions) throw new Error('the deck is missing part of its stage')
        const cardBox = card.getBoundingClientRect()
        const actionsBox = actions.getBoundingClientRect()
        // The offending layer is named by depth: at a narrow width the failure is
        // usually the deepest one reaching past the buttons, and a bare `false`
        // would not say which layer to look at.
        return [...root.querySelectorAll<HTMLElement>('.swl-preview')].flatMap((preview) => {
          const box = preview.getBoundingClientRect()
          const inside =
            box.left >= cardBox.left - 1 &&
            box.right <= cardBox.right + 1 &&
            box.bottom <= actionsBox.top + 1
          return inside
            ? []
            : [
                {
                  depth: Number(preview.dataset.depth),
                  pastLeft: Math.round(cardBox.left - box.left),
                  pastRight: Math.round(box.right - cardBox.right),
                  pastButtons: Math.round(box.bottom - actionsBox.top),
                },
              ]
        })
      })
      expect(overflow).toEqual([])
    })
  }

  test('the menu opens and lists the sections', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('./')

    await page.locator('.VPNavBarHamburger').click()
    await expect(page.locator('.VPNavScreen')).toBeVisible()
    await expect(page.locator('.VPNavScreen').getByRole('link', { name: 'Guide' })).toBeVisible()

    expect(errors).toEqual([])
  })
})
