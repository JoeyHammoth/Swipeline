import {
  type Card,
  type CardAttribution,
  type CardFact,
  cardId,
  type FetchContext,
  type SourceAdapter,
  safeParseCard,
} from '@swipeline/core'

export interface MusicBrainzOptions {
  /** Injected in tests; defaults to global fetch. */
  fetch?: typeof globalThis.fetch
  /** Injected clock for deterministic `fetchedAt` and request spacing. */
  now?: () => number
  baseUrl?: string
  /** Releases per page. The search API accepts 1–100 and defaults to 25. */
  limit?: number
  /** Sent as `User-Agent`; MusicBrainz requires a contactable value. */
  userAgent?: string
  /** Minimum milliseconds between requests; MusicBrainz requires at least 1000. */
  minIntervalMs?: number
  retry?: { maxRetries?: number; sleep?: (ms: number) => Promise<void> }
}

export interface MusicBrainzRelease {
  id?: string | null
  title?: string | null
  disambiguation?: string | null
  date?: string | null
  country?: string | null
  status?: string | null
  'artist-credit'?: { name?: string | null; joinphrase?: string | null }[] | null
  'release-group'?: { 'primary-type'?: string | null; 'secondary-types'?: string[] | null } | null
  media?: { 'track-count'?: number | null }[] | null
}

const ATTRIBUTION: CardAttribution = {
  text: 'Data from MusicBrainz',
  url: 'https://musicbrainz.org',
  required: false,
}

const DEFAULT_USER_AGENT = 'Swipeline/0.4.1 (https://github.com/JoeyHammoth/Swipeline)'
const MAX_TAGS = 12
const MAX_LIMIT = 100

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
 * MusicBrainz releases as Cards, through the search API.
 *
 * The search endpoint pages by offset and the cursor is that offset string; a
 * page ends the walk when `offset + releases.length` reaches `count` or comes
 * back empty. MusicBrainz requires a contactable `User-Agent` and at most one
 * request per second, so the adapter spaces its requests and retries 429/5xx
 * with `Retry-After`.
 */
export function createMusicBrainzAdapter(
  options: MusicBrainzOptions = {},
): SourceAdapter<MusicBrainzRelease> {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const baseUrl = options.baseUrl ?? 'https://musicbrainz.org'
  const now = options.now ?? Date.now
  const sleep = options.retry?.sleep ?? delay
  const maxRetries = options.retry?.maxRetries ?? 2
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(options.limit ?? 25)))
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT
  const minIntervalMs = options.minIntervalMs ?? 1000
  let lastRequestAt: number | undefined

  async function request(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    let attempt = 0
    for (;;) {
      if (signal?.aborted) throw new Error('MusicBrainz request aborted')
      if (lastRequestAt !== undefined) {
        const wait = minIntervalMs - (now() - lastRequestAt)
        if (wait > 0) {
          if (signal?.aborted) throw new Error('MusicBrainz request aborted')
          await sleep(wait)
        }
      }
      if (signal?.aborted) throw new Error('MusicBrainz request aborted')
      lastRequestAt = now()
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
      if (!response.ok) throw new Error(`MusicBrainz responded ${response.status}`)
      const json = (await response.json()) as unknown
      if (json === null || typeof json !== 'object') {
        throw new Error('MusicBrainz returned no object')
      }
      return json as Record<string, unknown>
    }
  }

  return {
    id: 'musicbrainz',
    capabilities: { pagination: 'offset', search: true },
    attribution: ATTRIBUTION,
    async fetch(ctx: FetchContext) {
      const offset = ctx.cursor === undefined ? 0 : Number(ctx.cursor)
      if (!Number.isInteger(offset) || offset < 0) {
        throw new Error('MusicBrainz cursor must be a non-negative offset')
      }
      const url = new URL('/ws/2/release/', baseUrl)
      url.searchParams.set('query', ctx.query?.trim() || '*')
      url.searchParams.set('fmt', 'json')
      url.searchParams.set('limit', String(limit))
      url.searchParams.set('offset', String(offset))
      const json = await request(url.toString(), ctx.signal)
      const rows = Array.isArray(json.releases) ? (json.releases as MusicBrainzRelease[]) : []
      const count =
        typeof json.count === 'number' && Number.isFinite(json.count) ? json.count : rows.length
      const nextOffset = offset + rows.length
      if (rows.length === 0 || nextOffset >= count) return { items: rows }
      return { items: rows, nextCursor: String(nextOffset) }
    },
    normalize(raw: MusicBrainzRelease): Card | null {
      const id = asString(raw.id)
      const title = asString(raw.title)
      if (!id || !title) return null
      const card: Card = {
        schemaVersion: 1,
        id: cardId('musicbrainz', id),
        sourceId: 'musicbrainz',
        title,
        fetchedAt: new Date(now()).toISOString(),
        url: `https://musicbrainz.org/release/${id}`,
        attribution: ATTRIBUTION,
      }
      const credits: { name: string; joinphrase?: string }[] = []
      for (const credit of raw['artist-credit'] ?? []) {
        const name = asString(credit?.name)
        if (!name) continue
        const joinphrase = typeof credit?.joinphrase === 'string' ? credit.joinphrase : undefined
        credits.push(joinphrase === undefined ? { name } : { name, joinphrase })
      }
      if (credits.length > 0) {
        let subtitle = ''
        credits.forEach((credit, index) => {
          if (index > 0) {
            const previous = credits[index - 1]?.joinphrase
            subtitle += previous && previous.trim() !== '' ? previous : ' and '
          }
          subtitle += credit.name
        })
        card.subtitle = subtitle.trim()
      }
      const disambiguation = asString(raw.disambiguation)
      if (disambiguation) card.body = disambiguation
      const group = raw['release-group']
      const tags = [
        group?.['primary-type'],
        ...(group?.['secondary-types'] ?? []),
        raw.country,
        raw.status,
      ]
        .map((tag) => asString(tag)?.toLowerCase())
        .filter((tag): tag is string => Boolean(tag))
      const unique = [...new Set(tags)].slice(0, MAX_TAGS)
      if (unique.length > 0) card.tags = unique
      const facts: CardFact[] = []
      const date = asString(raw.date)
      if (date) facts.push({ label: 'Released', value: date })
      const country = asString(raw.country)
      if (country) facts.push({ label: 'Country', value: country })
      const tracks = (raw.media ?? []).reduce((total, medium) => {
        const count = asCount(medium?.['track-count'])
        return count === undefined ? total : total + count
      }, 0)
      if (tracks > 0) facts.push({ label: 'Tracks', value: tracks })
      const status = asString(raw.status)
      if (status) facts.push({ label: 'Status', value: status })
      if (facts.length > 0) card.facts = facts
      const parsed = safeParseCard(card)
      return parsed.success ? parsed.data : null
    },
  }
}
