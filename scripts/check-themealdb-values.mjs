/**
 * Compares the TheMealDB adapter's published filter values with the API's own
 * lists.
 *
 * `list.php?c=list` is the complete category set, so any difference is drift.
 * `list.php?a=list` is not: it returns nearly two hundred countries, with
 * duplicates and names no cook would look for ("Motswana", "Maldivan"), so the
 * adapter offers the cuisines people actually search for. For areas the check is
 * one-way — every value the adapter offers must still exist, because a retired
 * area is a pick that returns nothing — while an unpublished-but-undeclared area
 * is reported as information, not a failure.
 *
 * Network-dependent, so it is not part of `pnpm test`.
 *
 * Usage: pnpm themealdb:values [--key <api key>] [--base <api base>]
 */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://www.themealdb.com/api/json/v1'
const KEY = '1'
const SOURCE = fileURLToPath(
  new URL('../packages/adapter-themealdb/src/values.ts', import.meta.url),
)

/** Names under one field of a `list.php` response, deduplicated and sorted. */
export function parseValues(json, field) {
  const meals = Array.isArray(json?.meals) ? json.meals : []
  const values = meals
    .map((meal) => meal?.[field])
    .filter((value) => typeof value === 'string' && value.trim() !== '')
  return [...new Set(values)].sort()
}

/** What the API publishes that the adapter does not, and the other way round. */
export function compareLists(published, declared) {
  const has = new Set(declared)
  const seen = new Set(published)
  return {
    missing: published.filter((value) => !has.has(value)),
    stale: declared.filter((value) => !seen.has(value)),
  }
}

/**
 * A curated list may leave published values out; a complete list may not. Either
 * kind fails when it offers something the API no longer publishes.
 */
export function valueDrift(published, declared, { curated = false } = {}) {
  const drift = compareLists(published, declared)
  return { ...drift, failure: drift.stale.length > 0 || (!curated && drift.missing.length > 0) }
}

async function list(base, key, query) {
  const url = `${base}/${key}/list.php?${query}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.json()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const flag = (name, fallback) => {
    const index = args.indexOf(name)
    return index === -1 ? fallback : args[index + 1]
  }
  const base = flag('--base', BASE)
  const key = flag('--key', KEY)

  try {
    const { MEAL_AREAS, MEAL_CATEGORIES } = await import(SOURCE)
    const categories = valueDrift(
      parseValues(await list(base, key, 'c=list'), 'strCategory'),
      MEAL_CATEGORIES,
    )
    const areas = valueDrift(parseValues(await list(base, key, 'a=list'), 'strArea'), MEAL_AREAS, {
      curated: true,
    })

    if (categories.stale.length > 0) {
      for (const value of categories.stale) {
        console.error(`- category no longer published: ${value} (values.ts still lists it)`)
      }
    }
    if (categories.missing.length > 0) {
      for (const value of categories.missing) {
        console.error(`- category missing from values.ts: ${value} (the API publishes it)`)
      }
    }
    if (areas.stale.length > 0) {
      for (const value of areas.stale) {
        console.error(`- area no longer published: ${value} (values.ts still lists it)`)
      }
    }

    console.log(
      `themealdb categories: ${categories.missing.length + MEAL_CATEGORIES.length} published, ${MEAL_CATEGORIES.length} declared; ` +
        `areas: ${areas.missing.length + MEAL_AREAS.length} published, ${MEAL_AREAS.length} declared, ` +
        `${areas.missing.length} published areas not offered (the list is curated).`,
    )
    if (categories.failure || areas.failure) {
      console.error('themealdb-values: declared value drift; update values.ts')
      process.exitCode = 1
    }
  } catch (cause) {
    console.error(`themealdb-values: ${cause instanceof Error ? cause.message : String(cause)}`)
    process.exitCode = 1
  }
}
