/**
 * Post-publish verification for the first release (#91), one command for the
 * registry half of runbook step 7. Every package, not a sample: a half-published
 * release is the failure the preflight exists to prevent, and one resolving
 * package proves only itself.
 *
 * The checks, in the order the runbook lists them:
 *
 * 1. every public manifest version resolves on npm;
 * 2. the `@swipeline` scope exists (the fact the weekly readiness check reports);
 * 3. provenance attestations exist on both manifest shapes — a scoped package and
 *    the unscoped CLI;
 * 4. one published package installs and imports in a fresh directory, away from
 *    the workspace and its rewritten `workspace:*` dependencies.
 *
 * While a manifest version is missing, steps 3 and 4 are not attempted: they ask
 * npm for the same versions and would fail for the same reason. The check exits
 * non-zero naming whichever step failed. The npmjs.com page and the nightly
 * `quickstart.yml` run stay manual.
 *
 * Usage: pnpm verify:publish
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { checkPublished, readManifests, scopeReport } from './check-publish.mjs'

const SCOPE = '@swipeline'

/** The first npm error line, or the exception message as a fallback. */
function firstLine(error, fallback) {
  const stderr = String(error?.stderr ?? '')
  return (
    stderr
      .split('\n')
      .map((line) => line.trim())
      .find((line) => /^npm (error|ERR!)/.test(line)) ??
    error?.message ??
    fallback
  )
}

/**
 * Whether npm reports provenance attestations for one package version.
 * Returns 'present', 'missing', or { error } so an npm failure is not mistaken
 * for an unsigned package.
 */
export function attestationLookup(name, version) {
  try {
    const raw = execFileSync(
      'npm',
      ['view', `${name}@${version}`, 'dist.attestations', '--json', '--loglevel=error'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim()
    if (raw === '' || raw === 'null') return 'missing'
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0
      ? 'present'
      : 'missing'
  } catch (error) {
    if (/\bE404\b/.test(String(error?.stderr ?? ''))) return 'missing'
    return { error: firstLine(error, 'npm view failed') }
  }
}

/** Install one published package in a fresh directory and import it there. */
export function cleanInstall(name, version) {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-verify-'))
  try {
    execFileSync('npm', ['init', '-y'], { cwd: dir, stdio: 'ignore' })
    execFileSync('npm', ['install', `${name}@${version}`, '--loglevel=error'], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const script = `import(${JSON.stringify(name)}).then((m) => {
      const n = Object.keys(m).length
      if (n === 0) process.exit(1)
      console.log(n)
    })`
    const count = execFileSync(process.execPath, ['-e', script], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
    return { ok: true, detail: `installed and imported away from the workspace (${count} exports)` }
  } catch (error) {
    return { ok: false, detail: firstLine(error, 'install failed') }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The two manifest shapes the runbook names: a scoped package and the CLI. */
export function attestationTargets(root) {
  const manifests = [...readManifests(root).values()].filter(
    (pkg) => !pkg.private && pkg.name && pkg.version,
  )
  const scoped =
    manifests.find((pkg) => pkg.name === '@swipeline/core') ??
    manifests.find((pkg) => pkg.name.startsWith('@'))
  const unscoped =
    manifests.find((pkg) => pkg.name === 'create-swipeline') ??
    manifests.find((pkg) => !pkg.name.startsWith('@'))
  return [scoped, unscoped].filter(Boolean)
}

function check(name, ok, detail) {
  return { name, ok, detail }
}

/**
 * Run the four checks with each external answer injected, so tests never touch
 * npm. Returns the checks with their outcome and whether every one passed.
 */
export function verifyPublish(
  root,
  {
    published = checkPublished,
    scope = scopeReport,
    attest = attestationLookup,
    install = cleanInstall,
  } = {},
) {
  const checks = []

  const registry = published(root)
  checks.push(
    check(
      'Every manifest version resolves on npm',
      registry.problems.length === 0,
      registry.problems.length === 0
        ? `all ${registry.packagesChecked} package versions resolve`
        : `${registry.problems.length} problem${registry.problems.length === 1 ? '' : 's'}: ${registry.problems.slice(0, 3).join('; ')}${registry.problems.length > 3 ? '; …' : ''}`,
    ),
  )

  const report = scope(SCOPE)
  const scopeDetail =
    report.state === 'exists'
      ? 'exists'
      : report.state === 'missing'
        ? `does not exist (npm org ls ${SCOPE.slice(1)} → 404)`
        : `could not be checked (${report.state.error})`
  checks.push(check(`The ${SCOPE} scope exists on npm`, report.state === 'exists', scopeDetail))

  // The next two checks ask npm for the same versions; while any is missing the
  // answer is already known, and an install would fail for the same reason.
  if (registry.problems.length > 0) return { checks, ok: false }

  const targets = attestationTargets(root)
  if (targets.length === 0) {
    checks.push(check('Provenance attestations', false, 'no public package manifest found'))
  }
  for (const pkg of targets) {
    const result = attest(pkg.name, pkg.version)
    checks.push(
      check(
        `Provenance attestation on ${pkg.name}@${pkg.version}`,
        result === 'present',
        result === 'present'
          ? 'present'
          : result === 'missing'
            ? 'missing (dist.attestations is empty)'
            : `lookup failed (${result.error})`,
      ),
    )
  }

  const pkg = targets[0]
  if (pkg) {
    const result = install(pkg.name, pkg.version)
    checks.push(
      check(
        `Installs away from the workspace (${pkg.name}@${pkg.version})`,
        result.ok,
        result.detail,
      ),
    )
  }

  return { checks, ok: checks.every((entry) => entry.ok) }
}

function main() {
  const args = process.argv.slice(2)
  if (args.length > 0) {
    console.error(`Unknown argument${args.length === 1 ? '' : 's'}: ${args.join(' ')}`)
    console.error('Usage: pnpm verify:publish')
    process.exit(2)
  }

  const { checks, ok } = verifyPublish(process.cwd())
  for (const entry of checks)
    console.log(`  ${entry.ok ? '✓' : '✗'} ${entry.name}: ${entry.detail}`)
  if (!ok) {
    console.error(
      '\nPost-publish verification failed. Each failing line above names the check in the first publish runbook, step 7.',
    )
    process.exit(1)
  }
  console.log(
    '\nPost-publish verification passed. Confirm the npmjs.com page and the nightly quickstart.yml run by hand.',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
