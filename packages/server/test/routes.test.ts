import {
  type Card,
  createUlid,
  type FetchContext,
  type ItemStore,
  MemoryEventStore,
  type SourceAdapter,
  type SwipeEvent,
} from '@swipeline/core'
import type { RankStage } from '@swipeline/rank'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type RunningServer, type ServerOptions } from '../src/index.js'

let running: RunningServer | undefined

const ISO = new Date(Date.UTC(2026, 10, 24)).toISOString()

function card(id: string, title: string, tags: string[] = ['fiction']): Card {
  return { schemaVersion: 1, id, sourceId: 'books', title, tags, fetchedAt: ISO }
}

function items(cards: readonly Card[]): ItemStore {
  const map = new Map(cards.map((entry) => [entry.id, entry]))
  return {
    get: async (id) => map.get(id),
    put: async (batch) => {
      for (const entry of batch) map.set(entry.id, entry)
    },
    list: async () => [...map.values()],
    delete: async (ids) => {
      for (const id of ids) map.delete(id)
    },
    clear: async () => map.clear(),
  }
}

function event(overrides: Partial<SwipeEvent> = {}): SwipeEvent {
  return {
    schemaVersion: 1,
    id: createUlid(),
    deckId: 'books',
    cardId: 'books:1',
    actor: 'reader',
    action: 'like',
    position: 0,
    ts: new Date(Date.UTC(2026, 10, 24, 12, 0, 0)).toISOString(),
    ...overrides,
  }
}

/** A source that pages once, drops one unmappable record, and can be told to fail. */
function testAdapter(overrides: Partial<SourceAdapter<string>> = {}): SourceAdapter<string> {
  return {
    id: 'test',
    capabilities: { pagination: 'offset', search: true },
    async fetch(ctx) {
      if (ctx.query === 'boom') throw new Error('source is down')
      return {
        items: ['one', ''],
        ...(ctx.cursor === undefined ? { nextCursor: 'page-2' } : {}),
      }
    },
    normalize(raw) {
      return raw === '' ? null : card(`test:${raw}`, `Card ${raw}`)
    },
    ...overrides,
  }
}

/** Sorts by title so the route tests do not depend on the ranker's randomness. */
const byTitle: RankStage = {
  name: 'by-title',
  run: (ctx) => ({
    ...ctx,
    candidates: [...ctx.candidates].sort((a, b) => a.card.title.localeCompare(b.card.title)),
  }),
}

async function start(overrides: Partial<ServerOptions> = {}): Promise<string> {
  const server = createServer({ events: new MemoryEventStore(), ...overrides })
  running = await server.listen(0, '127.0.0.1')
  return running.url
}

afterEach(async () => {
  await running?.close()
  running = undefined
})

