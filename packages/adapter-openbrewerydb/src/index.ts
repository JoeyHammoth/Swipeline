import {
  type Card,
  type CardAttribution,
  type CardFact,
  cardId,
  type FetchContext,
  type SourceAdapter,
  safeParseCard,
} from '@swipeline/core'

export interface OpenBreweryDbOptions {
  /** Injected in tests; defaults to global fetch. */
  fetch?: typeof globalThis.fetch
  /** Injected clock for deterministic `fetchedAt`. */
  now?: () => number
  baseUrl?: string
  /** Breweries per page. The API accepts 1–200 and defaults to 50. */
  perPage?: number
  /** Sent as `User-Agent`; the API asks callers to identify the client. */
  userAgent?: string
  retry?: { maxRetries?: number; sleep?: (ms: number) => Promise<void> }
}

export interface OpenBreweryDbBrewery {
  id?: string | null
  name?: string | null
  brewery_type?: string | null
  address_1?: string | null
  city?: string | null
  state_province?: string | null
  postal_code?: string | null
  country?: string | null
  website_url?: string | null
}

const ATTRIBUTION: CardAttribution = {
  text: 'Data from Open Brewery DB',
  url: 'https://www.openbrewerydb.org',
  required: true,
}

const DEFAULT_USER_AGENT = 'Swipeline/0.4.1 (https://github.com/JoeyHammoth/Swipeline)'
const FILTERS = ['by_type', 'by_city', 'by_country', 'by_state'] as const
const MAX_TAGS = 12
const MAX_PER_PAGE = 200

function asString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  return undefined
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
  const date = Date.parse(header)
  if (Number.isFinite(date)) return Math.max(0, date - Date.now())
  return undefined
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Open Brewery DB breweries as Cards, through its keyless JSON API.
 *
 * List responses are bare arrays with no total and no next link, so the only
 * signal that another page exists is a page coming back full: `nextCursor` is
 * set when a page has `perPage` rows and left undefined otherwise, which makes
 * the empty page at the end terminate the walk. A missing website is not a bad
 * row; only a record without an `id` or a `name` is dropped.
 */
export function createOpenBreweryDbAdapter(
  options: OpenBreweryDbOptions = {},
): SourceAdapter<OpenBreweryDbBrewery> {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const baseUrl = options.baseUrl ?? 'https://api.openbrewerydb.org'
  const now = options.now ?? Date.now
  const sleep = options.retry?.sleep ?? delay
  const maxRetries = options.retry?.maxRetries ?? 2
  const perPage = Math.min(MAX_PER_PAGE, Math.max(1, Math.floor(options.perPage ?? 50)))
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT

  async function request(url: string, signal?: AbortSignal): Promise<OpenBreweryDbBrewery[]> {
    let attempt = 0
    for (;;) {
      if (signal?.aborted) throw new Error('Open Brewery DB request aborted')
      const init: RequestInit = {
        headers: { accept: 'application/json', 'user-agent': userAgent },
        ...(signal ? { signal } : {}),
      }
      const response = await fetchImpl(url, init)
      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          const hinted = retryAfterMs(response.headers.get('retry-after'))
          attempt += 1
          await sleep(hinted ?? 300 * 2 ** (attempt - 1))
          continue
        }
      }
      if (!response.ok) throw new Error(`Open Brewery DB responded ${response.status}`)
      const json = (await response.json()) as unknown
      if (!Array.isArray(json)) {
        throw new Error('Open Brewery DB returned no array')
      }
      return json as OpenBreweryDbBrewery[]
    }
  }

  return {
    id: 'openbrewerydb',
    capabilities: {
      pagination: 'offset',
      search: true,
      filters: [...FILTERS],
    },
    attribution: ATTRIBUTION,
    async fetch(ctx: FetchContext) {
      const page = ctx.cursor === undefined ? 1 : Number(ctx.cursor)
      if (!Number.isInteger(page) || page < 1) {
        throw new Error('Open Brewery DB cursor must be a positive page number')
      }
      const query = ctx.query?.trim()
      const url = new URL(query ? '/v1/breweries/search' : '/v1/breweries', baseUrl)
      if (query) url.searchParams.set('query', query)
      url.searchParams.set('page', String(page))
      url.searchParams.set('per_page', String(perPage))
      for (const name of FILTERS) {
        const value = ctx.filters?.[name]
        if (typeof value === 'string' && value.trim() !== '') {
          url.searchParams.set(name, value.trim())
        }
      }
      const rows = await request(url.toString(), ctx.signal)
      if (rows.length === perPage) {
        return { items: rows, nextCursor: String(page + 1) }
      }
      return { items: rows }
    },
    normalize(raw: OpenBreweryDbBrewery): Card | null {
      const externalId = asString(raw.id)
      const title = asString(raw.name)
      if (!externalId || !title) return null
      const breweryType = asString(raw.brewery_type)
      const city = asString(raw.city)
      const state = asString(raw.state_province)
      const country = asString(raw.country)
      const card: Card = {
        schemaVersion: 1,
        id: cardId('openbrewerydb', externalId),
        sourceId: 'openbrewerydb',
        title,
        fetchedAt: new Date(now()).toISOString(),
        attribution: ATTRIBUTION,
      }
      if (breweryType) card.subtitle = breweryType
      const street = asString(raw.address_1)
      if (street) {
        const parts = [street, city, state, asString(raw.postal_code)].filter(
          (part): part is string => Boolean(part),
        )
        card.body = parts.join(', ')
      }
      const website = asString(raw.website_url)
      if (website && isHttpUrl(website)) card.url = website
      const tags = [breweryType, country, city]
        .map((tag) => tag?.toLowerCase())
        .filter((tag): tag is string => Boolean(tag))
      const unique = [...new Set(tags)].slice(0, MAX_TAGS)
      if (unique.length > 0) card.tags = unique
      const facts: CardFact[] = []
      const location = [city, state, country]
        .filter((part): part is string => Boolean(part))
        .join(', ')
      if (location) facts.push({ label: 'Location', value: location })
      if (breweryType) facts.push({ label: 'Type', value: breweryType })
      if (facts.length > 0) card.facts = facts
      const parsed = safeParseCard(card)
      return parsed.success ? parsed.data : null
    },
  }
}
