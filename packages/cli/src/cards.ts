import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { SourceAdapter } from '@swipeline/core'

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** True for anything that looks like a `SourceAdapter`, without importing one. */
function isSourceAdapter(value: unknown): value is SourceAdapter {
  if (value === null || typeof value !== 'object') return false
  const candidate = value as Partial<SourceAdapter>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.fetch === 'function' &&
    typeof candidate.normalize === 'function'
  )
}

/**
 * The first-party adapters a name resolves to. Each is imported only when it is
 * named, so a run that serves a module pays nothing for them, and the four
 * sources the examples use are reachable without writing a file first.
 */
const NAMED_ADAPTERS: Record<string, () => Promise<SourceAdapter>> = {
  arxiv: async () => (await import('@swipeline/adapter-arxiv')).createArxivAdapter({ limit: 30 }),
  books: async () =>
    (await import('@swipeline/adapter-openlibrary')).createOpenLibraryAdapter({ limit: 40 }),
  openlibrary: async () =>
    (await import('@swipeline/adapter-openlibrary')).createOpenLibraryAdapter({ limit: 40 }),
  mealdb: async () => (await import('@swipeline/adapter-themealdb')).createTheMealDbAdapter(),
  recipes: async () => (await import('@swipeline/adapter-themealdb')).createTheMealDbAdapter(),
  tmdb: async () => {
    const apiKey = process.env.TMDB_API_KEY
    if (!apiKey) throw new Error('TMDB_API_KEY is not set')
    return (await import('@swipeline/adapter-tmdb')).createTmdbAdapter({ apiKey })
  },
}

/** The names `--cards` accepts besides a path. */
export const NAMED_ADAPTER_NAMES: readonly string[] = Object.keys(NAMED_ADAPTERS)

/**
 * Resolves what `swipeline serve --cards` names: a first-party adapter by name, a
 * module that names a file — an absolute path, `./x.mjs`, or a path that exists
 * relative to the working directory — or a bare specifier left to Node. A file is
 * imported by URL, so it works the same on every platform, and Node strips types
 * on import, so it may be TypeScript as well as JavaScript.
 *
 * Internal: the command is the public surface, so this stays out of the entry
 * module.
 */
export async function loadCardsAdapter(
  specifier: string,
): Promise<{ ok: true; adapter: SourceAdapter } | { ok: false; message: string }> {
  const named = NAMED_ADAPTERS[specifier]
  if (named) {
    try {
      return { ok: true, adapter: await named() }
    } catch (cause) {
      return {
        ok: false,
        message: `Could not build the ${specifier} adapter: ${messageOf(cause)}`,
      }
    }
  }

  const absolute = resolve(process.cwd(), specifier)
  const file = specifier.startsWith('file:')
  const local =
    file || specifier.startsWith('.') || specifier.startsWith('/') || existsSync(absolute)
  const target = file ? specifier : local ? pathToFileURL(absolute).href : specifier

  let loaded: Record<string, unknown>
  try {
    loaded = (await import(target)) as Record<string, unknown>
  } catch (cause) {
    return {
      ok: false,
      message: `Could not load ${specifier}: ${messageOf(cause)}. Known adapters: ${NAMED_ADAPTER_NAMES.join(', ')}`,
    }
  }

  const candidate = loaded.source ?? loaded.default
  if (!isSourceAdapter(candidate)) {
    return {
      ok: false,
      message: `${specifier} must export a SourceAdapter as \`source\` or the default export`,
    }
  }
  return { ok: true, adapter: candidate }
}