describe('GET /deck/:id/next', () => {
  it('ranks the item store and skips cards the actor already saw', async () => {
    const base = await start({
      items: items([card('books:1', 'Beta'), card('books:2', 'Alpha'), card('books:3', 'Gamma')]),
      rank: byTitle,
      rng: () => 0.5,
    })
    await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events: [event()] }),
    })

    const response = await fetch(`${base}/deck/books/next?actor=reader`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { deckId: string; cards: Card[] }
    expect(body.deckId).toBe('books')
    // books:1 was swiped, so it is not offered again.
    expect(body.cards.map((entry) => entry.id)).toEqual(['books:2', 'books:3'])
  })

  it('honours limit and reports reasons when a stage adds them', async () => {
    const explain: RankStage = {
      name: 'explain',
      run: (ctx) => ({
        ...ctx,
        candidates: ctx.candidates.map((candidate) => ({
          ...candidate,
          reasons: ['test reason'],
        })),
      }),
    }
    const base = await start({
      items: items([card('books:1', 'One'), card('books:2', 'Two')]),
      rank: explain,
    })

    const response = await fetch(`${base}/deck/books/next?actor=reader&limit=1`)
    const body = (await response.json()) as {
      cards: Card[]
      reasons: { cardId: string; reasons: string[] }[]
    }
    expect(body.cards).toHaveLength(1)
    expect(body.reasons[0]).toEqual({ cardId: body.cards[0]?.id, reasons: ['test reason'] })
  })

  it('needs an item store', async () => {
    const base = await start()
    const response = await fetch(`${base}/deck/books/next?actor=reader`)
    expect(response.status).toBe(501)
  })

  it('ranks a deck straight from a cards adapter with the deck id', async () => {
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          fetch: async () => ({ items: ['one', 'two'] }),
        }),
        cache: { ttlSeconds: 60 },
      },
      rank: byTitle,
      rng: () => 0.5,
    })
    await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events: [event({ deckId: 'shelf', cardId: 'test:one' })] }),
    })

    const response = await fetch(`${base}/deck/shelf/next?actor=reader`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { deckId: string; cards: Card[] }
    expect(body.deckId).toBe('shelf')
    // test:one was swiped, so the adapter page is filtered before ranking.
    expect(body.cards.map((entry) => entry.id)).toEqual(['test:two'])
  })

  it('passes the deck query to the adapter', async () => {
    const seen: FetchContext[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          async fetch(ctx) {
            seen.push(ctx)
            return { items: ['one'] }
          },
        }),
      },
      rank: byTitle,
      rng: () => 0.5,
    })

    const response = await fetch(`${base}/deck/shelf/next?actor=reader&query=privacy`)
    expect(response.status).toBe(200)
    expect(seen).toEqual([{ query: 'privacy' }])
  })

  it('refuses a filter value the adapter does not publish, without fetching', async () => {
    const seen: FetchContext[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          capabilities: {
            pagination: 'offset',
            search: true,
            filters: ['genre'],
            filterValues: { genre: ['drama', 'comedy'] },
          },
          async fetch(ctx) {
            seen.push(ctx)
            return { items: ['one'] }
          },
        }),
      },
      rank: byTitle,
      rng: () => 0.5,
    })

    const refused = await fetch(
      `${base}/deck/shelf/next?actor=reader&filters=${encodeURIComponent('{"genre":"western"}')}`,
    )
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { error: string }).error).toContain('drama, comedy')
    // The deck route validates where the cards route does, so a source is never
    // called for a value that cannot match.
    expect(seen).toEqual([])

    const accepted = await fetch(
      `${base}/deck/shelf/next?actor=reader&filters=${encodeURIComponent('{"genre":"Drama"}')}`,
    )
    expect(accepted.status).toBe(200)
  })

  it('follows nextCursor until there are enough cards the actor has not seen', async () => {
    const cursors: (string | undefined)[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          async fetch(ctx) {
            cursors.push(ctx.cursor)
            const page = ctx.cursor === undefined ? 1 : Number(ctx.cursor)
            return {
              items: [`p${page}a`, `p${page}b`],
              ...(page < 4 ? { nextCursor: String(page + 1) } : {}),
            }
          },
        }),
      },
      rank: byTitle,
      rng: () => 0.5,
    })

    const response = await fetch(`${base}/deck/shelf/next?actor=reader&limit=5`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { cards: Card[] }
    // Three pages of two: the third is read only because the first two fall short.
    expect(cursors).toEqual([undefined, '2', '3'])
    expect(body.cards).toHaveLength(5)
  })

  it('stops after five pages when the source always offers another', async () => {
    let calls = 0
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          async fetch() {
            calls += 1
            return { items: [`card-${calls}`], nextCursor: String(calls + 1) }
          },
        }),
      },
      rank: byTitle,
      rng: () => 0.5,
    })

    const response = await fetch(`${base}/deck/shelf/next?actor=reader&limit=20`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { cards: Card[] }
    expect(calls).toBe(5)
    expect(body.cards).toHaveLength(5)
  })

  it('answers with a nextCursor and resumes an adapter-backed deck from it', async () => {
    const cursors: (string | undefined)[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          async fetch(ctx) {
            cursors.push(ctx.cursor)
            const page = ctx.cursor === undefined ? 1 : Number(ctx.cursor)
            return { items: [`p${page}`], ...(page < 3 ? { nextCursor: String(page + 1) } : {}) }
          },
        }),
      },
      rank: byTitle,
      rng: () => 0.5,
    })

    const first = await fetch(`${base}/deck/shelf/next?actor=reader&limit=1`)
    const firstBody = (await first.json()) as { cards: Card[]; nextCursor?: string }
    expect(firstBody.cards.map((entry) => entry.id)).toEqual(['test:p1'])
    expect(firstBody.nextCursor).toBe('2')

    const second = await fetch(
      `${base}/deck/shelf/next?actor=reader&limit=1&cursor=${firstBody.nextCursor}`,
    )
    const secondBody = (await second.json()) as { cards: Card[]; nextCursor?: string }
    expect(secondBody.cards.map((entry) => entry.id)).toEqual(['test:p2'])
    expect(secondBody.nextCursor).toBe('3')
    expect(cursors).toEqual([undefined, '2'])
  })

  it('forwards declared filters and refuses one the adapter does not declare', async () => {
    const seen: FetchContext[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          capabilities: { pagination: 'offset', search: true, filters: ['genre'] },
          async fetch(ctx) {
            seen.push(ctx)
            return { items: ['one'] }
          },
        }),
      },
      rank: byTitle,
      rng: () => 0.5,
    })

    const response = await fetch(
      `${base}/deck/shelf/next?actor=reader&filters=${encodeURIComponent('{"genre":"drama"}')}`,
    )
    expect(response.status).toBe(200)
    expect(seen).toEqual([{ filters: { genre: 'drama' } }])

    const unknown = await fetch(
      `${base}/deck/shelf/next?actor=reader&filters=${encodeURIComponent('{"year":2020}')}`,
    )
    expect(unknown.status).toBe(400)
    expect(((await unknown.json()) as { error: string }).error).toContain('genre')

    const broken = await fetch(`${base}/deck/shelf/next?actor=reader&filters=nope`)
    expect(broken.status).toBe(400)
    expect(((await broken.json()) as { error: string }).error).toBe('filters must be a JSON object')
  })

  it('still needs a source for a deck no adapter answers for', async () => {
    const base = await start({ cards: { adapter: testAdapter({ id: 'shelf' }) } })
    const response = await fetch(`${base}/deck/books/next?actor=reader`)
    expect(response.status).toBe(501)
  })

  it('answers 502 when the deck’s cards adapter fails', async () => {
    const base = await start({
      cards: {
        adapter: testAdapter({
          id: 'shelf',
          async fetch() {
            throw new Error('source is down')
          },
        }),
      },
    })
    const response = await fetch(`${base}/deck/shelf/next?actor=reader`)
    expect(response.status).toBe(502)
    expect(((await response.json()) as { error: string }).error).toContain('down')
  })

  it('needs an actor and refuses another one', async () => {
    const base = await start({ items: items([]) })
    expect((await fetch(`${base}/deck/books/next`)).status).toBe(400)

    const authed = await start({
      items: items([]),
      authenticate: () => ({ actor: 'reader' }),
    })
    expect((await fetch(`${authed}/deck/books/next?actor=someone-else`)).status).toBe(403)
  })

  it('rejects a bad limit and a non-GET method', async () => {
    const base = await start({ items: items([]) })
    expect((await fetch(`${base}/deck/books/next?actor=reader&limit=0`)).status).toBe(400)
    expect((await fetch(`${base}/deck/books/next?actor=reader&limit=500`)).status).toBe(400)
    const wrongMethod = await fetch(`${base}/deck/books/next`, { method: 'POST' })
    expect(wrongMethod.status).toBe(405)
  })
})

