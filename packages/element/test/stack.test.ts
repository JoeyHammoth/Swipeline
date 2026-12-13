// @vitest-environment jsdom

import { type Card, createEngine, type SourceAdapter } from '@swipeline/core'
import { describe, expect, it } from 'vitest'
import { SwipeDeckElement } from '../src/index.js'

function card(id: string, title: string): Card {
  return {
    schemaVersion: 1,
    id: `test:${id}`,
    sourceId: 'test',
    title,
    fetchedAt: '2026-11-24T00:00:00.000Z',
  }
}

const source: SourceAdapter<Card> = {
  id: 'test',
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

async function makeElement(): Promise<{
  element: SwipeDeckElement
  engine: ReturnType<typeof createEngine>
}> {
  const engine = createEngine({ deckId: 'test', actor: 'reader', source })
  const element = new SwipeDeckElement()
  element.store = engine
  document.body.append(element)
  engine.dispatch({ type: 'refill' })
  await engine.whenSettled()
  await new Promise((resolve) => setTimeout(resolve, 0))
  return { element, engine }
}

function previews(element: SwipeDeckElement): Element[] {
  return [...(element.shadowRoot?.querySelectorAll('[part="preview"]') ?? [])]
}

describe('swipe-deck stack', () => {
  it('renders one preview behind the current card by default', async () => {
    const { element } = await makeElement()
    expect(previews(element)).toHaveLength(1)
    expect((previews(element)[0] as HTMLElement).dataset.depth).toBe('1')
    element.remove()
  })

  it('takes the stack depth from the attribute', async () => {
    const { element } = await makeElement()
    element.setAttribute('stack', '2')
    expect(previews(element).map((node) => (node as HTMLElement).dataset.depth)).toEqual(['1', '2'])
    expect(previews(element)[1]?.textContent).toContain('Third card')
    element.remove()
  })

  it('takes the stack depth from the property and reflects it', async () => {
    const { element } = await makeElement()
    element.stack = 1
    expect(element.getAttribute('stack')).toBe('1')
    expect(previews(element)).toHaveLength(1)
    element.remove()
  })

  it('keeps previews out of the accessibility tree and the tab order', async () => {
    const { element } = await makeElement()
    element.setAttribute('stack', '3')
    for (const preview of previews(element)) {
      expect(preview.getAttribute('aria-hidden')).toBe('true')
      expect(preview.hasAttribute('inert')).toBe(true)
    }
    element.remove()
  })

  it('stops at the cards the deck actually has', async () => {
    const { element } = await makeElement()
    element.setAttribute('stack', '99')
    expect(previews(element)).toHaveLength(3)
    element.remove()
  })

  it('reports an unknown stack value instead of falling back silently', async () => {
    const { element } = await makeElement()
    let detail: unknown
    element.addEventListener('error', (event) => {
      detail = (event as unknown as CustomEvent).detail
    })
    element.setAttribute('stack', 'two')
    expect(detail).toBeInstanceOf(TypeError)
    expect(previews(element)).toHaveLength(1)
    element.remove()
  })

  it('tells a custom renderer which depth it is drawing', async () => {
    const { element } = await makeElement()
    element.renderCard = (rendered, context) => {
      const node = document.createElement('p')
      node.textContent = `${rendered.title} at ${context.depth}`
      return node
    }
    element.setAttribute('stack', '2')
    const text = [...(element.shadowRoot?.querySelectorAll('[data-depth]') ?? [])].map(
      (node) => node.textContent,
    )
    expect(text).toEqual(['First card at 0', 'Second card at 1', 'Third card at 2'])
    element.remove()
  })
})
