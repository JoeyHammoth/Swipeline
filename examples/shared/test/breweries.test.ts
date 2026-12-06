import { describe, expect, it, vi } from 'vitest'
import { createBreweriesSource, openBreweryDbSource } from '../breweries'
import page from './fixtures/brewery-page.json' with { type: 'json' }

type Brewery = Record<string, unknown>

const rows = page as Brewery[]

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 })
}

describe('Open Brewery DB as a declarative source', () => {
  it('maps a recorded page into cards without an adapter package', () => {
    const source = createBreweriesSource()
    const card = source.normalize(rows[0])

    expect(card?.id).toBe('openbrewerydb:b54f7a4c-1a1e-4c3b-9d5f-0d8a2f1e6c11')
    expect(card?.sourceId).toBe('openbrewerydb')
    expect(card?.title).toBe('Sunrise Brewing')
    expect(card?.subtitle).toBe('micro')
    expect(card?.body).toBe('12 Mill Lane')
    expect(card?.tags).toEqual(['micro'])
    expect(card?.url).toBe('https://sunrise.example')
    expect(card?.attribution).toEqual(openBreweryDbSource.attribution)
  })

  it('keeps a brewery with no website and drops only unusable rows', () => {
    const source = createBreweriesSource()

    const noSite = source.normalize(rows[1])
    expect(noSite?.title).toBe('Harbour Cider House')
    expect(noSite?.url).toBeUndefined()

    expect(source.normalize({})).toBeNull()
    expect(source.normalize({ id: 'no-name' })).toBeNull()
    expect(source.normalize({ name: 'no-id' })).toBeNull()
  })

  it('asks for a page and a page size instead of offset and limit', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse([]))
    const source = createBreweriesSource({ fetch: fetch as unknown as typeof globalThis.fetch })

    await source.fetch({})

    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.searchParams.get('page')).toBe('1')
    expect(url.searchParams.get('per_page')).toBe('20')
    expect(url.searchParams.get('limit')).toBeNull()
    expect(url.searchParams.get('offset')).toBeNull()
  })

  it('continues while a page comes back full and stops on the short one', async () => {
    const full = Array.from({ length: 20 }, (_, index) => ({
      id: `brewery-${index}`,
      name: `Brewery ${index}`,
    }))
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(full))
      .mockResolvedValueOnce(jsonResponse(full.slice(0, 3)))
    const source = createBreweriesSource({ fetch: fetch as unknown as typeof globalThis.fetch })

    const first = await source.fetch({})
    expect(first.nextCursor).toBe('2')

    const second = await source.fetch({ cursor: '2' })
    expect(new URL(String(fetch.mock.calls[1]?.[0])).searchParams.get('page')).toBe('2')
    expect(second.nextCursor).toBeUndefined()
  })

  it('passes the declared filters and leaves search off', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse([]))
    const source = createBreweriesSource({ fetch: fetch as unknown as typeof globalThis.fetch })

    await source.fetch({ filters: { by_type: 'micro', by_state: 'Maine' }, query: 'ignored' })

    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.searchParams.get('by_type')).toBe('micro')
    expect(url.searchParams.get('by_state')).toBe('Maine')
    expect(url.searchParams.get('q')).toBeNull()
    expect(source.capabilities.search).toBeUndefined()
  })
})
