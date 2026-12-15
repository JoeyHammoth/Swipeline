/**
 * Weekly check for the upstream block on #94: `svelte2tsx` (through
 * `@sveltejs/package`) refuses TypeScript 7 with "emitDts is not compatible with
 * TypeScript 7", so `packages/svelte` stays on TypeScript 5.9. Nothing here
 * notices when that guard is removed, so this reads the latest published
 * `svelte2tsx` bundle from unpkg, and the first week the guard is gone it
 * comments once on #94 and fails the run so the cleared blocker is visible.
 * Later runs see the marker and stay green. Never changes packages or closes the
 * issue.
 *
 * `--dry-run` reports what it would do and touches nothing.
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** Tells this check's comment apart from everyone else's. */
export const MARKER = '<!-- svelte2tsx-ts7 -->'
export const ISSUE = 94
export const REGISTRY = 'https://registry.npmjs.org/svelte2tsx/latest'
const REPO = 'JoeyHammoth/Swipeline'
const GUARD = /throwIfTypeScript7|not compatible with TypeScript 7/

/** Where the published bundle lives for a version; unpkg mirrors the package. */
export function sourceUrl(version) {
  return `https://unpkg.com/svelte2tsx@${version}/index.js`
}

/** True while the published bundle still refuses TypeScript 7. */
export function blocksTypeScript7(source) {
  return GUARD.test(source)
}

/** The issue comment posted once, when the guard is gone. */
export function comment(version) {
  return `${MARKER}
## svelte2tsx ${version} accepts TypeScript 7

The latest \`svelte2tsx\` no longer contains the \`throwIfTypeScript7\` guard, so [#94](https://github.com/${REPO}/issues/${ISSUE}) can move:

- bump \`svelte2tsx\` / \`@sveltejs/package\` in \`packages/svelte\` to a release that allows TypeScript 7
- move \`packages/svelte\` to TypeScript 7 with the rest of the workspace
- run \`pnpm typecheck\` and \`pnpm build\`, then close #94

This comment is posted once by the weekly svelte2tsx TypeScript 7 check.`
}

/** Whether the issue already carries the note. */
export function alreadyCommented(bodies) {
  return bodies.some((body) => typeof body === 'string' && body.includes(MARKER))
}

/** The latest version on the npm registry. */
export async function latestRelease(fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(REGISTRY, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`npm registry answered ${response.status} for svelte2tsx`)
  const json = await response.json()
  const version = json && typeof json.version === 'string' ? json.version.trim() : ''
  if (!version) throw new Error('npm registry returned no svelte2tsx version')
  return version
}

/** The published entry file the guard would live in. */
export async function bundleSource(version, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(sourceUrl(version))
  if (!response.ok) throw new Error(`unpkg answered ${response.status} for svelte2tsx@${version}`)
  return response.text()
}

/** Ask the registry and inspect the bundle, without touching GitHub. */
export async function inspect({ fetchImpl = globalThis.fetch } = {}) {
  const version = await latestRelease(fetchImpl)
  const source = await bundleSource(version, fetchImpl)
  return { version, blocked: blocksTypeScript7(source) }
}

/** What a run should do. */
export function plan({ version, blocked, commented, dryRun = false }) {
  if (blocked) return { action: 'blocked', version }
  if (commented) return { action: 'skip', version, reason: `#${ISSUE} already carries the note` }
  if (dryRun) return { action: 'dry-run', version }
  return { action: 'comment', version }
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8' }).trim()
}

function issueComments() {
  const raw = gh(['issue', 'view', String(ISSUE), '--repo', REPO, '--json', 'comments'])
  const parsed = JSON.parse(raw)
  return (parsed.comments ?? []).map((entry) => entry.body ?? '')
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const { version, blocked } = await inspect()
  const commented = blocked ? false : alreadyCommented(issueComments())
  const decision = plan({ version, blocked, commented, dryRun })
  if (decision.action === 'blocked') {
    console.log(`svelte2tsx@${version} still refuses TypeScript 7; #${ISSUE} stays blocked.`)
    return
  }
  if (decision.action === 'skip') {
    console.log(`svelte2tsx@${version} accepts TypeScript 7; ${decision.reason}.`)
    return
  }
  if (decision.action === 'dry-run') {
    console.log(
      `Dry run: would comment on #${ISSUE} that svelte2tsx@${version} accepts TypeScript 7.`,
    )
    return
  }
  const url = gh(['issue', 'comment', String(ISSUE), '--repo', REPO, '--body', comment(version)])
  console.log(`svelte2tsx@${version} accepts TypeScript 7; commented on #${ISSUE}: ${url}`)
  process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
