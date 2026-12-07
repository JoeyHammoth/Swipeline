/**
 * The page cache behind `GET /cards`: short-lived, bounded, and shared by
 * concurrent callers so a burst of first loads makes one source call.
 *
 * Internal: `cards.cache` is the published surface, not this class.
 */
export interface CardsCacheOptions {
  /** Seconds a page stays usable. Defaults to 30. */
  ttlSeconds?: number
  /** Pages kept at once; the least recently used goes first. Defaults to 64. */
  maxEntries?: number
}

const DEFAULT_TTL_SECONDS = 30
const DEFAULT_MAX_ENTRIES = 64

export class CardsPageCache<T> {
  /** How long a stored page stays usable, in seconds. */
  readonly ttlSeconds: number
  private readonly maxEntries: number
  private readonly entries = new Map<string, { expiresAt: number; value: T }>()
  private readonly pending = new Map<string, Promise<T>>()

  constructor(options: CardsCacheOptions = {}) {
    const ttl = Number.isFinite(options.ttlSeconds) ? (options.ttlSeconds as number) : NaN
    this.ttlSeconds = Number.isNaN(ttl) ? DEFAULT_TTL_SECONDS : Math.max(0, ttl)
    const max = Number.isFinite(options.maxEntries) ? (options.maxEntries as number) : NaN
    this.maxEntries = Number.isNaN(max) ? DEFAULT_MAX_ENTRIES : Math.max(1, Math.floor(max))
  }

  /**
   * The page for `key`, loading it once. A failure is never stored, so a source
   * that was down is asked again on the next request rather than answering 502
   * from the cache for the rest of the window.
   */
  async get(key: string, load: () => Promise<T>): Promise<T> {
    const stored = this.entries.get(key)
    if (stored) {
      if (stored.expiresAt > Date.now()) {
        // Re-insert so the least recently used page is the one evicted.
        this.entries.delete(key)
        this.entries.set(key, stored)
        return stored.value
      }
      this.entries.delete(key)
    }

    const pending = this.pending.get(key)
    if (pending) return pending

    const promise = Promise.resolve()
      .then(load)
      .then((value) => {
        this.store(key, value)
        return value
      })
    this.pending.set(key, promise)
    try {
      return await promise
    } finally {
      this.pending.delete(key)
    }
  }

  private store(key: string, value: T): void {
    this.entries.set(key, { expiresAt: Date.now() + this.ttlSeconds * 1000, value })
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
  }
}
