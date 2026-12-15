import { assertAdapterConformance } from '@swipeline/adapter-testkit'
import { describe, expect, it, vi } from 'vitest'
import { createMusicBrainzAdapter, type MusicBrainzRelease } from '../src/index.js'
import fixture from './fixtures/releases.json' with { type: 'json' }

const releases = fixture.releases as MusicBrainzRelease[]

function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('musicbrainz adapter', () => {
  it('passes adapter conformance', () => {
    const report = assertAdapterConformance(createMusicBrainzAdapter({ minIntervalMs: 0 }), {
      validRaw: releases,
      invalidRaw: [{ title: 'No id' }, { id: 'no-title' }] as MusicBrainzRelease[],
    })
    expect(report.checked).toBe(2)
    expect(report.dropped).toBe(2)
  })

  it('maps artist credits, release facts, tags and the release link', () => {
    const card = createMusicBrainzAdapter({ minIntervalMs: 0 }).normalize(
      releases[0] as MusicBrainzRelease,
    )
    expect(card?.id).toBe('musicbrainz:b3b6f7a2-0c1e-4e4f-9e5a-0f7d2c1a8b11')
    expect(card?.subtitle).toBe('Miles Davis')
    expect(card?.body).toBe('1959 stereo release')
    expect(card?.url).toBe('https://musicbrainz.org/release/b3b6f7a2-0c1e-4e4f-9e5a-0f7d2c1a8b11')
    expect(card?.tags).toEqual(['album', 'us', 'official'])
    expect(card?.facts).toEqual([
      { label: 'Released', value: '1959-08-17' },
      { label: 'Country', value: 'US' },
      { label: 'Tracks', value: 5 },
      { label: 'Status', value: 'Official' },
    ])
  })

  it('joins artist credits with their joinphrase and sums track counts', () => {
    const card = createMusicBrainzAdapter({ minIntervalMs: 0 }).normalize({
      id: 'collab',
      title: 'Collab Single',
      date: '2020',
      country: 'GB',
      status: 'Official',
      'artist-credit': [
        { name: 'Artist A', joinphrase: ' feat. ' },
        { name: 'Artist B', joinphrase: '' },
      ],
      'release-group': { 'primary-type': 'Single', 'secondary-types': ['Live'] },
      media: [{ 'track-count': 2 }, { 'track-count': 3 }],
    })
    expect(card?.subtitle).toBe('Artist A feat. Artist B')
    expect(card?.tags).toEqual(['single', 'live', 'gb', 'official'])
    expect(card?.facts).toEqual([
      { label: 'Released', value: '2020' },
      { label: 'Country', value: 'GB' },
      { label: 'Tracks', value: 5 },
      { label: 'Status', value: 'Official' },
    ])
  })

  it('keeps a minimal record as a card', () => {
    const card = createMusicBrainzAdapter({ minIntervalMs: 0 }).normalize({
      id: 'minimal',
      title: 'Minimal Release',
    })
    expect(card?.subtitle).toBeUndefined()
    expect(card?.facts).toBeUndefined()
    expect(card?.url).toBe('https://musicbrainz.org/release/minimal')
  })

  it('sends a user agent and spaces requests by a second', async () => {
    let time = 0
    const sleep = vi.fn(async (ms: number) => {
      time += ms
    })
    const fetch = vi.fn(async (_input: string | URL, _init?: RequestInit) => response(fixture))
    const adapter = createMusicBrainzAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      now: () => time,
      retry: { sleep },
      userAgent: 'SwipelineTest/1.0 (https://example.test)',
    })

    await adapter.fetch({ query: 'blue' })
    const firstInit = fetch.mock.calls[0]?.[1] as RequestInit | undefined
    expect(new Headers(firstInit?.headers).get('user-agent')).toBe(
      'SwipelineTest/1.0 (https://example.test)',
    )
    expect(sleep).not.toHaveBeenCalled()

    await adapter.fetch({ cursor: '2' })
    expect(sleep).toHaveBeenCalledWith(1000)
  })

  it('pages by offset and stops when offset reaches count', async () => {
    const fetch = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input))
      const offset = Number(url.searchParams.get('offset'))
      return offset === 0
        ? response(fixture)
        : response({ count: 3, offset: 2, limit: 2, releases: [{ id: 'third', title: 'Third' }] })
    })
    const adapter = createMusicBrainzAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      now: () => Date.UTC(2026, 11, 15),
      minIntervalMs: 0,
      limit: 2,
    })

    const first = await adapter.fetch({ query: 'blue' })
    const firstUrl = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(firstUrl.searchParams.get('query')).toBe('blue')
    expect(firstUrl.searchParams.get('fmt')).toBe('json')
    expect(firstUrl.searchParams.get('limit')).toBe('2')
    expect(firstUrl.searchParams.get('offset')).toBe('0')
    expect(first.nextCursor).toBe('2')
    expect(first.items).toHaveLength(2)
    if (first.nextCursor === undefined) throw new Error('expected a next cursor')

    const second = await adapter.fetch({ cursor: first.nextCursor })
    const secondUrl = new URL(String(fetch.mock.calls[1]?.[0]))
    expect(secondUrl.searchParams.get('offset')).toBe('2')
    expect(second.items).toHaveLength(1)
    expect(second.nextCursor).toBeUndefined()
  })

  it('retries a rate-limited response with Retry-After', async () => {
    let time = 0
    const sleep = vi.fn(async (ms: number) => {
      time += ms
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response({}, 503, { 'retry-after': '2' }))
      .mockResolvedValueOnce(response(fixture))
    const adapter = createMusicBrainzAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      now: () => time,
      retry: { sleep },
      minIntervalMs: 1000,
    })

    const page = await adapter.fetch({})
    expect(page.items).toHaveLength(2)
    expect(sleep).toHaveBeenCalledWith(2000)
  })
})
