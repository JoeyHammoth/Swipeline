/**
 * Weekly npm readiness check for the first publish (#91).
 *
 * The first publish is blocked on account work no workflow can do: the npm
 * organisation, its token, the trusted-publisher registrations. Between human
 * visits the issue describing that goes stale, so this asks the two questions a
 * person would — does each manifest version resolve, and does the scope exist —
 * and comments on the issue only when the answer differs from the last comment
 * it left. Unchanged weeks are silent.
 *
 * It also watches the deferral the registry blocks: the adapter template waits
 * until a scaffold's output can install `@swipeline/core` from npm (see the M2
 * roadmap), so the first week every manifest version resolves it comments on
 * #67 once. Without that, the deferral would end in a comment on a different
 * issue that nobody necessarily reads.
 *
 * Exit status is 0 even while blocked: this reports, it does not gate.
 *
 * Usage: node scripts/check-npm-readiness.mjs [--comment]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { readManifests, registryLookup, scopeReport } from './check-publish.mjs'

/** Tells this check's comments apart from everyone else's. */
export const MARKER = '<!-- npm-readiness -->'

/** Tells the one-time adapter-template nudge on #67 apart. */
export const FOLLOWUP_MARKER = '<!-- adapter-template-ready -->'

/** The two facts the check reports, on one line, so a change is a string change. */
export function fingerprint({ published, total, scopes }) {
  const found = scopes.map((entry) => `${entry.scope}:${stateOf(entry.state)}`).sort()
  return [`published=${published}/${total}`, ...found].join(' ')
}

/** A scope answer as a word, so an npm failure is not mistaken for a missing scope. */
function stateOf(state) {
  return typeof state === 'string' ? state : 'unknown'
}

/**
 * Every public manifest version and every scope it belongs to.
 *
 * `lookup` and `scope` are injectable so tests never contact npm.
 */
export function collect(root, { lookup = registryLookup, scope = scopeReport } = {}) {
  const manifests = [...readManifests(root).values()].filter(
    (pkg) => !pkg.private && pkg.name && pkg.version,
  )
  const results = manifests.map((pkg) => ({
    name: pkg.name,
    version: pkg.version,
    state: lookup(pkg.name, pkg.version),
  }))
  const scopes = [...new Set(manifests.map((pkg) => pkg.name.split('/')[0]))]
    .filter((name) => name.startsWith('@'))
    .map((name) => scope(name))

  return {
    total: results.length,
    published: results.filter((result) => result.state === 'published').length,
    missing: results.filter((result) => result.state !== 'published'),
    scopes,
  }
}

/** The comment body: marker, fingerprint, then the readable summary. */
export function comment(state) {
  return `${MARKER}\n<!-- fingerprint: ${fingerprint(state)} -->\n\n${summary(state)}`
}

/** The human-readable half, also what the job log prints. */
export function summary({ published, total, missing, scopes, date }) {
  const lines = [`## npm readiness (${date})`, '']

  if (published === total) {
    lines.push(
      `**Every manifest version resolves on npm**: ${total} of ${total}. The next step is trusted publishing — see step 6 of the [first publish runbook](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/operations/first-publish.md).`,
    )
  } else if (published === 0) {
    lines.push(`**Nothing is published yet**: 0 of ${total} manifest versions resolve on npm.`)
  } else {
    lines.push(
      `**A publish is half done**: ${published} of ${total} manifest versions resolve on npm. The other ${missing.length} are named below; re-run Release rather than publishing by hand.`,
    )
  }

  lines.push('', '| Check | State |', '|---|---|')
  lines.push(`| Package versions at their manifest version | ${published} of ${total} |`)
  for (const entry of scopes) {
    const state = stateOf(entry.state)
    const detail =
      state === 'missing'
        ? `does not exist (\`npm org ls ${entry.name}\` → 404)`
        : state === 'exists'
          ? 'exists'
          : `could not be checked (${entry.state.error})`
    lines.push(`| \`${entry.scope}\` scope | ${detail} |`)
  }

  if (missing.length > 0) {
    const shown = missing.slice(0, 5).map((entry) => `\`${entry.name}@${entry.version}\``)
    const rest = missing.length - shown.length
    lines.push('', `Missing: ${shown.join(', ')}${rest > 0 ? `, and ${rest} more` : ''}.`)
  }

  lines.push(
    '',
    'This check comments again only when one of those answers changes; the [runbook](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/operations/first-publish.md) and [#91](https://github.com/JoeyHammoth/Swipeline/issues/91) hold the steps.',
  )
  return lines.join('\n')
}

