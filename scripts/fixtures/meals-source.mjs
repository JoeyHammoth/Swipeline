/**
 * A second source with no network, used beside `cards-source.mjs` to prove that
 * `swipeline serve` mounts several adapters on their own paths in one process.
 */

const cards = [
  {
    schemaVersion: 1,
    id: 'meals:one',
    sourceId: 'meals',
    title: 'First fixture meal',
    tags: ['fixture'],
    fetchedAt: '2026-01-01T00:00:00.000Z',
  },
]

export const source = {
  id: 'meals',
  capabilities: { pagination: 'none' },
  async fetch() {
    return { items: cards }
  },
  normalize(item) {
    return item
  },
}
