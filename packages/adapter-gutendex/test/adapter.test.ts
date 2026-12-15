import { assertAdapterConformance } from '@swipeline/adapter-testkit'
import { describe, expect, it, vi } from 'vitest'
import { createGutendexAdapter, type GutendexBook } from '../src/index.js'
import fixture from './fixtures/books.json' with { type: 'json' }

const books = fixture.results as GutendexBook[]

function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('gutendex adapter', () => {
  it('passes adapter conformance', () => {
    const report = assertAdapterConformance(createGutendexAdapter(), {
      validRaw: books,
      invalidRaw: [{ title: 'No id' }, { id: 12 }] as GutendexBook[],
    })
    expect(report.checked).toBe(2)
    expect(report.dropped).toBe(2)
  })

  it('maps authors, subjects, the cover and the Gutenberg link', () => {
    const card = createGutendexAdapter().normalize(books[0] as GutendexBook)
    expect(card?.id).toBe('gutenberg:1342')
    expect(card?.subtitle).toBe('Austen, Jane')
    expect(card?.body).toBe('A novel of manners and marriage among the English gentry.')
    expect(card?.url).toBe('https://www.gutenberg.org/ebooks/1342.html.images')
    expect(card?.media).toEqual([
      {
        kind: 'image',
        url: 'https://www.gutenberg.org/cache/epub/1342/pg1342.cover.medium.jpg',
        alt: 'Cover of Pride and Prejudice',
      },
    ])
    expect(card?.tags).toEqual([
      'courtship -- fiction',
      'england -- fiction',
      'best books ever listings',
    ])
    expect(card?.facts).toEqual([
      { label: 'Downloads', value: 42100 },
      { label: 'Languages', value: 'en' },
      { label: 'Copyright', value: 'No' },
    ])
  })

  it('joins authors and falls back to the work page with no html format', () => {
    const card = createGutendexAdapter().normalize({
      id: 99,
      title: 'Anonymous Work',
      authors: [{ name: 'Ada Lovelace' }, { name: 'Alan Turing' }],
      subjects: ['Science Fiction', 'science fiction'],
      formats: {},
    })
    expect(card?.id).toBe('gutenberg:99')
    expect(card?.subtitle).toBe('Ada Lovelace and Alan Turing')
    expect(card?.url).toBe('https://www.gutenberg.org/ebooks/99')
    expect(card?.media).toBeUndefined()
    expect(card?.tags).toEqual(['science fiction'])
  })

  it('omits the subtitle when no author is present', () => {
    const card = createGutendexAdapter().normalize({ id: 100, title: 'Beowulf' })
    expect(card?.subtitle).toBeUndefined()
    expect(card?.facts).toBeUndefined()
  })

  it('searches the first page and follows the next link until it is null', async () => {
    const fetch = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input))
      return url.searchParams.get('page') === '2'
        ? response({ count: 2, next: null, results: [] })
        : response(fixture)
    })
    const adapter = createGutendexAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })

    const first = await adapter.fetch({ query: 'pride and prejudice' })
    const firstUrl = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(firstUrl.searchParams.get('search')).toBe('pride and prejudice')
    const cursor = first.nextCursor
    expect(cursor).toBe('https://gutendex.com/books/?page=2')
    expect(first.items).toHaveLength(2)
    if (cursor === undefined) throw new Error('expected a next cursor')

    const last = await adapter.fetch({ cursor })
    expect(String(fetch.mock.calls[1]?.[0])).toBe('https://gutendex.com/books/?page=2')
    expect(last.nextCursor).toBeUndefined()
  })

  it('retries a rate-limited page with Retry-After', async () => {
    const sleep = vi.fn(async (_ms: number) => {})
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response({}, 429, { 'retry-after': '2' }))
      .mockResolvedValueOnce(response(fixture))
    const adapter = createGutendexAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      retry: { sleep },
    })

    const page = await adapter.fetch({})
    expect(page.items).toHaveLength(2)
    expect(sleep).toHaveBeenCalledWith(2000)
  })
})
