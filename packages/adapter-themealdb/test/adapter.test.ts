import { assertAdapterConformance } from '@swipeline/adapter-testkit'
import { describe, expect, it, vi } from 'vitest'
import { createTheMealDbAdapter, type MealDbRow } from '../src/index.js'
import fixture from './fixtures/search.json' with { type: 'json' }

const meals = fixture.meals as MealDbRow[]

function response(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

describe('themealdb adapter', () => {
  it('passes adapter conformance', () => {
    const report = assertAdapterConformance(createTheMealDbAdapter(), {
      validRaw: meals,
      invalidRaw: [{ strMeal: 'No id' }, { idMeal: '1' }] as MealDbRow[],
    })
    expect(report.checked).toBe(2)
    expect(report.dropped).toBe(2)
  })

  it('maps instructions, tags and facts', () => {
    const card = createTheMealDbAdapter().normalize(meals[0] as MealDbRow)
    expect(card?.id).toBe('themealdb:52771')
    expect(card?.subtitle).toBe('Pasta · Italian')
    expect(card?.tags).toContain('spicy')
    expect(card?.facts).toContainEqual({ label: 'Cuisine', value: 'Italian' })
    expect(card?.media?.[0]?.alt).toContain('Spicy Arrabiata Penne')
  })

  it('treats a null meal list as an empty deck', async () => {
    const fetch = vi.fn(async (_input: string | URL, _init?: RequestInit) =>
      response({ meals: null }),
    )
    const adapter = createTheMealDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      now: () => Date.UTC(2026, 10, 24),
    })
    const page = await adapter.fetch({ query: 'pasta' })
    expect(page).toEqual({ items: [] })
    expect(String(fetch.mock.calls[0]?.[0])).toContain('s=pasta')
  })

  it('declares a category filter and browses it through filter.php', async () => {
    const fetch = vi.fn(async (_input: string | URL, _init?: RequestInit) =>
      response({
        meals: [
          {
            idMeal: '1',
            strMeal: 'Seafood plate',
            strMealThumb: 'https://www.themealdb.com/x.jpg',
          },
        ],
      }),
    )
    const adapter = createTheMealDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      now: () => Date.UTC(2026, 10, 24),
    })
    expect(adapter.capabilities.filters).toEqual(['category', 'area'])

    const page = await adapter.fetch({ filters: { category: 'Seafood' } })
    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.pathname.endsWith('/filter.php')).toBe(true)
    expect(url.searchParams.get('c')).toBe('Seafood')
    expect(page.items).toHaveLength(1)
  })

  it('declares category and area values, and intersects two browsed filters', async () => {
    const fetch = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input))
      return url.searchParams.get('c') === 'Seafood'
        ? response({
            meals: [
              { idMeal: '1', strMeal: 'One' },
              { idMeal: '2', strMeal: 'Two' },
            ],
          })
        : response({
            meals: [
              { idMeal: '2', strMeal: 'Two' },
              { idMeal: '3', strMeal: 'Three' },
            ],
          })
    })
    const adapter = createTheMealDbAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    expect(adapter.capabilities.filterValues?.area).toContain('Italian')
    expect(adapter.capabilities.filterValues?.category).toContain('Seafood')

    const page = await adapter.fetch({ filters: { category: 'Seafood', area: 'Italian' } })
    const urls = fetch.mock.calls.map((call) => new URL(String(call[0])))
    expect(urls.map((url) => url.searchParams.get('c') ?? url.searchParams.get('a'))).toEqual([
      'Seafood',
      'Italian',
    ])
    expect(page.items.map((meal) => meal.idMeal)).toEqual(['2'])
  })

  it('applies the area to a query as well', async () => {
    const fetch = vi.fn(async (_input: string | URL) => response({ meals }))
    const adapter = createTheMealDbAdapter({ fetch: fetch as unknown as typeof globalThis.fetch })

    const italian = await adapter.fetch({ query: 'pasta', filters: { area: 'Italian' } })
    expect(italian.items.map((meal) => meal.idMeal)).toEqual(['52771'])
    const japanese = await adapter.fetch({ query: 'pasta', filters: { area: 'Japanese' } })
    expect(japanese.items.map((meal) => meal.idMeal)).toEqual(['52772'])
  })

  it('applies the category to a query instead of dropping its details', async () => {
    const fetch = vi.fn(async (_input: string | URL, _init?: RequestInit) => response({ meals }))
    const adapter = createTheMealDbAdapter({ fetch: fetch as unknown as typeof globalThis.fetch })

    const page = await adapter.fetch({ query: 'pasta', filters: { category: 'Pasta' } })
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/search.php?s=pasta')
    expect(page.items.map((meal) => meal.idMeal)).toEqual(['52771'])
  })
})