describe('GET /collections/:id', () => {
  it('returns the cards the actor saved for later', async () => {
    const base = await start({
      items: items([card('books:1', 'One'), card('books:2', 'Two')]),
    })
    await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        events: [event({ cardId: 'books:1', action: 'later' }), event({ cardId: 'books:2' })],
      }),
    })

    const response = await fetch(`${base}/collections/later?actor=reader`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { cards: Card[] }
    expect(body.cards.map((entry) => entry.id)).toEqual(['books:1'])
  })

  it('drops a card whose later action was undone', async () => {
    const base = await start({ items: items([card('books:1', 'One')]) })
    await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        // Order comes from the ULID, not `ts`, so the ids are ascending here.
        events: [
          event({
            id: '01JC0B5V6Q9F3ZK2M4N7P8RAAAA',
            cardId: 'books:1',
            action: 'later',
            ts: '2026-11-24T12:00:00.000Z',
          }),
          event({
            id: '01JC0B5V6Q9F3ZK2M4N7P8RAAAB',
            cardId: 'books:1',
            action: 'undo',
            ts: '2026-11-24T12:00:01.000Z',
          }),
        ],
      }),
    })

    const response = await fetch(`${base}/collections/later?actor=reader`)
    expect(((await response.json()) as { cards: Card[] }).cards).toEqual([])
  })

  it('404s an unknown collection', async () => {
    const base = await start({ items: items([]) })
    expect((await fetch(`${base}/collections/starred?actor=reader`)).status).toBe(404)
  })
})

