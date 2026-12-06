import { describe, expect, it } from 'vitest'
import {
  createRequestBudget,
  DEFAULT_BUDGET_CAPACITY,
  DEFAULT_BUDGET_REFILL_PER_SECOND,
} from '../src/budget.js'

describe('request budget', () => {
  it('spends the capacity and then refuses with a retry hint', () => {
    const budget = createRequestBudget({ capacity: 3, refillPerSecond: 1 })
    const now = Date.UTC(2026, 11, 6)

    expect(budget.take('a', now)).toEqual({ allowed: true, retryAfterSeconds: 0 })
    expect(budget.take('a', now)).toEqual({ allowed: true, retryAfterSeconds: 0 })
    expect(budget.take('a', now)).toEqual({ allowed: true, retryAfterSeconds: 0 })

    const refused = budget.take('a', now)
    expect(refused.allowed).toBe(false)
    expect(refused.retryAfterSeconds).toBe(1)
  })

  it('refills with time and never above the capacity', () => {
    const budget = createRequestBudget({ capacity: 2, refillPerSecond: 2 })
    const start = 1_000

    budget.take('a', start)
    budget.take('a', start)
    expect(budget.take('a', start).allowed).toBe(false)

    // Half a second restores one token, not two.
    expect(budget.take('a', start + 500).allowed).toBe(true)
    expect(budget.take('a', start + 500).allowed).toBe(false)

    // A long idle period does not let a burst exceed the capacity.
    expect(budget.take('a', start + 60_000).allowed).toBe(true)
    expect(budget.take('a', start + 60_000).allowed).toBe(true)
    expect(budget.take('a', start + 60_000).allowed).toBe(false)
  })

  it('keys each caller separately', () => {
    const budget = createRequestBudget({ capacity: 1, refillPerSecond: 1 })
    const now = 5_000
    expect(budget.take('a', now).allowed).toBe(true)
    expect(budget.take('a', now).allowed).toBe(false)
    expect(budget.take('b', now).allowed).toBe(true)
  })

  it('reports the seconds needed for a fractional token', () => {
    const budget = createRequestBudget({ capacity: 1, refillPerSecond: 0.25 })
    const start = 10_000
    budget.take('a', start)
    // A whole token missing at a quarter token a second: four seconds.
    expect(budget.take('a', start).retryAfterSeconds).toBe(4)
  })

  it('falls back to the documented defaults for unusable options', () => {
    const budget = createRequestBudget({
      capacity: Number.NaN,
      refillPerSecond: 0,
      maxKeys: -1,
    })
    expect(budget.capacity).toBe(DEFAULT_BUDGET_CAPACITY)
    expect(budget.refillPerSecond).toBe(DEFAULT_BUDGET_REFILL_PER_SECOND)
  })

  it('drops full buckets instead of growing without bound', () => {
    const budget = createRequestBudget({ capacity: 1, refillPerSecond: 0.001, maxKeys: 2 })
    const now = 20_000
    budget.take('a', now)
    budget.take('b', now)
    budget.take('c', now)
    expect(budget.size).toBeLessThanOrEqual(2)
    // An evicted key starts fresh rather than being refused forever.
    expect(budget.take('a', now).allowed).toBe(true)
  })
})
