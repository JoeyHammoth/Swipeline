import {
  type Card,
  type CardAttribution,
  type CardFact,
  cardId,
  type FetchContext,
  type SourceAdapter,
  safeParseCard,
} from '@swipeline/core'

export interface GutendexOptions {
  /** Injected in tests; defaults to global fetch. */
  fetch?: typeof globalThis.fetch
  /** Injected clock for deterministic `fetchedAt`. */
  now?: () => number
  baseUrl?: string
  retry?: { maxRetries?: number; sleep?: (ms: number) => Promise<void> }
}

export interface GutendexAuthor {
  name?: string | null
}

export interface GutendexBook {
  id?: number | null
  title?: string | null
  authors?: GutendexAuthor[] | null
  summaries?: string[] | null
  subjects?: string[] | null
  bookshelves?: string[] | null
  languages?: string[] | null
  copyright?: boolean | null
  formats?: Record<string, string | null> | null
  download_count?: number | null
}

const ATTRIBUTION: CardAttribution = {
  text: 'Data from Project Gutenberg',
  url: 'https://www.gutenberg.org',
  required: true,
}

const MAX_TAGS = 12
const FALLBACK_URL = 'https://www.gutenberg.org/ebooks/'

function asString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  return undefined
}

function asCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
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
 * Project Gutenberg's catalogue as Cards, through Gutendex.
 *
 * The API returns `next` as a URL rather than an offset, so the cursor is that
 * link and a response with `next: null` ends the walk. The card id is
 * `gutenberg:<id>`, matching the source the books come from rather than the
 * gateway that serves them.
 */
export function createGutendexAdapter(options: GutendexOptions = {}): SourceAdapter<GutendexBook> {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const baseUrl = options.baseUrl ?? 'https://gutendex.com'
  const now = options.now ?? Date.now
  const sleep = options.retry?.sleep ?? delay
  const maxRetries = options.retry?.maxRetries ?? 2

  async function request(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    let attempt = 0
    for (;;) {
      if (signal?.aborted) throw new Error('Gutendex request aborted')
      const init: RequestInit = { headers: { accept: 'application/json' } }
      if (signal) init.signal = signal
      const response = await fetchImpl(url, init)
      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          const hinted = retryAfterMs(response.headers.get('retry-after'))
          attempt += 1
          await sleep(hinted ?? 300 * 2 ** (attempt - 1))
          continue
        }
      }
      if (!response.ok) throw new Error(`Gutendex responded ${response.status}`)
      const json = (await response.json()) as unknown
      if (json === null || typeof json !== 'object') {
        throw new Error('Gutendex returned no object')
      }
      return json as Record<string, unknown>
    }
  }

  return {
    id: 'gutenberg',
    capabilities: { pagination: 'cursor', search: true },
    attribution: ATTRIBUTION,
    async fetch(ctx: FetchContext) {
      let requested: string
      if (ctx.cursor !== undefined) {
        requested = ctx.cursor
      } else {
        const url = new URL('/books', baseUrl)
        const query = ctx.query?.trim()
        if (query) url.searchParams.set('search', query)
        requested = url.toString()
      }
      const json = await request(requested, ctx.signal)
      const rows = Array.isArray(json.results) ? (json.results as GutendexBook[]) : []
      const next = asString(json.next)
      if (!next) return { items: rows }
      // Gutendex returns an absolute link; resolve a relative one the same way.
      return { items: rows, nextCursor: new URL(next, requested).toString() }
    },
    normalize(raw: GutendexBook): Card | null {
      const externalId =
        typeof raw.id === 'number' && Number.isFinite(raw.id) && raw.id > 0
          ? String(raw.id)
          : undefined
      const title = asString(raw.title)
      if (!externalId || !title) return null
      const formats = raw.formats && typeof raw.formats === 'object' ? raw.formats : {}
      const card: Card = {
        schemaVersion: 1,
        id: cardId('gutenberg', externalId),
        sourceId: 'gutenberg',
        title,
        fetchedAt: new Date(now()).toISOString(),
        url: asString(formats['text/html']) ?? `${FALLBACK_URL}${externalId}`,
        attribution: ATTRIBUTION,
      }
      const authors = (raw.authors ?? [])
        .map((author) => asString(author?.name))
        .filter((name): name is string => Boolean(name))
      if (authors.length > 0) card.subtitle = authors.join(' and ')
      const summary = (raw.summaries ?? [])
        .map((entry) => asString(entry))
        .find((entry): entry is string => Boolean(entry))
      if (summary) card.body = summary
      const cover = asString(formats['image/jpeg'])
      if (cover) card.media = [{ kind: 'image', url: cover, alt: `Cover of ${title}` }]
      const tags = [...(raw.subjects ?? []), ...(raw.bookshelves ?? [])]
        .map((tag) => asString(tag)?.toLowerCase())
        .filter((tag): tag is string => Boolean(tag))
      const unique = [...new Set(tags)].slice(0, MAX_TAGS)
      if (unique.length > 0) card.tags = unique
      const facts: CardFact[] = []
      const downloads = asCount(raw.download_count)
      if (downloads !== undefined) facts.push({ label: 'Downloads', value: downloads })
      const languages = (raw.languages ?? [])
        .map((language) => asString(language))
        .filter((language): language is string => Boolean(language))
      if (languages.length > 0) facts.push({ label: 'Languages', value: languages.join(', ') })
      if (typeof raw.copyright === 'boolean') {
        facts.push({ label: 'Copyright', value: raw.copyright ? 'Yes' : 'No' })
      }
      if (facts.length > 0) card.facts = facts
      const parsed = safeParseCard(card)
      return parsed.success ? parsed.data : null
    },
  }
}