describe('GET /cards', () => {
  it('serves normalized cards and passes the query and cursor through', async () => {
    const seen: FetchContext[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          fetch: async (ctx) => {
            seen.push(ctx)
            return { items: ['one'] }
          },
        }),
      },
    })

    const response = await fetch(`${base}/cards?query=la&cursor=second`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { cards: Card[] }
    expect(body.cards.map((entry) => entry.id)).toEqual(['test:one'])
    expect(seen).toEqual([{ query: 'la', cursor: 'second' }])
  })

  it('reports the next cursor and drops records normalize rejects', async () => {
    const base = await start({ cards: { adapter: testAdapter() } })
    const body = (await (await fetch(`${base}/cards`)).json()) as {
      cards: Card[]
      nextCursor?: string
    }
    expect(body.cards.map((entry) => entry.id)).toEqual(['test:one'])
    expect(body.nextCursor).toBe('page-2')
  })

  it('serves a custom path, and only that path and method', async () => {
    const base = await start({ cards: { adapter: testAdapter(), path: '/api/cards/' } })
    expect((await fetch(`${base}/api/cards`)).status).toBe(200)
    expect((await fetch(`${base}/cards`)).status).toBe(404)
    expect((await fetch(`${base}/api/cards`, { method: 'POST' })).status).toBe(405)
  })

  it('answers 502 rather than an empty page when the source fails', async () => {
    const base = await start({ cards: { adapter: testAdapter() } })
    const response = await fetch(`${base}/cards?query=boom`)
    expect(response.status).toBe(502)
    expect(((await response.json()) as { error: string }).error).toContain('down')
  })

  it('is absent without a cards option', async () => {
    const base = await start()
    expect((await fetch(`${base}/cards`)).status).toBe(404)
  })

  it('serves several adapters on their own paths', async () => {
    const base = await start({
      cards: [
        { adapter: testAdapter({ id: 'alpha' }) },
        { adapter: testAdapter({ id: 'beta', fetch: async () => ({ items: ['two'] }) }) },
      ],
    })

    const alpha = (await (await fetch(`${base}/cards/alpha`)).json()) as { cards: Card[] }
    expect(alpha.cards.map((entry) => entry.id)).toEqual(['test:one'])
    const beta = (await (await fetch(`${base}/cards/beta`)).json()) as { cards: Card[] }
    expect(beta.cards.map((entry) => entry.id)).toEqual(['test:two'])
    // The bare path belongs to the single-route case only.
    expect((await fetch(`${base}/cards`)).status).toBe(404)

    const document = (await (await fetch(`${base}/openapi.json`)).json()) as {
      paths: Record<string, unknown>
    }
    expect(Object.keys(document.paths).sort()).toContain('/cards/beta')
    expect(Object.keys(document.paths)).toContain('/cards/alpha')
  })

  it('lets a route name its own path beside another', async () => {
    const base = await start({
      cards: [
        { adapter: testAdapter({ id: 'alpha' }), path: '/api/alpha' },
        { adapter: testAdapter({ id: 'beta' }) },
      ],
    })
    expect((await fetch(`${base}/api/alpha`)).status).toBe(200)
    expect((await fetch(`${base}/cards/beta`)).status).toBe(200)
    expect((await fetch(`${base}/cards/alpha`)).status).toBe(404)
  })

  it('refuses two routes that would answer the same path', () => {
    expect(() =>
      createServer({
        events: new MemoryEventStore(),
        cards: [{ adapter: testAdapter() }, { adapter: testAdapter() }],
      }),
    ).toThrow('two cards routes would answer /cards/test; give one of them its own path')
  })

  it('reuses a cached page until it expires, and never caches a failure', async () => {
    let calls = 0
    let failures = 0
    const base = await start({
      cards: {
        adapter: testAdapter({
          async fetch(ctx) {
            calls += 1
            if (ctx.query === 'boom') {
              failures += 1
              throw new Error('source is down')
            }
            return { items: ['one'] }
          },
        }),
        cache: { ttlSeconds: 60 },
      },
    })

    const first = await fetch(`${base}/cards`)
    expect(first.headers.get('cache-control')).toBe('public, max-age=60')
    await first.json()
    await (await fetch(`${base}/cards`)).json()
    expect(calls).toBe(1)

    // A different query is a different page.
    await (await fetch(`${base}/cards?query=la`)).json()
    expect(calls).toBe(2)

    expect((await fetch(`${base}/cards?query=boom`)).status).toBe(502)
    expect((await fetch(`${base}/cards?query=boom`)).status).toBe(502)
    expect(failures).toBe(2)
  })

  it('makes one source call for a burst of first loads', async () => {
    let calls = 0
    const base = await start({
      cards: {
        adapter: testAdapter({
          async fetch() {
            calls += 1
            await new Promise((resolve) => setTimeout(resolve, 20))
            return { items: ['one'] }
          },
        }),
        cache: { ttlSeconds: 60 },
      },
    })

    await Promise.all([1, 2, 3].map(() => fetch(`${base}/cards?query=burst`)))
    expect(calls).toBe(1)
  })

  it('asks the source again once the cached page expires', async () => {
    let calls = 0
    const base = await start({
      cards: {
        adapter: testAdapter({
          async fetch() {
            calls += 1
            return { items: ['one'] }
          },
        }),
        // Wide enough that the two calls below stay inside the window on a
        // loaded machine: with 50 ms the suite flaked under parallel load.
        cache: { ttlSeconds: 0.3 },
      },
    })

    await (await fetch(`${base}/cards`)).json()
    await (await fetch(`${base}/cards`)).json()
    expect(calls).toBe(1)

    await new Promise((resolve) => setTimeout(resolve, 400))
    await (await fetch(`${base}/cards`)).json()
    expect(calls).toBe(2)
  })

  it('forwards declared filters, refuses an undeclared one, and caches per filter set', async () => {
    let calls = 0
    const seen: FetchContext[] = []
    const base = await start({
      cards: {
        adapter: testAdapter({
          capabilities: { pagination: 'offset', search: true, filters: ['genre'] },
          async fetch(ctx) {
            calls += 1
            seen.push(ctx)
            return { items: ['one'] }
          },
        }),
        cache: { ttlSeconds: 60 },
      },
    })

    const filtered = await fetch(`${base}/cards?filters=${encodeURIComponent('{"genre":"drama"}')}`)
    expect(filtered.status).toBe(200)
    await filtered.json()
    expect(seen).toEqual([{ filters: { genre: 'drama' } }])

    await (await fetch(`${base}/cards?filters=${encodeURIComponent('{"genre":"drama"}')}`)).json()
    expect(calls).toBe(1)

    await (await fetch(`${base}/cards?filters=${encodeURIComponent('{"genre":"comedy"}')}`)).json()
    expect(calls).toBe(2)

    const unknown = await fetch(`${base}/cards?filters=${encodeURIComponent('{"year":2020}')}`)
    expect(unknown.status).toBe(400)
    expect(((await unknown.json()) as { error: string }).error).toContain('genre')

    const notAnObject = await fetch(`${base}/cards?filters=%5B%5D`)
    expect(notAnObject.status).toBe(400)
  })

  it('refuses a value outside the set the adapter publishes', async () => {
    const base = await start({
      cards: {
        adapter: testAdapter({
          capabilities: {
            pagination: 'offset',
            search: true,
            filters: ['genre'],
            filterValues: { genre: ['drama', 'comedy'] },
          },
          async fetch() {
            return { items: ['one'] }
          },
        }),
      },
    })

    const refused = await fetch(
      `${base}/cards?filters=${encodeURIComponent('{"genre":"western"}')}`,
    )
    expect(refused.status).toBe(400)
    const error = ((await refused.json()) as { error: string }).error
    expect(error).toContain('drama, comedy')
    expect(error).toContain('got western')

    // The comparison is case-insensitive, so a value the adapter accepts is not
    // rejected for its spelling.
    const accepted = await fetch(`${base}/cards?filters=${encodeURIComponent('{"genre":"Drama"}')}`)
    expect(accepted.status).toBe(200)
  })
})

describe('GET /openapi.json', () => {
  it('describes the routes the server implements', async () => {
    const base = await start({ version: '9.9.9' })
    const response = await fetch(`${base}/openapi.json`)
    expect(response.status).toBe(200)
    const document = (await response.json()) as {
      openapi: string
      info: { version: string; license: { identifier: string } }
      paths: Record<string, unknown>
    }
    expect(document.openapi).toBe('3.1.0')
    expect(document.info.version).toBe('9.9.9')
    expect(document.info.license.identifier).toBe('Apache-2.0')
    expect(Object.keys(document.paths).sort()).toEqual([
      '/actors/{actor}',
      '/collections/{id}',
      '/deck/{id}/next',
      '/events',
      '/export/{actor}',
      '/health',
    ])
  })

  it('documents /cards only when a cards option is set', async () => {
    const base = await start({ cards: { adapter: testAdapter() } })
    const document = (await (await fetch(`${base}/openapi.json`)).json()) as {
      paths: Record<string, unknown>
    }
    expect(Object.keys(document.paths)).toContain('/cards')
  })
})
