// @vitest-environment jsdom

import { type Card, createEngine, type SourceAdapter } from '@swipeline/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, type VNode } from 'vue'
import { SwipeDeck } from '../src/index.js'

const ISO = '2026-11-24T00:00:00.000Z'

function card(id: string, title: string): Card {
  return {
    schemaVersion: 1,
    id: `stack:${id}`,
    sourceId: 'stack',
    title,
    fetchedAt: ISO,
  }
}

const source: SourceAdapter<Card> = {
  id: 'stack',
  capabilities: { pagination: 'none' },
  async fetch() {
    return {
      items: [
        card('1', 'First card'),
        card('2', 'Second card'),
        card('3', 'Third card'),
        card('4', 'Fourth card'),
      ],
    }
  },
  normalize(raw) {
    return raw
  },
}

const mounted: Array<{ app: ReturnType<typeof createApp>; container: HTMLElement }> = []

afterEach(() => {
  for (const { app, container } of mounted.splice(0)) {
    app.unmount()
    container.remove()
  }
})

async function mount(
  props: Record<string, unknown> = {},
  slot?: (context: { card: Card; depth: number; isCurrent: boolean }) => VNode,
): Promise<HTMLElement> {
  const store = createEngine({ deckId: 'stack', actor: 'reader', source })
  const container = document.createElement('div')
  document.body.append(container)
  const app = createApp({
    render: () => h(SwipeDeck, { store, ...props }, slot ? { card: slot } : {}),
  })
  app.mount(container)
  mounted.push({ app, container })
  store.dispatch({ type: 'refill' })
  await store.whenSettled()
  await new Promise((resolve) => setTimeout(resolve, 0))
  return container
}

function previews(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('.swl-preview')]
}

describe('SwipeDeck stack (Vue)', () => {
  it('renders one preview behind the current card by default', async () => {
    const container = await mount()
    expect(previews(container)).toHaveLength(1)
    expect(previews(container)[0]?.dataset.depth).toBe('1')
  })

  it('renders one preview per requested depth', async () => {
    const container = await mount({ stack: 2 })
    expect(previews(container).map((node) => node.dataset.depth)).toEqual(['1', '2'])
    expect(previews(container)[1]?.textContent).toContain('Third card')
  })

  it('keeps previews out of the accessibility tree and the tab order', async () => {
    const container = await mount({ stack: 3 })
    for (const preview of previews(container)) {
      expect(preview.getAttribute('aria-hidden')).toBe('true')
      expect(preview.hasAttribute('inert')).toBe(true)
    }
  })

  it('renders no preview when the stack is zero', async () => {
    const container = await mount({ stack: 0 })
    expect(previews(container)).toHaveLength(0)
  })

  it('tells a custom slot which depth it is drawing', async () => {
    const container = await mount({ stack: 2 }, ({ card: drawn, depth }) =>
      h('span', null, `${drawn.title} at ${depth}`),
    )
    const text = [...container.querySelectorAll<HTMLElement>('[data-depth]')].map(
      (node) => node.textContent,
    )
    expect(text).toEqual(['First card at 0', 'Second card at 1', 'Third card at 2'])
  })
})
