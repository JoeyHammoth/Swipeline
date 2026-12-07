import type { Card } from '@swipeline/core'
import { defineSwipeDeck } from '@swipeline/element'
import { createIndexedDbStores } from '@swipeline/store-indexeddb'
import { createBreweriesDeck } from '../../shared/breweries'
import './app.css'

// The element styles its own card; this style block travels with the custom
// template because `renderCard` nodes live inside the element's shadow root.
// Colours are the element's tokens with the light theme's values as fallbacks,
// so the card follows a palette override instead of pinning light text that only
// looked right on the dark page background — the card surface is near-white.
const CARD_STYLES = `
  .brewery { display: grid; gap: 0.6rem; }
  .brewery__name { margin: 0; font-size: 1.25rem; line-height: 1.3; }
  .brewery__type { margin: 0; color: var(--swl-color-muted, #4b5563); }
  .brewery__address { margin: 0; }
  .brewery__link { justify-self: start; color: var(--swl-color-accent, #1e40af); }
  .brewery__tags { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0; padding: 0; list-style: none; }
  .brewery__tags li { padding: 0.1rem 0.5rem; border: 1px solid var(--swl-color-border, #8a8f9b); border-radius: 999px; background: var(--swl-color-bg, #ffffff); color: var(--swl-color-muted, #4b5563); font-size: 0.75rem; }
  .brewery__attribution { margin: 0; font-size: 0.75rem; color: var(--swl-color-muted, #4b5563); }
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
root.append(deck)

/** The filters Open Brewery DB's own parameters name, in the order the form shows them. */
const FILTER_NAMES = ['by_city', 'by_type', 'by_country', 'by_state'] as const

/**
 * The form's values as engine filters: a field left blank is a filter left off,
 * which the http-json adapter turns into no parameter at all.
 */
function filtersFor(form: HTMLFormElement): Record<string, unknown> {
  const data = new FormData(form)
  const filters: Record<string, unknown> = {}
  for (const name of FILTER_NAMES) {
    const value = String(data.get(name) ?? '').trim()
    if (value !== '') filters[name] = value
  }
  return filters
}

/** Mirrors the form into the address, so a filtered deck can be reloaded or shared. */
function writeFilters(form: HTMLFormElement): void {
  const data = new FormData(form)
  const url = new URL(location.href)
  for (const name of FILTER_NAMES) {
    const value = String(data.get(name) ?? '').trim()
    if (value === '') url.searchParams.delete(name)
    else url.searchParams.set(name, value)
  }
  if (url.href !== location.href) history.pushState(null, '', url)
}

/** Fills the form from the address; these values are free text, so nothing is rejected. */
function showFilters(form: HTMLFormElement): void {
  const params = new URLSearchParams(location.search)
  for (const name of FILTER_NAMES) {
    const field = form.elements.namedItem(name)
    if (field instanceof HTMLInputElement) field.value = params.get(name) ?? ''
  }
}

async function start(): Promise<void> {
  const filterForm = document.getElementById('brewery-filters')
  if (!(filterForm instanceof HTMLFormElement)) {
    throw new Error('The example markup is missing #brewery-filters')
  }

  // The IndexedDB log is the deck's memory: swipes and undo survive a reload,
  // and the next visit does not re-offer a brewery the reader already judged.
  const stores = await createIndexedDbStores({ name: 'swipeline-example-breweries' })
  const store = createBreweriesDeck(stores.events)
  deck.store = store

  showFilters(filterForm)

  filterForm.addEventListener('submit', (event) => {
    event.preventDefault()
    writeFilters(filterForm)
    // A pick is a step of its own, so it is pushed rather than replaced, and the
    // engine resets the deck onto the filters the API was given.
    store.dispatch({ type: 'setFilters', filters: filtersFor(filterForm) })
  })

  // Back and Forward walk the filters, so follow the address rather than keeping
  // whatever the deck rendered last. The address is already what was asked for.
  addEventListener('popstate', () => {
    showFilters(filterForm)
    store.dispatch({ type: 'setFilters', filters: filtersFor(filterForm) })
  })

  const chosen = filtersFor(filterForm)
  if (Object.keys(chosen).length === 0) store.dispatch({ type: 'refill' })
  else store.dispatch({ type: 'setFilters', filters: chosen })
}

void start()
