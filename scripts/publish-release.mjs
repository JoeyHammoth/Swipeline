/**
 * Runs `changeset publish` and retries when npm rate-limits a large fixed-group
 * release.
 *
 * Changesets publishes a topological chunk with concurrency and stops the plan
 * at the first failure. npm answers 429 when a burst of package publishes is too
 * fast, which leaves the remaining packages unpublished. A retry is safe:
 * Changesets skips versions that already resolve on the registry, so the next
 * attempt publishes only what is still missing. Failures that are not a rate
 * limit stop at once instead of retrying a bad credential or manifest.
 *
 * Usage: node scripts/publish-release.mjs
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 240_000]
const RATE_LIMIT = /(?:status 429|429 Too Many Requests|rate limit(?:ed)? exceeded)/i

/** Whether the publish output names an npm rate limit. */
export function isRateLimit(output) {
  return RATE_LIMIT.test(output)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Run a publish command until it succeeds, a non-rate-limit error appears, or
 * the retry schedule is spent. `run`, `wait` and `log` are injectable so tests
 * never publish or sleep.
 */
export async function publishWithRetry({
  run = runOnce,
  wait = sleep,
  delays = DELAYS_MS,
  log = console,
} = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const result = run()
    if (result.status === 0) return 0
    if (!isRateLimit(result.output) || attempt >= delays.length) return result.status || 1
    const delay = delays[attempt]
    log.warn(
      `npm rate-limited the publish; retrying in ${Math.round(delay / 1000)}s (attempt ${attempt + 2}/${delays.length + 1}).`,
    )
    await wait(delay)
  }
}

function runOnce() {
  const child = spawnSync('pnpm', ['exec', 'changeset', 'publish'], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
  })
  if (child.stdout) process.stdout.write(child.stdout)
  if (child.stderr) process.stderr.write(child.stderr)
  if (child.error) throw child.error
  return { status: child.status ?? 1, output: `${child.stdout ?? ''}${child.stderr ?? ''}` }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const status = await publishWithRetry()
  process.exit(status)
}
