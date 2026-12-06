import {
  type Card,
  type CardAttribution,
  cardId,
  type FetchContext,
  type SourceAdapter,
  safeParseCard,
} from '@swipeline/core'

export interface HackerNewsOptions {
  /** Injected in tests; defaults to global fetch. */
  fetch?: typeof globalThis.fetch
  /** Injected clock for deterministic `fetchedAt`. */
  now?: () => number
  baseUrl?: string
  /** Stories per page. The Algolia API caps this at 1000. */
  limit?: number
  /** Algolia tag filter. `story` keeps stories and drops comments and polls. */
  tags?: string
  retry?: { maxRetries?: number; sleep?: (ms: number) => Promise<void> }
}

export interface HackerNewsHit {
  objectID?: string
  title?: string | null
  url?: string | null
  author?: string | null
  points?: number | null
  num_comments?: number | null
  created_at?: string | null
  story_text?: string | null
  _tags?: string[]
}

const ATTRIBUTION: CardAttribution = {
  text: 'Search data from Algolia for Hacker News',
  url: 'https://hn.algolia.com/api',
  required: true,
}

const ITEM_URL = 'https://news.ycombinator.com/item?id='

function asString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  return undefined
}

function asCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Hacker News stories as Cards, through the Algolia search API.
 *
 * That API pages from **zero**, unlike every other first-party adapter, so the
 * cursor is the page number and the last page is `page + 1 >= nbPages`. Stories
 * with no external link (Ask HN and similar) keep a discussion URL rather than
 * being dropped: the item page is the content.
 */
export function createHackerNewsAdapter(
  options: HackerNewsOptions = {},
): SourceAdapter<HackerNewsHit> {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const baseUrl = options.baseUrl ?? 'https://hn.algolia.com/api/v1'
  const limit = options.limit ?? 30
  const tags = options.tags ?? 'story'
  const now = options.now ?? Date.now
  const sleep = options.retry?.sleep ?? delay
  const maxRetries = options.retry?.maxRetries ?? 2

  async function request(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    let attempt = 0
    for (;;) {
      if (signal?.aborted) throw new Error('Hacker News request aborted')
      const init: RequestInit = { headers: { accept: 'application/json' } }
      if (signal) init.signal = signal
      const response = await fetchImpl(url, init)
      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          attempt += 1
          await sleep(300 * 2 ** (attempt - 1))
          continue
        }
      }
      if (!response.ok) throw new Error(`Hacker News search responded ${response.status}`)
      const json = (await response.json()) as unknown
      if (json === null || typeof json !== 'object')
        throw new Error('Hacker News search returned no object')
      return json as Record<string, unknown>
    }
  }

  return {
    id: 'hackernews',
    capabilities: { pagination: 'offset', search: true },
    attribution: ATTRIBUTION,
    async fetch(ctx: FetchContext) {
      const page = ctx.cursor === undefined ? 0 : Number(ctx.cursor)
      const url = new URL('/search', baseUrl)
      if (ctx.query?.trim()) url.searchParams.set('query', ctx.query.trim())
      if (tags) url.searchParams.set('tags', tags)
      url.searchParams.set('page', String(page))
      url.searchParams.set('hitsPerPage', String(limit))
      const json = await request(url.toString(), ctx.signal)
      const hits = Array.isArray(json.hits) ? (json.hits as HackerNewsHit[]) : []
      const nbPages = asCount(json.nbPages) ?? 0
      const nextCursor = hits.length > 0 && page + 1 < nbPages ? String(page + 1) : undefined
      return nextCursor === undefined ? { items: hits } : { items: hits, nextCursor }
    },
    normalize(raw: HackerNewsHit): Card | null {
      const externalId = asString(raw.objectID)
      const title = asString(raw.title)
      if (!externalId || !title) return null
      const card: Card = {
        schemaVersion: 1,
        id: cardId('hackernews', externalId),
        sourceId: 'hackernews',
        title,
        fetchedAt: new Date(now()).toISOString(),
        // A story with no external link is the discussion itself: dropping it
        // would remove Ask HN from the deck, which is a whole class of content.
        url: asString(raw.url) ?? `${ITEM_URL}${externalId}`,
        attribution: ATTRIBUTION,
      }
      const author = asString(raw.author)
      if (author) card.subtitle = author
      const facts: { label: string; value: string | number }[] = []
      const points = asCount(raw.points)
      if (points !== undefined) facts.push({ label: 'Points', value: points })
      const comments = asCount(raw.num_comments)
      if (comments !== undefined) facts.push({ label: 'Comments', value: comments })
      if (facts.length > 0) card.facts = facts
      const parsed = safeParseCard(card)
      return parsed.success ? parsed.data : null
    },
  }
}
