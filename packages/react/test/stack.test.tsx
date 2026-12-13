// @vitest-environment jsdom
import type { Card, SourceAdapter } from '@swipeline/core'
import { createEngine } from '@swipeline/core'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SwipeDeck } from '../src/index.js'

afterEach(cleanup)

const ISO = new Date(Date.UTC(2026, 10, 24)).toISOString()

function makeStore(total: number): ReturnType<typeof createEngine> {
  const source: SourceAdapter<{ id: string }> = {
    id: 'test',
    capabilities: { pagination: 'none' },
    async fetch() {
      return { items: Array.from({ length: total }, (_, index) => ({ id: String(index) })) }
    },
    normalize(raw) {
      const card: Card = {
        schemaVersion: 1,
        id: `test:${raw.id}`,
        sourceId: 'test',
        title: `Card ${raw.id}`,
        fetchedAt: ISO,
      }
      return card
    },
  }
  return createEngine({ deckId: 'test', actor: 'actor-1', source })
}

async function setup(total = 4) {
  const store = makeStore(total)
  store.dispatch({ type: 'refill' })
  await store.whenSettled()
  return { store }
}

function previews(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-depth]:not([data-depth="0"])')]
}

describe('SwipeDeck stack', () => {
  it('renders one preview behind the current card by default', async () => {
    const { store } = await setup()
    render(<SwipeDeck store={store} />)
    expect(previews()).toHaveLength(1)
    expect(previews()[0]?.dataset.depth).toBe('1')
  })

  it('renders one preview per requested depth', async () => {
    const { store } = await setup()
    render(<SwipeDeck store={store} stack={2} />)
    expect(previews().map((node) => node.dataset.depth)).toEqual(['1', '2'])
    expect(previews()[1]?.textContent).toContain('Card 2')
  })

  it('keeps the stack off the accessibility tree and out of the tab order', async () => {
    const { store } = await setup()
    render(<SwipeDeck store={store} stack={3} />)
    for (const preview of previews()) {
      expect(preview.getAttribute('aria-hidden')).toBe('true')
      expect(preview.hasAttribute('inert')).toBe(true)
    }
  })

  it('renders no preview when the stack is zero', async () => {
    const { store } = await setup()
    render(<SwipeDeck store={store} stack={0} />)
    expect(previews()).toHaveLength(0)
  })

  it('never asks for more layers than the deck has cards', async () => {
    const { store } = await setup(2)
    render(<SwipeDeck store={store} stack={4} />)
    expect(previews()).toHaveLength(1)
  })

  it('tells a custom renderer which depth it is drawing', async () => {
    const { store } = await setup()
    render(
      <SwipeDeck
        store={store}
        stack={2}
        renderCard={(card, context) => (
          <span>
            {card.title} at {context.depth}
            {context.isCurrent ? ' current' : ''}
          </span>
        )}
      />,
    )
    const depths = [...document.querySelectorAll('[data-depth]')].map((node) => node.textContent)
    expect(depths).toEqual(['Card 0 at 0 current', 'Card 1 at 1', 'Card 2 at 2'])
  })

  it('gives every layer a depth variable so CSS can style past the tokens', async () => {
    const { store } = await setup()
    render(<SwipeDeck store={store} stack={2} />)
    const depths = [...document.querySelectorAll<HTMLElement>('[data-depth]')].map((node) =>
      node.style.getPropertyValue('--swl-depth'),
    )
    expect(depths).toEqual(['0', '1', '2'])
  })
})
