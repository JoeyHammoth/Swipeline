/**
 * Asks whether the latest VitePress release still needs our accessibility patch.
 *
 * The patch exists because VitePress 1.6 ships search markup that fails the WCAG
 * A/AA rules this site is held to. Nothing here notices the day that changes: the
 * patch would keep applying to a release that no longer needs it, or stop applying
 * and get rewritten by hand, and the upstream fix would go unseen.
 *
 * `probe-vitepress-release.mjs` builds the candidate release into a throwaway site
 * and asks axe in a browser, so the answer is about rendered markup rather than
 * about whether a file still contains a string. A release with no violations in
 * the search dialog, the search button or a sidebar group exits 1, because that is
 * the week the patch should go.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { patchedEntry } from './check-vitepress-patch.mjs'
import { probeRelease } from './probe-vitepress-release.mjs'

/**
 * The comparison, from a probe result: a release that produces no violation in the
 * corrected surfaces carries the fix.
 */
export function compareReleases(pinned, latest, probe) {
  const violations = probe?.violations ?? []
  return { pinned, latest, violations, fixed: violations.length === 0 }
}

/** The lines to print for a comparison, and whether the patch can be dropped. */
export function reportLines({ pinned, latest, violations, fixed }) {
  const lines = [`vitepress@${pinned} is pinned; ${latest} is the latest release.`]
  if (fixed) {
    lines.push(
      `→ ${latest} carries the fix: bump the pin, drop the patch, and delete the check that guards it.`,
    )
    return lines
  }
  lines.push(`→ keep the patch; ${latest} still fails these rules:`)
  for (const violation of violations) {
    lines.push(`  - ${violation.id} at ${violation.targets.join(', ')}`)
  }
  return lines
}

function latestVersion() {
  return execFileSync('npm', ['view', 'vitepress', 'version'], { encoding: 'utf8' }).trim()
}

async function main() {
  const workspace = readFileSync(join(process.cwd(), 'pnpm-workspace.yaml'), 'utf8')
  const entry = patchedEntry(workspace)
  if (!entry) {
    console.log('No VitePress patch is registered; nothing to compare.')
    return
  }

  const latest = process.argv[2] ?? latestVersion()
  if (latest === entry.version) {
    console.log(`vitepress@${latest} is both the pinned and the latest release; nothing newer.`)
    return
  }

  const result = compareReleases(entry.version, latest, await probeRelease(latest))
  for (const line of reportLines(result)) console.log(line)
  if (result.fixed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
