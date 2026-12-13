import type { Card } from '@swipeline/core'

/**
 * Built-in card templates. A template decides *which* fields a card shows, not
 * how they look: every binding renders the same selection with its own markup, so
 * a deck looks consistent in React, the Web Component and (later) React Native.
 *
 * `compare` is deliberately absent: it needs two cards, which is a different
 * snapshot shape, and it is scheduled after M4.
 */
export const CARD_TEMPLATES = ['text', 'media', 'facts'] as const

export type CardTemplate = (typeof CARD_TEMPLATES)[number]

export function isCardTemplate(value: string): value is CardTemplate {
  return (CARD_TEMPLATES as readonly string[]).includes(value)
}

/**
 * Where a card sits in the deck. `0` is the interactive top card; `1` is the
 * card directly behind it. A renderer that draws a stack uses this to thin the
 * layers behind without guessing an index from its own position in the DOM.
 */
export interface CardRenderContext {
  depth: number
  isCurrent: boolean
}

/** One layer a deck should draw: the card, and how far behind the top it sits. */
export interface CardLayer<T> {
  card: T
  depth: number
}

/**
 * Layers behind the current card are capped. A stack is a depth cue, not a
 * list: every extra layer costs a full card render, and a hundred would be a
 * performance bug nobody sees as one.
 */
const MAX_DEPTH_BEHIND = 4

/**
 * The layers a deck should draw, current card first. `behind` is the number of
 * cards to show behind the current one, so `0` returns just the top card. The
 * result is clamped to the cards that exist and to `MAX_DEPTH_BEHIND`, which
 * means a binding can pass its prop straight through without bounds checks.
 */
export function stackedCards<T>(cards: readonly T[], behind: number): CardLayer<T>[] {
  if (!Number.isInteger(behind) || behind < 0) {
    throw new TypeError(`A stack depth must be a non-negative integer; received ${String(behind)}.`)
  }
  const visible = Math.min(behind, MAX_DEPTH_BEHIND) + 1
  return cards.slice(0, visible).map((card, depth) => ({ card, depth }))
}

type Media = NonNullable<Card['media']>[number]
type Fact = NonNullable<Card['facts']>[number]
type Attribution = NonNullable<Card['attribution']>

/** The subset of a card one template renders, ready for a view layer. */
export interface CardView {
  readonly template: CardTemplate
  readonly title: string
  readonly subtitle?: string
  readonly body?: string
  readonly media?: readonly Media[]
  readonly facts?: readonly Fact[]
  readonly tags?: readonly string[]
  readonly attribution?: Attribution
}

function heroMedia(card: Card): Media | undefined {
  return card.media?.find((media) => media.kind === 'image') ?? card.media?.[0]
}

/**
 * The fields a template shows, in render order. Attribution is always carried
 * through: some sources require credit, and a template must not drop it.
 *
 * | Template | Shows |
 * |---|---|
 * | `text` | title, subtitle, tags, body |
 * | `media` | hero image, title, subtitle, tags |
 * | `facts` | hero image, title, subtitle, facts strip |
 */
export function cardView(card: Card, template: CardTemplate = 'media'): CardView {
  if (!isCardTemplate(template)) {
    throw new TypeError(
      `Unknown card template "${String(template)}". Use one of: ${CARD_TEMPLATES.join(', ')}.`,
    )
  }

  const view: {
    -readonly [K in keyof CardView]: CardView[K]
  } = { template, title: card.title }
  if (card.subtitle !== undefined) view.subtitle = card.subtitle
  if (card.attribution !== undefined) view.attribution = card.attribution

  const hero = heroMedia(card)
  if (template !== 'text' && hero !== undefined) view.media = [hero]

  if (template === 'text') {
    if (card.body !== undefined) view.body = card.body
    if (card.tags && card.tags.length > 0) view.tags = [...card.tags]
  }

  if (template === 'media' && card.tags && card.tags.length > 0) {
    view.tags = [...card.tags]
  }

  // Products and rentals are defined by their spec strip; a card without facts
  // falls back to its subtitle rather than rendering an empty strip.
  if (template === 'facts' && card.facts && card.facts.length > 0) {
    view.facts = [...card.facts]
  }

  return view
}
