import {
  createHttpJsonAdapter,
  type HttpJsonAdapter,
  type HttpJsonAdapterConfig,
} from '@swipeline/adapter-http-json'
import { createEngine, type Engine, type EventStore } from '@swipeline/core'

/**
 * The declarative route against a real API, with no adapter package: a URL
 * template, an items path and a field map. Open Brewery DB pages by number and
 * takes `per_page` rather than `limit`/`offset`, which the template covers —
 * `{page}` and `{limit}` are substituted before the request is built, so page
 * mode does not append its own `page`/`limit` parameters on top.
 *
 * The row is dropped only when `id` or `name` is missing; a brewery with no
 * website still makes a card, because `url` is optional.
 */
export const openBreweryDbSource: HttpJsonAdapterConfig = {
  id: 'openbrewerydb',
  url: 'https://api.openbrewerydb.org/v1/breweries?page={page}&per_page={limit}',
  map: {
    id: 'id',
    title: 'name',
    subtitle: 'brewery_type',
    body: 'address_1',
    tags: 'brewery_type',
    url: 'website_url',
  },
  pagination: { mode: 'page', pageSize: 20 },
  // Search is a different path (`/v1/breweries/search`), and a declarative
  // mapping cannot switch paths mid-walk, so the query parameter stays off.
  queryParam: false,
  filters: ['by_type', 'by_city', 'by_country', 'by_state'],
  attribution: {
    text: 'Data from Open Brewery DB',
    url: 'https://www.openbrewerydb.org',
    required: true,
  },
}

/** `fetch` is injectable so tests replay a recorded page instead of calling out. */
export function createBreweriesSource(
  options: { fetch?: typeof globalThis.fetch } = {},
): HttpJsonAdapter {
  const config: HttpJsonAdapterConfig = { ...openBreweryDbSource }
  if (options.fetch) config.fetch = options.fetch
  return createHttpJsonAdapter(config)
}

export function createBreweriesDeck(events?: EventStore): Engine {
  const source = createBreweriesSource()
  return createEngine(
    events
      ? { deckId: 'breweries', actor: 'local-reader', source, events }
      : { deckId: 'breweries', actor: 'local-reader', source },
  )
}