/** The fingerprint of the last comment this check left, or '' if it never has. */
export function markerFingerprint(body) {
  const match = /<!--\s*fingerprint:\s*(.+?)\s*-->/.exec(body ?? '')
  return match ? match[1] : ''
}

/**
 * Whether the registry now makes the deferred scaffold possible: every manifest
 * version resolves, so `npm create swipeline-adapter` can produce a package that
 * installs `@swipeline/core`.
 */
export function templateUnblocked({ published, total }) {
  return total > 0 && published === total
}

/** Whether the adapter-template nudge is already among a set of comment bodies. */
export function alreadyFollowedUp(bodies) {
  return bodies.some((body) => typeof body === 'string' && body.includes(FOLLOWUP_MARKER))
}

/** The one-time comment that ends the deferral recorded in the M2 roadmap. */
export function followupComment({ total }) {
  return `${FOLLOWUP_MARKER}

The adapter template can be built now.

**Every manifest version resolves on npm** (${total} of ${total}), so a scaffold's
output can install \`@swipeline/core\` from the registry — the condition that
deferred the template in the [M2 roadmap](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/roadmap.md)
is met.

The starting points today are the guide's declarative \`http-json\` route and the
manual package path; [Write an adapter](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/guides/write-an-adapter.md)
is where the scaffold would fit. This comment is posted once, by the weekly npm
readiness check.
`
}

/**
 * Append the summary to the run's step summary, so a blocked run can be read on
 * the run page without opening the issue it reports to.
 */
export function writeStepSummary(file, state) {
  appendFileSync(file, `${summary(state)}\n`)
}

/** Whether a comment is worth posting: a change, or no previous comment. */
export function shouldComment(previous, current) {
  return previous !== current
}

function gh(args, input) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    input,
    stdio: input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
  })
}

function repository() {
  return process.env.GITHUB_REPOSITORY ?? 'JoeyHammoth/Swipeline'
}

function comments(issue) {
  const raw = gh(['api', `repos/${repository()}/issues/${issue}/comments?per_page=100`])
  return JSON.parse(raw).map((entry) => entry.body)
}

function previousFingerprint(issue) {
  const mine = comments(issue).filter((body) => typeof body === 'string' && body.includes(MARKER))
  return mine.length === 0 ? '' : markerFingerprint(mine.at(-1))
}

function postComment(issue, body) {
  gh(['issue', 'comment', String(issue), '--repo', repository(), '--body-file', '-'], body)
}

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter((arg) => arg !== '--comment')
  if (unknown.length > 0) {
    console.error(`Unknown argument${unknown.length === 1 ? '' : 's'}: ${unknown.join(' ')}`)
    console.error('Usage: node scripts/check-npm-readiness.mjs [--comment]')
    process.exit(2)
  }

  const state = collect(process.cwd())
  const today = new Date().toISOString().slice(0, 10)
  const rendered = { ...state, date: today }
  console.log(summary(rendered))
  if (process.env.GITHUB_STEP_SUMMARY) writeStepSummary(process.env.GITHUB_STEP_SUMMARY, rendered)

  if (!args.includes('--comment')) return

  const issue = process.env.READINESS_ISSUE ?? '91'
  const current = fingerprint(state)
  const previous = previousFingerprint(issue)
  if (shouldComment(previous, current)) {
    postComment(issue, comment({ ...state, date: today }))
    console.log(
      `\nPosted to #${issue}: ${current}${previous ? ` (was ${previous})` : ' (first comment)'}`,
    )
  } else {
    console.log(`\nNo change since the last comment (${current}); nothing posted.`)
  }

  // Independent of the readiness comment: the week the publish completes, this
  // posts once to the issue that is holding the template.
  if (!templateUnblocked(state)) return
  const followup = process.env.FOLLOWUP_ISSUE ?? '67'
  if (alreadyFollowedUp(comments(followup))) {
    console.log(`The adapter-template nudge is already on #${followup}.`)
    return
  }
  postComment(followup, followupComment(state))
  console.log(`Posted the adapter-template nudge to #${followup}.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
