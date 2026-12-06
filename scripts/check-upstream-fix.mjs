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
 * How far behind the pin has fallen. A patch is a copy of three components, so
 * every release between the pin and the latest is one the patch has never been
 * rebased across; the reminder is about the far end of that drift, and this is
 * about noticing it early enough to rebase on purpose.
 */
export const STALE_PIN_AFTER = 3

function compareVersions(a, b) {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i]
  }
  return 0
}

/** Stable releases in `versions` that are newer than `pinned`. */
export function releasesBehind(pinned, versions) {
  return versions.filter(
    (version) => /^\d+\.\d+\.\d+$/.test(version) && compareVersions(version, pinned) > 0,
  ).length
}

/**
 * The comparison, from a probe result: a release that produces no violation in the
 * corrected surfaces carries the fix.
 */
export function compareReleases(pinned, latest, probe) {
  const violations = probe?.violations ?? []
  return { pinned, latest, violations, fixed: violations.length === 0 }
}

/**
 * The lines to print for a comparison, and whether the patch can be dropped.
 * `requested` says the version was named by the caller rather than looked up, so
 * the header does not claim a week-old release is the latest one.
 */
export function reportLines({ pinned, latest, violations, fixed, requested = false, behind = 0 }) {
  const lines = [
    requested
      ? `vitepress@${pinned} is pinned; this run probed ${latest}.`
      : `vitepress@${pinned} is pinned; ${latest} is the latest release.`,
  ]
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
  if (behind >= STALE_PIN_AFTER) {
    lines.push(
      `→ the pin is ${behind} releases behind; bump and rebase the patch in the same change, rather than letting the next bump rebase it by accident.`,
    )
  }
  return lines
}

function latestVersion() {
  return execFileSync('npm', ['view', 'vitepress', 'version'], { encoding: 'utf8' }).trim()
}

/** Every version the registry serves, newest last, for counting the drift. */
function registryVersions() {
  const raw = JSON.parse(
    execFileSync('npm', ['view', 'vitepress', 'versions', '--json'], { encoding: 'utf8' }),
  )
  return Array.isArray(raw) ? raw : [raw]
}

async function main() {
  const workspace = readFileSync(join(process.cwd(), 'pnpm-workspace.yaml'), 'utf8')
  const entry = patchedEntry(workspace)
  if (!entry) {
    console.log('No VitePress patch is registered; nothing to compare.')
    return
  }

  // A version argument (or VITEPRESS_VERSION, which is how a manual workflow run
  // passes one) probes that release instead of the latest. An explicit request is
  // honoured even when it names the pinned version, since the answer is the point.
  const requested = process.argv[2] ?? process.env.VITEPRESS_VERSION ?? null
  const latest = requested ?? latestVersion()
  if (!requested && latest === entry.version) {
    console.log(`vitepress@${latest} is both the pinned and the latest release; nothing newer.`)
    return
  }

  const result = compareReleases(entry.version, latest, await probeRelease(latest))
  const behind = releasesBehind(entry.version, registryVersions())
  for (const line of reportLines({ ...result, requested: Boolean(requested), behind })) {
    console.log(line)
  }
  if (behind >= STALE_PIN_AFTER && process.env.GITHUB_ACTIONS) {
    console.log(`::warning::vitepress@${entry.version} is ${behind} releases behind ${latest}.`)
  }
  if (result.fixed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
