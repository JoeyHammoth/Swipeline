/**
 * A per-key request budget: one token bucket per client, so a caller that
 * retries in a loop cannot spend the server on everybody else's behalf.
 *
 * The bucket is deliberately small and dependency-free. Behind a proxy every
 * request carries the proxy's address, so the key comes from the caller (see
 * `budgetKey` in `ServerOptions`) rather than from a header read here.
 */

/** Requests one key can spend at once. */
export const DEFAULT_BUDGET_CAPACITY = 120
/** Tokens restored per second, so 120 requests a minute sustained. */
export const DEFAULT_BUDGET_REFILL_PER_SECOND = 2
/** Buckets kept before full ones are dropped. */
export const DEFAULT_BUDGET_MAX_KEYS = 10_000

/** Options for the in-process request budget. */
export interface RequestBudgetOptions {
  /** Requests one key can spend at once. Defaults to 120. */
  capacity?: number
  /** Tokens restored per second. Defaults to 2. Non-positive values use the default. */
  refillPerSecond?: number
  /** Buckets to keep before full ones are dropped. Defaults to 10 000. */
  maxKeys?: number
}

/** Whether the request may proceed, and how long to wait when it may not. */
export interface BudgetDecision {
  allowed: boolean
  /** Whole seconds until the key can spend again. `0` when allowed. */
  retryAfterSeconds: number
}

/** A token bucket per key: `take` spends one and reports the wait when empty. */
export interface RequestBudget {
  readonly capacity: number
  readonly refillPerSecond: number
  /** Buckets currently held. Exposed so pruning is observable. */
  readonly size: number
  take(key: string, now?: number): BudgetDecision
}

interface Bucket {
  tokens: number
  updatedAt: number
}

function positive(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback
}

/** Build a budget. `createServer` does this per instance unless `budget: false`. */
export function createRequestBudget(options: RequestBudgetOptions = {}): RequestBudget {
  const capacity = Math.max(1, Math.floor(positive(options.capacity, DEFAULT_BUDGET_CAPACITY)))
  const refillPerSecond = positive(options.refillPerSecond, DEFAULT_BUDGET_REFILL_PER_SECOND)
  const maxKeys = Math.max(1, Math.floor(positive(options.maxKeys, DEFAULT_BUDGET_MAX_KEYS)))
  const buckets = new Map<string, Bucket>()

  /**
   * A full bucket is indistinguishable from a key that has never called, so
   * those go first. If every bucket is partly spent, the least recently seen
   * is dropped: an evicted key simply starts with a full bucket again.
   *
   * Called before a new bucket is inserted, with room made for it, so the
   * caller's own fresh bucket is never the one evicted.
   */
  function prune(limit: number): void {
    if (buckets.size <= limit) return
    for (const [key, bucket] of buckets) {
      if (buckets.size <= limit) return
      if (bucket.tokens >= capacity) buckets.delete(key)
    }
    while (buckets.size > limit) {
      let oldestKey: string | undefined
      let oldest = Number.POSITIVE_INFINITY
      for (const [key, bucket] of buckets) {
        if (bucket.updatedAt < oldest) {
          oldest = bucket.updatedAt
          oldestKey = key
        }
      }
      if (oldestKey === undefined) return
      buckets.delete(oldestKey)
    }
  }

  return {
    capacity,
    refillPerSecond,
    get size() {
      return buckets.size
    },
    take(key, now = Date.now()) {
      let bucket = buckets.get(key)
      if (!bucket) {
        prune(maxKeys - 1)
        bucket = { tokens: capacity, updatedAt: now }
        buckets.set(key, bucket)
      } else {
        const elapsedSeconds = Math.max(0, now - bucket.updatedAt) / 1000
        bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSeconds * refillPerSecond)
        bucket.updatedAt = now
      }

      if (bucket.tokens >= 1) {
        bucket.tokens -= 1
        return { allowed: true, retryAfterSeconds: 0 }
      }
      const missing = 1 - bucket.tokens
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(missing / refillPerSecond)),
      }
    },
  }
}
