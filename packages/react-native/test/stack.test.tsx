/**
 * React Native cannot load its own Flow source in Node, so this suite renders
 * against the same minimal mock the binding's conformance test uses.
 */
import type { Card, Engine, SourceAdapter } from '@swipeline/core'
import { createEngine } from '@swipeline/core'
import type { ElementType } from 'react'
import { AccessibilityInfo, Text } from 'react-native'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SwipeDeck } from '../src/index.js'

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles, flatten: (style: unknown) => style },
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
  PanResponder: { create: () => ({ panHandlers: {} }) },
}))

declare global {
  // React only runs `act` when the test environment opts in.
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const TEXT = Text as unknown as ElementType

const source: SourceAdapter<Card> = {
  id: 'stack',
  capabilities: { pagination: 'none' },
  async fetch() {
    return {
      items: ['First card', 'Second card', 'Third card', 'Fourth card'].map((title, index) => ({
        schemaVersion: 1 as const,
        id: `stack:${index + 1}`,
        sourceId: 'stack',
        title,
        fetchedAt: '2026-11-24T00:00:00.000Z',
      })),
    }
  },
  normalize(raw) {
    return raw
  },
}

type Renderer = TestRenderer.ReactTestRenderer

async function mount(props: { stack?: number } = {}): Promise<{
  store: Engine
  renderer: Renderer
}> {
  const store = createEngine({ deckId: 'stack', actor: 'reader', source })
  let renderer: Renderer | undefined
  await act(async () => {
    store.dispatch({ type: 'refill' })
    await store.whenSettled()
    renderer = TestRenderer.create(<SwipeDeck store={store} {...props} />)
  })
  if (!renderer) throw new Error('renderer was not created')
  return { store, renderer }
}

function previews(renderer: Renderer): TestRenderer.ReactTestInstance[] {
  return renderer.root.findAllByProps({ testID: 'swl-preview-card' })
}

describe('SwipeDeck stack (React Native)', () => {
  beforeEach(() => {
    vi.mocked(AccessibilityInfo.announceForAccessibility).mockClear()
  })

  it('renders one preview behind the current card by default', async () => {
    const { renderer } = await mount()
    expect(previews(renderer)).toHaveLength(1)
  })

  it('renders one preview per requested depth', async () => {
    const { renderer } = await mount({ stack: 2 })
    expect(previews(renderer)).toHaveLength(2)
  })

  it('steps each layer below the card and narrows it', async () => {
    type Transform = { scaleX: number } | { translateY: number }
    const transformsOf = (preview: TestRenderer.ReactTestInstance): Transform[] => {
      const style = preview.props.style as [unknown, { transform: Transform[] }]
      return style[1].transform
    }

    const { renderer } = await mount({ stack: 3 })
    // Deepest first, so the nearest card paints above the ones behind it.
    const transforms = previews(renderer).map(transformsOf)
    expect(
      transforms.map((transform) => transform.find((item) => 'translateY' in item)?.translateY),
    ).toEqual([30, 20, 10])
    // A vertical scale would cancel the drop; the narrowing has to be horizontal.
    const widths = transforms.map((transform) => transform.find((item) => 'scaleX' in item)?.scaleX)
    expect(widths[0]).toBeCloseTo(1 - 3 * 0.04)
    expect(widths[1]).toBeCloseTo(1 - 2 * 0.04)
    expect(widths[2]).toBeCloseTo(1 - 0.04)
  })

  it('hides previews from the platform accessibility tree', async () => {
    const { renderer } = await mount({ stack: 2 })
    for (const preview of previews(renderer)) {
      expect(preview.props.importantForAccessibility).toBe('no-hide-descendants')
      expect(preview.props.accessibilityElementsHidden).toBe(true)
      expect(preview.props.pointerEvents).toBe('none')
    }
  })

  it('renders no preview when the stack is zero', async () => {
    const { renderer } = await mount({ stack: 0 })
    expect(previews(renderer)).toHaveLength(0)
  })

  it('tells a custom renderer which depth it is drawing', async () => {
    const { store } = await mount()
    let renderer: Renderer | undefined
    await act(async () => {
      renderer = TestRenderer.create(
        <SwipeDeck
          store={store}
          stack={2}
          renderCard={(card, context) => (
            <Text>
              {card.title} at {context.depth}
            </Text>
          )}
        />,
      )
    })
    if (!renderer) throw new Error('renderer was not created')
    const text = renderer.root
      .findAllByType(TEXT)
      .map((node) =>
        Array.isArray(node.props.children)
          ? node.props.children.join('')
          : String(node.props.children ?? ''),
      )
    expect(text).toContain('First card at 0')
    expect(text).toContain('Second card at 1')
    expect(text).toContain('Third card at 2')
  })
})
