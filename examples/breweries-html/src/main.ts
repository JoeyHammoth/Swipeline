import type { Card } from '@swipeline/core'
import { defineSwipeDeck } from '@swipeline/element'
import { createBreweriesDeck } from '../../shared/breweries'
import './app.css'

// The element styles its own card; this style block travels with the custom
// template because `renderCard` nodes live inside the element's shadow root.
const CARD_STYLES = `
  .brewery { display: grid; gap: 0.6rem; }
  .brewery__name { margin: 0; font-size: 1.25rem; line-height: 1.3; }
  .brewery__type { margin: 0; color: #c9c4ff; }
  .brewery__address { margin: 0; color: #d8d5ec; }
  .brewery__link { justify-self: start; color: #c9c4ff; }
  .brewery__tags { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0; padding: 0; list-style: none; }
  .brewery__tags li { padding: 0.1rem 0.5rem; border-radius: 999px; background: #2a2a4a; font-size: 0.75rem; }
  .brewery__attribution { margin: 0; font-size: 0.75rem; color: #a5a0c8; }
  .brewery__attribution a { color: inherit; }
`

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function renderBrewery(card: Card): Node {
  const wrapper = document.createElement('div')
  const style = document.createElement('style')
  style.textContent = CARD_STYLES
  const article = element('article', 'brewery')

  article.append(element('h2', 'brewery__name', card.title))
  if (card.subtitle) article.append(element('p', 'brewery__type', card.subtitle))
  if (card.body) article.append(element('p', 'brewery__address', card.body))
  if (card.tags && card.tags.length > 0) {
    const tags = element('ul', 'brewery__tags')
    for (const tag of card.tags) tags.append(element('li', '', tag))
    article.append(tags)
  }
  if (card.url) {
    const link = element('a', 'brewery__link', 'Website')
    link.href = card.url
    link.target = '_blank'
    link.rel = 'noreferrer noopener'
    article.append(link)
  }
  if (card.attribution) {
    const attribution = element('p', 'brewery__attribution')
    if (card.attribution.url) {
      const link = element('a', '', card.attribution.text)
      link.href = card.attribution.url
      link.target = '_blank'
      link.rel = 'noreferrer noopener'
      attribution.append(link)
    } else {
      attribution.textContent = card.attribution.text
    }
    article.append(attribution)
  }

  wrapper.append(style, article)
  return wrapper
}

const root = document.getElementById('root')
if (!root) throw new Error('The example markup is missing #root')

defineSwipeDeck()

const deck = document.createElement('swipe-deck')
deck.setAttribute('label', 'Brewery deck')
deck.renderCard = renderBrewery

const store = createBreweriesDeck()
deck.store = store
root.append(deck)
store.dispatch({ type: 'refill' })
