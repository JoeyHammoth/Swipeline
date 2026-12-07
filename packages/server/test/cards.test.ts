import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createArxivAdapter } from '@swipeline/adapter-arxiv'
import { type Card, MemoryEventStore } from '@swipeline/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type RunningServer } from '../src/index.js'

/**
 * A recorded arXiv Atom page, replayed through the real adapter. The route's unit
 * tests use a fake source; this one checks that a first-party adapter and the
 * server agree on what a page is, without the network.
 */
const FEED = readFileSync(
  fileURLToPath(new URL('./fixtures/arxiv-feed.xml', import.meta.url)),
  'utf8',
)

let running: RunningServer | undefined

afterEach(async () => {
  await running?.close()
  running = undefined
})

/** Starts the server with the arXiv adapter answering from the fixture. */
async function start(): Promise<{ url: string; requested: string[] }> {
  const requested: string[] = []
  const fetchImpl = async (input: string | URL | Request): Promise<Response> => {
    requested.push(input instanceof Request ? input.url : String(input))
    return new Response(FEED, {
      status: 200,
      headers: { 'content-type': 'application/atom+xml' },
    })
  }
  const server = createServer({
    events: new MemoryEventStore(),
    cards: { adapter: createArxivAdapter({ fetch: fetchImpl as typeof globalThis.fetch }) },
  })
  running = await server.listen(0, '127.0.0.1')
  return { url: running.url, requested }
}

describe('GET /cards over a recorded source', () => {
  it('serves the fixture as cards, at the path the app fetches', async () => {
    const { url } = await start()
    const response = await fetch(`${url}/cards`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')

    const body = (await response.json()) as { cards: Card[]; nextCursor?: string }
    expect(body.cards.map((card) => card.title)).toEqual([
      'Retrieval Augmented Deck Ranking',
      'Local-First Recommendation & Privacy',
    ])
    expect(body.cards[0]?.id).toBe('arxiv:2401.00001')
    expect(body.cards[0]?.attribution).toEqual({
      text: 'Powered by arXiv',
      url: 'https://arxiv.org',
      required: true,
    })
    // Two entries with the default limit of 30: the source has no next page.
    expect(body.nextCursor).toBeUndefined()
  })

  it('passes the query to the source', async () => {
    const { url, requested } = await start()
    await fetch(`${url}/cards?query=privacy`)

    expect(requested).toHaveLength(1)
    expect(decodeURIComponent(requested[0] ?? '')).toContain('privacy')
  })
})
