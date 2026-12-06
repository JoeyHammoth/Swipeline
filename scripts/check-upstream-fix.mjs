/**
 * Asks whether the latest VitePress release has fixed the markup our patch
 * corrects.
 *
 * The corrections live in `patches/vitepress@1.6.4.patch`, and nothing in the
 * repository learns when VitePress fixes them itself: the patch would keep
 * applying to a release that no longer needs it, or stop applying and be rewritten
 * by hand, and either way the upstream work goes unseen. This downloads the latest
 * release from the registry, applies the same correction checks the installed
 * components are held to, and says whether the patch can go.
 *
 * A release that carries every correction exits 1, because that is an action item:
 * bump the pin and drop the patch. A release that still needs it exits 0.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  COMPONENTS_DIR,
  CORRECTIONS,
  correctionProblems,
  patchedEntry,
} from './check-vitepress-patch.mjs'

/**
 * What `latest` still gets wrong, judged by the same checks the installed
 * components are held to. `sources` is the release's own files, by component.
 */
export function compareReleases(pinned, latest, sources) {
  const findings = []
  for (const correction of CORRECTIONS) {
    const source = sources[correction.component]
    if (source === undefined) {
      findings.push(`${correction.component}: the component is not in the release`)
      continue
    }
    for (const problem of correctionProblems(correction, source)) {
      findings.push(`${correction.component}: ${problem}`)
    }
  }
  return { pinned, latest, findings, fixed: findings.length === 0 }
}

/** The lines to print for a comparison, and whether the patch can be dropped. */
export function reportLines({ pinned, latest, findings, fixed }) {
  const lines = [`vitepress@${pinned} is pinned; ${latest} is the latest release.`]
  if (fixed) {
    lines.push(
      `→ ${latest} carries every correction: bump the pin, drop the patch, and delete the check that guards it.`,
    )
    return lines
  }
  lines.push(`→ keep the patch; ${latest} still gets this wrong:`)
  for (const finding of findings) lines.push(`  - ${finding}`)
  return lines
}

function latestVersion() {
  return execFileSync('npm', ['view', 'vitepress', 'version'], { encoding: 'utf8' }).trim()
}

/** The components of a published release, read from its tarball. */
function sourcesOf(version) {
  const work = mkdtempSync(join(tmpdir(), 'vitepress-upstream-'))
  try {
    execFileSync('npm', ['pack', `vitepress@${version}`, '--pack-destination', work], {
      stdio: 'pipe',
    })
    const tarball = readdirSync(work).find((name) => name.endsWith('.tgz'))
    if (!tarball) throw new Error(`npm pack wrote no tarball for vitepress@${version}`)
    execFileSync('tar', ['-xzf', join(work, tarball), '-C', work])
    const components = join(work, 'package', COMPONENTS_DIR)
    const sources = {}
    for (const { component } of CORRECTIONS) {
      const path = join(components, component)
      if (existsSync(path)) sources[component] = readFileSync(path, 'utf8')
    }
    return sources
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function main() {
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

  const result = compareReleases(entry.version, latest, sourcesOf(latest))
  for (const line of reportLines(result)) console.log(line)
  if (result.fixed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
