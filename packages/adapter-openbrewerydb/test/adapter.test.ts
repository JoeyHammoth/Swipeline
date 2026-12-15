import { assertAdapterConformance } from '@swipeline/adapter-testkit'
import { describe, expect, it, vi } from 'vitest'
import { createOpenBreweryDbAdapter, type OpenBreweryDbBrewery } from '../src/index.js'
import fixture from './fixtures/breweries.json' with { type: 'json' }

const breweries = fixture as OpenBreweryDbBrewery[]

function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('open brewery db adapter', () => {
  it('passes adapter conformance', () => {
    const report = assertAdapterConformance(createOpenBreweryDbAdapter(), {
      validRaw: breweries,
      invalidRaw: [{ name: 'No id' }, { id: 'no-name' }] as OpenBreweryDbBrewery[],
    })
    expect(report.checked).toBe(2)
    expect(report.dropped).toBe(2)
  })

  it('maps a brewery to title, type, address, tags and facts', () => {
    const card = createOpenBreweryDbAdapter().normalize(breweries[0] as OpenBreweryDbBrewery)
    expect(card?.id).toBe('openbrewerydb:b54f7a4c-1a1e-4c3b-9d5f-0d8a2f1e6c11')
    expect(card?.sourceId).toBe('openbrewerydb')
    expect(card?.title).toBe('Sunrise Brewing')
    expect(card?.subtitle).toBe('micro')
    expect(card?.body).toBe('12 Mill Lane, Portland, Maine, 04101')
    expect(card?.url).toBe('https://sunrise.example')
    expect(card?.tags).toEqual(['micro', 'united states', 'portland'])
    expect(card?.facts).toEqual([
      { label: 'Location', value: 'Portland, Maine, United States' },
      { label: 'Type', value: 'micro' },
    ])
    expect(card?.attribution).toEqual({
      text: 'Data from Open Brewery DB',
      url: 'https://www.openbrewerydb.org',
      required: true,
    })
  })

  it('keeps a brewery with no website and omits a body without a street', () => {
    const adapter = createOpenBreweryDbAdapter()
    const card = adapter.normalize(breweries[1] as OpenBreweryDbBrewery)
    expect(card?.title).toBe('Harbour Cider House')
    expect(card?.url).toBeUndefined()
    expect(card?.body).toBeUndefined()
    expect(card?.tags).toEqual(['cidery', 'canada', 'halifax'])
    expect(card?.facts).toEqual([
      { label: 'Location', value: 'Halifax, Nova Scotia, Canada' },
      { label: 'Type', value: 'cidery' },
    ])

    expect(adapter.normalize({})).toBeNull()
    expect(adapter.normalize({ id: 'no-name' })).toBeNull()
    expect(adapter.normalize({ name: 'no-id' })).toBeNull()
  })

  it('normalizes and deduplicates tags, and ignores a malformed website', () => {
    const card = createOpenBreweryDbAdapter().normalize({
      id: 'dup',
      name: 'Dup Yard',
      brewery_type: 'Micro',
      city: 'Portland',
      country: 'portland',
      website_url: 'not a url',
    })
    expect(card?.tags).toEqual(['micro', 'portland'])
    expect(card?.url).toBeUndefined()
  })

  it('pages by number and ends on the empty page with no next cursor', async () => {
    const fetch = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input))
      return url.searchParams.get('page') === '2' ? response([]) : response(fixture)
    })
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      perPage: 2,
    })

    const first = await adapter.fetch({})
    const firstUrl = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(firstUrl.pathname).toBe('/v1/breweries')
    expect(firstUrl.searchParams.get('page')).toBe('1')
    expect(firstUrl.searchParams.get('per_page')).toBe('2')
    expect(first.items).toHaveLength(2)
    expect(first.nextCursor).toBe('2')

    const last = await adapter.fetch({ cursor: '2' })
    const lastUrl = new URL(String(fetch.mock.calls[1]?.[0]))
    expect(lastUrl.searchParams.get('page')).toBe('2')
    expect(last.items).toEqual([])
    expect(last.nextCursor).toBeUndefined()
  })

  it('stops when a page is shorter than per_page', async () => {
    const fetch = vi.fn(async (_input: string | URL) => response(fixture))
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })

    const page = await adapter.fetch({})
    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.searchParams.get('per_page')).toBe('50')
    expect(page.items).toHaveLength(2)
    expect(page.nextCursor).toBeUndefined()
  })

  it('switches to the search endpoint and forwards declared filters', async () => {
    const fetch = vi.fn(async (_input: string | URL) => response([]))
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })

    await adapter.fetch({
      query: 'dog',
      filters: {
        by_type: 'micro',
        by_city: 'Portland',
        by_country: 'United States',
        by_state: 'Maine',
      },
    })

    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.pathname).toBe('/v1/breweries/search')
    expect(url.searchParams.get('query')).toBe('dog')
    expect(url.searchParams.get('by_type')).toBe('micro')
    expect(url.searchParams.get('by_city')).toBe('Portland')
    expect(url.searchParams.get('by_country')).toBe('United States')
    expect(url.searchParams.get('by_state')).toBe('Maine')
  })

  it('sends an identifying user agent and retries a rate-limited response with Retry-After', async () => {
    const sleep = vi.fn(async (_ms: number) => {})
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response({}, 429, { 'retry-after': '2' }))
      .mockResolvedValueOnce(response(fixture))
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      retry: { sleep },
      userAgent: 'SwipelineTest/1.0 (https://example.test)',
    })

    const page = await adapter.fetch({})
    const init = fetch.mock.calls[1]?.[1] as RequestInit | undefined
    expect(new Headers(init?.headers).get('user-agent')).toBe(
      'SwipelineTest/1.0 (https://example.test)',
    )
    expect(page.items).toHaveLength(2)
    expect(sleep).toHaveBeenCalledWith(2000)
  })

  it('rejects a cursor that is not a positive integer before fetching', async () => {
    const fetch = vi.fn(async (_input: string | URL) => response(fixture))
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })

    for (const cursor of ['0', '-1', '1.5', 'next', '']) {
      await expect(adapter.fetch({ cursor })).rejects.toThrow(
        'Open Brewery DB cursor must be a positive page number',
      )
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('clamps per_page into the API range, trims blank query and filters, and honours baseUrl', async () => {
    const fetch = vi.fn(async (_input: string | URL) => response([]))
    const make = (perPage: number) =>
      createOpenBreweryDbAdapter({
        fetch: fetch as unknown as typeof globalThis.fetch,
        baseUrl: 'https://breweries.example/api',
        perPage,
      })

    await make(999).fetch({ query: '   ', filters: { by_type: '   ', by_city: '' } })
    const high = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(high.origin + high.pathname).toBe('https://breweries.example/v1/breweries')
    expect(high.searchParams.get('per_page')).toBe('200')
    expect(high.searchParams.has('query')).toBe(false)
    expect(high.searchParams.has('by_type')).toBe(false)
    expect(high.searchParams.has('by_city')).toBe(false)

    await make(0).fetch({})
    const low = new URL(String(fetch.mock.calls[1]?.[0]))
    expect(low.searchParams.get('per_page')).toBe('1')
  })

  it('throws on a non-array payload and a non-retryable status', async () => {
    const adapter = (fetch: typeof globalThis.fetch) => createOpenBreweryDbAdapter({ fetch })

    await expect(
      adapter(
        vi.fn(async () => response({ breweries: [] })) as unknown as typeof globalThis.fetch,
      ).fetch({}),
    ).rejects.toThrow('Open Brewery DB returned no array')

    const fetch = vi.fn(async () => response({}, 404))
    await expect(adapter(fetch as unknown as typeof globalThis.fetch).fetch({})).rejects.toThrow(
      'Open Brewery DB responded 404',
    )
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('retries 5xx responses with exponential backoff and stops after maxRetries', async () => {
    const sleep = vi.fn(async (_ms: number) => {})
    const fetch = vi.fn(async () => response({}, 503))
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      retry: { maxRetries: 2, sleep },
    })

    await expect(adapter.fetch({})).rejects.toThrow('Open Brewery DB responded 503')
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls).toEqual([[300], [600]])
  })

  it('reads an HTTP-date Retry-After header', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T00:00:00.000Z'))
    try {
      const sleep = vi.fn(async (_ms: number) => {})
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(
          response({}, 429, { 'retry-after': 'Tue, 15 Dec 2026 00:00:05 GMT' }),
        )
        .mockResolvedValueOnce(response(fixture))
      const adapter = createOpenBreweryDbAdapter({
        fetch: fetch as unknown as typeof globalThis.fetch,
        retry: { sleep },
      })

      const page = await adapter.fetch({})
      expect(page.items).toHaveLength(2)
      expect(sleep).toHaveBeenCalledWith(5000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('honours a pre-aborted signal and skips the request', async () => {
    const fetch = vi.fn(async (_input: string | URL) => response(fixture))
    const adapter = createOpenBreweryDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    const controller = new AbortController()
    controller.abort()

    await expect(adapter.fetch({ signal: controller.signal })).rejects.toThrow(
      'Open Brewery DB request aborted',
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('joins the full street address, keeps an http link and uses the injected clock', () => {
    const adapter = createOpenBreweryDbAdapter({ now: () => Date.UTC(2026, 11, 15) })
    const card = adapter.normalize({
      id: '  padded-id  ',
      name: '  Padded Brewing  ',
      address_1: ' 4 River Road ',
      city: 'Austin',
      state_province: 'Texas',
      postal_code: '73301',
      country: 'United States',
      website_url: 'http://padded.example/taproom',
    })
    expect(card?.id).toBe('openbrewerydb:padded-id')
    expect(card?.title).toBe('Padded Brewing')
    expect(card?.body).toBe('4 River Road, Austin, Texas, 73301')
    expect(card?.url).toBe('http://padded.example/taproom')
    expect(card?.fetchedAt).toBe('2026-12-15T00:00:00.000Z')
    expect(card?.tags).toEqual(['united states', 'austin'])
    expect(card?.facts).toEqual([{ label: 'Location', value: 'Austin, Texas, United States' }])

    expect(adapter.normalize({ id: 'blank-name', name: '   ' })).toBeNull()
  })
})
