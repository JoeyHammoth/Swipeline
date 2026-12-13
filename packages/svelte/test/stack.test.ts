// @vitest-environment jsdom

import { type Card, createEngine, type SourceAdapter } from '@swipeline/core'
import { mount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { SwipeDeck } from '../src/index.js'
import type { SwipeDeckProps } from '../src/types.js'
import CardLayerProbe from './fixtures/CardLayerProbe.svelte'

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

const containers: HTMLElement[] = []

afterEach(() => {
  for (const container of containers.splice(0)) container.remove()
})

async function mountDeck(
  props: Partial<SwipeDeckProps> = {},
  component: typeof SwipeDeck | typeof CardLayerProbe = SwipeDeck,
): Promise<HTMLElement> {
  const store = createEngine({ deckId: 'stack', actor: 'reader', source })
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  mount(component, { target: container, props: { store, ...props } })
  store.dispatch({ type: 'refill' })
  await store.whenSettled()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const element = container.firstElementChild
  if (!(element instanceof HTMLElement)) throw new Error('The deck did not render')
  return container
}

function previews(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('.swl-preview')]
}

describe('SwipeDeck stack (Svelte)', () => {
  it('renders one preview behind the current card by default', async () => {
    const container = await mountDeck()
    expect(previews(container)).toHaveLength(1)
    expect(previews(container)[0]?.dataset.depth).toBe('1')
  })

  it('renders one preview per requested depth', async () => {
    const container = await mountDeck({ stack: 2 })
    expect(previews(container).map((node) => node.dataset.depth)).toEqual(['1', '2'])
    expect(previews(container)[1]?.textContent).toContain('Third card')
  })

  it('keeps previews out of the accessibility tree and the tab order', async () => {
    const container = await mountDeck({ stack: 3 })
    for (const preview of previews(container)) {
      expect(preview.getAttribute('aria-hidden')).toBe('true')
      expect(preview.hasAttribute('inert')).toBe(true)
    }
  })

  it('renders no preview when the stack is zero', async () => {
    const container = await mountDeck({ stack: 0 })
    expect(previews(container)).toHaveLength(0)
  })

  it('tells a custom snippet which depth it is drawing', async () => {
    const container = await mountDeck({ stack: 2 }, CardLayerProbe)
    const text = [...container.querySelectorAll<HTMLElement>('.probe')].map(
      (node) => node.textContent,
    )
    expect(text).toEqual(['First card at 0', 'Second card at 1', 'Third card at 2'])
  })
})
