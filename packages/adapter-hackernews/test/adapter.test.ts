import { assertAdapterConformance } from '@swipeline/adapter-testkit'
import { describe, expect, it, vi } from 'vitest'
import { createHackerNewsAdapter, type HackerNewsHit } from '../src/index.js'
import fixture from './fixtures/search.json' with { type: 'json' }

const hits = fixture.hits as HackerNewsHit[]

function response(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

describe('hackernews adapter', () => {
  it('passes adapter conformance', () => {
    const report = assertAdapterConformance(createHackerNewsAdapter(), {
      validRaw: hits,
      invalidRaw: [{ title: 'No objectID' }, { objectID: '99' }] as HackerNewsHit[],
    })
    expect(report.checked).toBe(2)
    expect(report.dropped).toBe(2)
  })

  it('maps points, comments and the linked article', () => {
    const card = createHackerNewsAdapter().normalize(hits[0] as HackerNewsHit)
    expect(card?.id).toBe('hackernews:41234567')
    expect(card?.subtitle).toBe('alice')
    expect(card?.url).toBe('https://example.com/show-hn-swipeline')
    expect(card?.facts).toEqual([
      { label: 'Points', value: 128 },
      { label: 'Comments', value: 42 },
    ])
  })

  it('keeps a story with no external link, pointing at its discussion', () => {
    const card = createHackerNewsAdapter().normalize(hits[1] as HackerNewsHit)
    expect(card?.url).toBe('https://news.ycombinator.com/item?id=41234568')
    expect(card?.facts).toEqual([
      { label: 'Points', value: 7 },
      { label: 'Comments', value: 0 },
    ])
  })

  it('pages from zero and stops at the last page', async () => {
    const fetch = vi.fn(async (_input: string | URL, _init?: RequestInit) => response(fixture))
    const adapter = createHackerNewsAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      limit: 2,
      now: () => Date.UTC(2026, 10, 24),
    })

    const first = await adapter.fetch({ query: 'swipeline' })
    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.searchParams.get('query')).toBe('swipeline')
    expect(url.searchParams.get('tags')).toBe('story')
    expect(url.searchParams.get('page')).toBe('0')
    expect(url.searchParams.get('hitsPerPage')).toBe('2')
    expect(first.nextCursor).toBe('1')
    expect(first.items).toHaveLength(2)

    // nbPages is 3, so page 2 is the last: no cursor is offered past it.
    const last = await adapter.fetch({ cursor: '2' })
    expect(new URL(String(fetch.mock.calls[1]?.[0])).searchParams.get('page')).toBe('2')
    expect(last.nextCursor).toBeUndefined()
  })
})
