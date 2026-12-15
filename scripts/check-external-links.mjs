/**
 * External links rot without a commit here: a project page is made private, an
 * upstream site moves a page, a badge service retires an endpoint. `docs:links`
 * ignores anything that leaves this repository, so nothing on a push sees it.
 *
 * This asks each external target for its page and fails on a status a reader
 * would get, or on a request that never answered. It reads Markdown links and
 * raw HTML targets (`<a href>`, `<img src>`) the way `docs:links` reads the
 * Markdown ones, one GET per distinct URL, a few at a time. It runs on a weekly
 * schedule rather than on a push, because the targets are outside this
 * repository and a failure here is news rather than a reason to block a change.
 * It writes `test-results/external-links.json` so the workflow can file an issue
 * naming the targets without asking every host twice.
 *
 * A host that refuses automated requests (403 on every page) is not evidence of
 * a broken link, and `swipeline.dev` is the site the packages link to before the
 * domain exists. Those are skipped by host, with the reason, rather than retried
 * until they pass; a URL that moves must still answer.
 *
 * Two shapes are skipped for the same reason: a link to a server the reader
 * starts on their own machine (`localhost` and friends) is an instruction, not a
 * public page, and a GitHub project board answers 404 to a request with no
 * session although it opens for a signed-in maintainer. Both print their reason
 * like a skipped host.
 *
 * Usage:
 *   pnpm docs:links:external
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectMarkdownFiles, htmlTargetsIn, targetsIn } from './check-docs-links.mjs'

const ROOT = new URL('..', import.meta.url).pathname

/** Hosts an automated request cannot read, and why, so a skip is never silent. */
export const SKIPPED_HOSTS = new Map([
  ['icons8.com', 'answers automated requests with 403 on every page'],
  ['www.themoviedb.org', 'answers automated requests with 403'],
  ['swipeline.dev', 'the public site is not registered yet (issue #18)'],
])

/** Hosts that name a server the reader runs locally, not a public page. */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'])

/** External pages a request without a session cannot read, and why. */
export const SKIPPED_PATTERNS = new Map([
  [
    /^https:\/\/github\.com\/(?:users|orgs)\/[^/]+\/projects\/\d+(?:[/?#]|$)/,
    'a GitHub project board needs a signed-in session; a request without one gets 404',
  ],
])

/**
 * Why a URL is skipped before any request is made, or null if it should be
 * asked for. Kept apart from `SKIPPED_HOSTS` because the reason belongs to the
 * link's shape — loopback, a session-only page — not to every page on its host.
 */
export function skipReason(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (LOOPBACK.has(parsed.hostname) || parsed.hostname.endsWith('.localhost')) {
    return 'a server the reader starts locally, not a public page'
  }
  for (const [pattern, reason] of SKIPPED_PATTERNS) {
    if (pattern.test(url)) return reason
  }
  return null
}

/** Where `main` leaves what it found, for the issue the workflow files. */
export const REPORT = 'test-results/external-links.json'

/** The browser-like identity a site can recognise, rather than Node's default. */
const USER_AGENT = 'SwipelineDocsLinkCheck/1.0 (+https://github.com/JoeyHammoth/Swipeline)'

/**
 * Every external URL in `files`, mapped to the files that link it: one request
 * per URL, and a failure can name every page a reader would find it on.
 */
export function externalTargets(files, read = (path) => readFileSync(path, 'utf8')) {
  const targets = new Map()
  for (const file of files) {
    const markdown = read(file)
    for (const target of [...targetsIn(markdown), ...htmlTargetsIn(markdown)]) {
      if (!/^https?:\/\//.test(target)) continue
      const from = targets.get(target) ?? []
      if (!from.includes(file)) from.push(file)
      targets.set(target, from)
    }
  }
  return targets
}

/** The status `url` answered, following redirects; the body is not downloaded. */
async function probe(url, { fetchImpl, timeout }) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
    headers: {
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    },
  })
  // The status is the answer; a badge or a long page should not be fetched in full.
  await response.body?.cancel?.()
  return response.status
}

function short(path, root) {
  return path.startsWith(root) ? path.slice(root.length) : path
}

/** ` (linked from docs/a.md, docs/b.md)`, so a failure sends someone to a page. */
function linkedFrom(from, root) {
  return ` (linked from ${from.map((path) => short(path, root)).join(', ')})`
}

/**
 * One line per skipped host, with why it is skipped and how many links wait on
 * it. Printing only the host name leaves a reader unable to tell a host that
 * refuses bots from one that was forgotten.
 */
export function skipLines(skipped, skippedHosts = SKIPPED_HOSTS) {
  const counts = new Map()
  const reasons = new Map()
  for (const entry of skipped) {
    counts.set(entry.host, (counts.get(entry.host) ?? 0) + 1)
    if (entry.reason && !reasons.has(entry.host)) reasons.set(entry.host, entry.reason)
  }
  return [...counts].map(([host, count]) => {
    const reason = reasons.get(host) ?? skippedHosts.get(host) ?? 'no reason recorded'
    return `  ${host}: ${count} link${count === 1 ? '' : 's'} — ${reason}`
  })
}

/**
 * Check every external link under `root`. `fetchImpl` is injected so the tests
 * never touch the network; `timeout` is per request and `concurrency` bounds how
 * many hosts are asked at once. Returns the broken targets, the number of
 * distinct URLs, how many answered, and the URLs skipped by host.
 */
export async function checkExternalLinks({
  files = collectMarkdownFiles(ROOT),
  root = ROOT,
  fetchImpl = globalThis.fetch,
  timeout = 15_000,
  concurrency = 6,
  skippedHosts = SKIPPED_HOSTS,
} = {}) {
  const targets = externalTargets(files)
  const failures = []
  const skipped = []
  const pending = []

  for (const [url, from] of targets) {
    let host
    try {
      host = new URL(url).host
    } catch {
      failures.push(`${url} is not a URL a browser can open${linkedFrom(from, root)}`)
      continue
    }
    const reason = skipReason(url)
    if (reason) skipped.push({ url, host, from, reason })
    else if (skippedHosts.has(host)) skipped.push({ url, host, from })
    else pending.push([url, from])
  }

  let answered = 0
  let cursor = 0
  const worker = async () => {
    while (cursor < pending.length) {
      const [url, from] = pending[cursor]
      cursor += 1
      try {
        const status = await probe(url, { fetchImpl, timeout })
        if (status >= 200 && status < 400) answered += 1
        else failures.push(`${url} answered ${status}${linkedFrom(from, root)}`)
      } catch (error) {
        failures.push(
          `${url} could not be reached (${error.name}: ${error.message})${linkedFrom(from, root)}`,
        )
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker))

  return { failures, checked: targets.size, answered, skipped }
}

async function main() {
  const { failures, checked, answered, skipped } = await checkExternalLinks()
  mkdirSync(dirname(REPORT), { recursive: true })
  writeFileSync(REPORT, `${JSON.stringify({ checked, answered, skipped, failures }, null, 2)}\n`)
  if (failures.length > 0) {
    console.error(`Unreachable external links (${failures.length}):\n`)
    for (const failure of failures) console.error(`  ✗ ${failure}`)
    process.exit(1)
  }
  const skippedNote = skipped.length === 0 ? '' : `, ${skipped.length} skipped`
  console.log(`External links OK (${checked} external links: ${answered} answered${skippedNote})`)
  for (const line of skipLines(skipped)) console.log(line)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main()
