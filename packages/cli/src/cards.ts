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
 * Loads the adapter a user names on the command line. Anything that names a file
 * — an absolute path, `./x.mjs`, or a path that exists relative to the working
 * directory — is imported by URL, so it works the same on every platform. A bare
 * specifier such as a package name is left to Node to resolve. Node strips types
 * on import, so the module may be TypeScript as well as JavaScript.
 *
 * Internal: `swipeline serve --cards` is the only caller, and the CLI's public
 * surface stays the command itself.
 */
export async function loadCardsModule(
  specifier: string,
): Promise<{ ok: true; adapter: SourceAdapter } | { ok: false; message: string }> {
  const absolute = resolve(process.cwd(), specifier)
  const file = specifier.startsWith('file:')
  const local =
    file || specifier.startsWith('.') || specifier.startsWith('/') || existsSync(absolute)
  const target = file ? specifier : local ? pathToFileURL(absolute).href : specifier

  let loaded: Record<string, unknown>
  try {
    loaded = (await import(target)) as Record<string, unknown>
  } catch (cause) {
    return { ok: false, message: `Could not load ${specifier}: ${messageOf(cause)}` }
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
