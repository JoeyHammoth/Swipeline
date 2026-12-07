import type { Card } from '@swipeline/core'
import { SwipeDeck } from '@swipeline/react'
import '@swipeline/react/styles.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createRecipesDeck, RECIPE_AREAS, RECIPE_CATEGORIES } from '../../shared/decks'
import './app.css'

/** The engine's filters, built from the two pickers; an empty picker is left out. */
function filtersFor(category: string, area: string): Record<string, unknown> {
  const filters: Record<string, unknown> = {}
  if (category !== '') filters.category = category
  if (area !== '') filters.area = area
  return filters
}

/** The value at `name`, if the picker offers it: a stale link must not 400. */
function initialValue(name: string, values: readonly string[]): string {
  const value = new URLSearchParams(location.search).get(name) ?? ''
  return values.includes(value) ? value : ''
}

/** Mirrors the pickers into the URL, so a chosen deck can be reloaded or shared. */
function writeFilters(category: string, area: string): void {
  const url = new URL(location.href)
  for (const [name, value] of [
    ['category', category],
    ['area', area],
  ] as const) {
    if (value === '') url.searchParams.delete(name)
    else url.searchParams.set(name, value)
  }
  if (url.href !== location.href) history.pushState(null, '', url)
}

const initialCategory = initialValue('category', RECIPE_CATEGORIES)
const initialArea = initialValue('area', RECIPE_AREAS)

function RecipeCard({ card }: { card: Card }) {
  const photo = card.media?.find((media) => media.kind === 'image')
  return (
    <div className="recipe">
      {photo ? (
        <img
          className="recipe__photo"
          src={photo.url}
          alt={photo.alt ?? `Photo of ${card.title}`}
          loading="lazy"
        />
      ) : null}
      <h2 className="recipe__title">{card.title}</h2>
      {card.subtitle ? <p className="recipe__subtitle">{card.subtitle}</p> : null}
      {card.facts && card.facts.length > 0 ? (
        <dl className="recipe__facts">
          {card.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.unit ? `${fact.value} ${fact.unit}` : fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {card.body ? <p className="recipe__body">{card.body}</p> : null}
      {card.attribution ? (
        <p className="recipe__attribution">
          <a href={card.attribution.url} target="_blank" rel="noreferrer noopener">
            {card.attribution.text}
          </a>
        </p>
      ) : null}
    </div>
  )
}

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('The example markup is missing #root')

// No event store is passed: this example uses the engine's memory log, so a
// reload starts a fresh deck. Swap in `createIndexedDbStores` to persist.
const store = createRecipesDeck()
if (initialCategory === '' && initialArea === '') {
  store.dispatch({ type: 'refill' })
} else {
  store.dispatch({ type: 'setFilters', filters: filtersFor(initialCategory, initialArea) })
}

function App() {
  const [category, setCategory] = useState(initialCategory)
  const [area, setArea] = useState(initialArea)

  // Back and Forward walk the chosen decks, so follow the address: the pickers
  // first, then the filters the deck is browsing.
  useEffect(() => {
    const followUrl = (): void => {
      const nextCategory = initialValue('category', RECIPE_CATEGORIES)
      const nextArea = initialValue('area', RECIPE_AREAS)
      setCategory(nextCategory)
      setArea(nextArea)
      store.dispatch({ type: 'setFilters', filters: filtersFor(nextCategory, nextArea) })
    }
    addEventListener('popstate', followUrl)
    return () => removeEventListener('popstate', followUrl)
  }, [])

  return (
    <>
      <div className="recipes-filter">
        <label htmlFor="recipe-category">Category</label>
        <select
          id="recipe-category"
          value={category}
          onChange={(event) => {
            const next = event.target.value
            setCategory(next)
            writeFilters(next, area)
            // The engine forwards these to `fetch`, where the adapter browses the
            // API's filter endpoint (or applies them to a search) and resets the deck.
            store.dispatch({ type: 'setFilters', filters: filtersFor(next, area) })
          }}
        >
          <option value="">All categories</option>
          {RECIPE_CATEGORIES.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
        <label htmlFor="recipe-area">Cuisine</label>
        <select
          id="recipe-area"
          value={area}
          onChange={(event) => {
            const next = event.target.value
            setArea(next)
            writeFilters(category, next)
            store.dispatch({ type: 'setFilters', filters: filtersFor(category, next) })
          }}
        >
          <option value="">All cuisines</option>
          {RECIPE_AREAS.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
      </div>
      <SwipeDeck
        store={store}
        label="Recipe deck"
        renderCard={(card) => <RecipeCard card={card} />}
      />
    </>
  )
}

createRoot(rootElement).render(<App />)
