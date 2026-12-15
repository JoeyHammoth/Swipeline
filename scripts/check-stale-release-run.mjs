/**
 * Weekly alert for a Release run stuck at the `npm-publish` approval prompt.
 *
 * The Release workflow's only job declares `environment: npm-publish`, which has
 * a required reviewer, so a run starts at `waiting` with no step run until a
 * maintainer approves it. That run holds the `release` concurrency group, and
 * pushes after it land at `pending` instead of running. A run left waiting for
 * three days in December 2026 blocked every later release behind it unnoticed,
 * because the only place that says so is the Actions tab.
 *
 * This asks the API once a week for Release runs that are `waiting` or
 * `pending`, reports any older than the threshold, and comments on #91 only
 * when the set of stale runs changes — the same shape as the weekly npm readiness
 * check. It never approves or cancels anything: approval needs a signed-in
 * maintainer, and cancelling needs a credential with Actions write.
 *
 * Exit status is 0 whether or not a run is stale: this reports, it does not gate.
 *
 * Usage: node scripts/check-stale-release-run.mjs [--comment]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Tells this check's comments apart from everyone else's. */
export const MARKER = '<!-- release-queue -->'

/** How long a Release run may sit in the queue before the alert speaks. */
export const DEFAULT_STALE_HOURS = 24

/** The workflow file whose runs are watched. */
export const WORKFLOW_FILE = 'release.yml'

/** Whether a run belongs to the Release workflow and is still in the queue. */
function isHeld(run) {
  const workflow = run.path ?? ''
  const ours =
    run.name === 'Release' ||
    workflow === `.github/workflows/${WORKFLOW_FILE}` ||
    workflow.endsWith(`/${WORKFLOW_FILE}`)
  return ours && (run.status === 'waiting' || run.status === 'pending')
}

/** The held runs with their age in hours, oldest first. */
export function heldRuns(runs, { now = Date.now() } = {}) {
  return runs
    .filter(isHeld)
    .map((run) => ({
      id: run.id,
      status: run.status,
      sha: (run.head_sha ?? '').slice(0, 7),
      url: run.html_url,
      ageHours: Math.max(0, (now - Date.parse(run.created_at)) / 3_600_000),
    }))
    .sort((a, b) => b.ageHours - a.ageHours)
}

/**
 * What the check reports: every held run, split into those that have sat past
 * the threshold and those still inside it (a fresh approval prompt is not news).
 */
export function queueState(runs, { now = Date.now(), staleHours = DEFAULT_STALE_HOURS } = {}) {
  const held = heldRuns(runs, { now })
  const stale = held.filter((run) => run.ageHours >= staleHours)
  return { held, stale, staleHours }
}

/**
 * A stable string for the comment's marker. Only the stale set counts, so a
 * fresh waiting run does not re-comment every week until it crosses the
 * threshold, and the queue clearing changes the fingerprint once.
 */
export function fingerprint({ stale }) {
  const ids = stale.map((run) => `${run.id}:${run.status}`).sort()
  return `stale=${ids.length === 0 ? 'none' : ids.join(',')}`
}

function age(hours) {
  return hours >= 48 ? `${Math.round(hours / 24)} days` : `${Math.round(hours)} hours`
}

/** The human-readable half, also what the job log prints. */
export function summary({ held, stale, staleHours }, date) {
  const lines = [`## Release queue (${date})`, '']

  if (stale.length === 0) {
    lines.push(
      held.length === 0
        ? 'No Release run is waiting or pending.'
        : `No Release run has sat in the queue for ${staleHours} hours or more (${held.length} held right now).`,
    )
  } else {
    lines.push(
      `**${stale.length} Release run${stale.length === 1 ? ' has' : 's have'} been in the queue for ${staleHours} hours or more.** The \`npm-publish\` environment has a required reviewer, so a waiting run sits at the approval prompt and holds the \`release\` concurrency group; later pushes wait at \`pending\` behind it.`,
      '',
      '| Run | State | In the queue | Commit |',
      '|---|---|---|---|',
      ...stale.map(
        (run) =>
          `| [${run.id}](${run.url}) | ${run.status} | ${age(run.ageHours)} | \`${run.sha}\` |`,
      ),
      '',
      'Approve the newest run on its page, or cancel the stale one — `gh run cancel <id>` needs a credential with Actions write. The [first publish runbook](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/operations/first-publish.md) covers both.',
    )
  }

  lines.push(
    '',
    'This check comments again only when the set of stale runs changes. The [runbook](https://github.com/JoeyHammoth/Swipeline/blob/main/docs/operations/first-publish.md) and [#91](https://github.com/JoeyHammoth/Swipeline/issues/91) hold the steps.',
  )
  return lines.join('\n')
}

/** The comment body: marker, fingerprint, then the readable summary. */
export function comment(state, date) {
  return `${MARKER}\n<!-- fingerprint: ${fingerprint(state)} -->\n\n${summary(state, date)}`
}

/** The fingerprint of the last comment this check left, or '' if it never has. */
export function markerFingerprint(body) {
  const match = /<!--\s*fingerprint:\s*(.+?)\s*-->/.exec(body ?? '')
  return match ? match[1] : ''
}

/** Whether a comment is worth posting: a stale set appeared, changed or cleared. */
export function shouldComment(previous, current) {
  if (current === 'stale=none' && !previous) return false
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

/** Runs of the workflow in one API status; injectable so tests never call GitHub. */
export function runsWithStatus(status, { repo = repository(), exec = gh } = {}) {
  const raw = exec(['api', `repos/${repo}/actions/runs?status=${status}&per_page=50`])
  return JSON.parse(raw).workflow_runs ?? []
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
    console.error('Usage: node scripts/check-stale-release-run.mjs [--comment]')
    process.exit(2)
  }

  const staleHours = Number(process.env.STALE_HOURS ?? DEFAULT_STALE_HOURS)
  const now = Date.now()
  const runs = [...runsWithStatus('waiting'), ...runsWithStatus('pending')]
  const state = queueState(runs, { now, staleHours })
  const today = new Date(now).toISOString().slice(0, 10)
  const rendered = summary(state, today)
  console.log(rendered)
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${rendered}\n`)
  }

  if (!args.includes('--comment')) return

  const issue = process.env.QUEUE_ISSUE ?? '91'
  const current = fingerprint(state)
  const previous = previousFingerprint(issue)
  if (shouldComment(previous, current)) {
    postComment(issue, comment(state, today))
    console.log(`\nPosted to #${issue}: ${current}${previous ? ` (was ${previous})` : ''}`)
  } else {
    console.log(`\nNothing posted (${current}).`)
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main()
