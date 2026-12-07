/**
 * A source with no network and no dependencies, for the CLI smoke test: it proves
 * `swipeline serve --cards <module>` loads a module in a real process and answers
 * `GET /cards`, without asking CI to reach arXiv.
 */

const cards = [
  {
    schemaVersion: 1,
    id: 'fixture:one',
    sourceId: 'fixture',
    title: 'First fixture card',
    tags: ['fixture'],
    fetchedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    schemaVersion: 1,
    id: 'fixture:two',
    sourceId: 'fixture',
    title: 'Second fixture card',
    tags: ['fixture'],
    fetchedAt: '2026-01-01T00:00:00.000Z',
  },
]

export const source = {
  id: 'fixture',
  capabilities: { pagination: 'none' },
  async fetch() {
    return { items: cards }
  },
  normalize(item) {
    return item
  },
}
