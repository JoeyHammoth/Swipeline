import { describe, expect, it } from 'vitest'
import { stackedCards } from '../src/index.js'

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
const cards = ids.map((id) => ({ id }))

describe('stackedCards', () => {
  it('returns the current card alone when nothing is stacked behind it', () => {
    expect(stackedCards(cards, 0)).toEqual([{ card: cards[0], depth: 0 }])
  })

  it('returns one layer per depth, current card first', () => {
    expect(stackedCards(cards, 2)).toEqual([
      { card: cards[0], depth: 0 },
      { card: cards[1], depth: 1 },
      { card: cards[2], depth: 2 },
    ])
  })

  it('never renders more layers than there are cards', () => {
    expect(stackedCards(cards.slice(0, 2), 3)).toHaveLength(2)
  })

  it('caps the stack so a huge prop cannot create unbounded layers', () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ id: String(index) }))
    expect(stackedCards(many, 30)).toHaveLength(5)
  })

  it('handles an empty deck without inventing a card', () => {
    expect(stackedCards([], 3)).toEqual([])
  })

  it('rejects a depth that is not a whole, non-negative number', () => {
    expect(() => stackedCards(cards, -1)).toThrow(/non-negative integer/)
    expect(() => stackedCards(cards, 1.5)).toThrow(/non-negative integer/)
    expect(() => stackedCards(cards, Number.NaN)).toThrow(/non-negative integer/)
  })
})
