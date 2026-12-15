/**
 * Files one issue when the weekly external-link check finds a target a reader
 * cannot open, and closes it when a later run finds every target answering
 * again.
 *
 * A red run is invisible unless someone opens the Actions tab, and the targets
 * themselves are only in a step log. This turns the report the checker wrote into
 * an issue: one open issue at a time, so a later run that finds the same moved
 * page again does not file another, and the text names each target with the pages
 * that link it. The next run that answers everywhere closes the issue, so a
 * fixed link does not leave a stale report open.
 *
 * Usage:
 *   node scripts/file-external-link-issue.mjs [--dry-run]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const ISSUE_TITLE = 'External docs links no longer answer'
export const REPORT = 'test-results/external-links.json'

const MISSING_REPORT = 'the check ended without writing a report; see the job log'

/**
 * What the issue says when the check answers everywhere again. The run that
 * closed it is linked, so a reader can see the evidence without searching.
 */
export function closingComment(runUrl) {
  const lines = ['The weekly external-link check now answers every target again; closing.']
  if (runUrl) lines.push('', `Run: ${runUrl}`)
  return lines.join('\n')
}

/**
 * The body: one line per target a reader would find broken. A run that failed
 * before writing its report still files, because the failure is the news.
 */
export function issueBody(report, { runUrl } = {}) {
  const failures = report?.failures?.length > 0 ? report.failures : [MISSING_REPORT]
  const lines = [
    '`pnpm docs:links:external` asked every external link in the docs and these did not answer:',
    '',
    ...failures.map((failure) => `- ${failure}`),
    '',
    'Fix the link, or add it to the skips in `scripts/check-external-links.mjs`: a host to `SKIPPED_HOSTS` when it refuses automated requests, or a pattern to `SKIPPED_PATTERNS` for a page only a signed-in session can read. A `localhost` link is already skipped as a server the reader starts. Re-run `pnpm docs:links:external` to check.',
  ]
  if (runUrl) lines.push('', `Run: ${runUrl}`)
  return `${lines.join('\n')}\n`
}

/** The open issues that already carry this title, as numbers. */
export function duplicates(issues) {
  return issues.filter((issue) => issue.title === ISSUE_TITLE).map((issue) => issue.number)
}

/**
 * What a run should do, from the report it was handed and the issues already
 * open: close a stale issue when nothing is broken, file once when something is.
 */
export function plan({ issues = [], failures = [], dryRun = false } = {}) {
  const found = duplicates(issues)
  if (failures.length === 0) {
    if (found.length === 0) return { action: 'none' }
    return { action: 'close', numbers: found, dryRun }
  }
  if (found.length > 0) return { action: 'skip', reason: `#${found[0]} is already open` }
  return { action: 'file', title: ISSUE_TITLE, dryRun }
}

/** The line the run page shows, so a reader finds the issue without the log. */
export function summaryLines(decision, url = null) {
  if (decision.action === 'none') {
    return ['Nothing to do: every external link answers and no issue is open.']
  }
  if (decision.action === 'close') {
    const numbers = decision.numbers.map((number) => `#${number}`).join(', ')
    if (decision.dryRun) {
      return [`Dry run: would close ${numbers}: every external link answers again.`]
    }
    return [`Closed ${numbers}: every external link answers again.`]
  }
  if (decision.action === 'skip') return [`Nothing filed: ${decision.reason}.`]
  if (decision.dryRun) return [`Dry run: would file "${decision.title}".`]
  return [`Filed "${decision.title}": ${url}`]
}

/** Append to the run page when the runner provided one. */
export function recordSummary(lines, target = process.env.GITHUB_STEP_SUMMARY) {
  if (!target) return false
  appendFileSync(target, `${lines.join('\n')}\n`)
  return true
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8' }).trim()
}

function openIssues() {
  const raw = gh([
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    '50',
    '--search',
    `"${ISSUE_TITLE}" in:title`,
    '--json',
    'number,title',
  ])
  return JSON.parse(raw)
}

/** This run's page, when the runner names one, so the issue links back to it. */
function runUrl() {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env
  if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_RUN_ID) return undefined
  return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
}

/**
 * One run, with its I/O injected: the CLI wires the report file, `gh` and the
 * step summary, and the tests drive the same paths with a fake. Returns the
 * lines recorded on the run page.
 */
export function main({
  args = process.argv.slice(2),
  reportPath = REPORT,
  listIssues = openIssues,
  exec = gh,
  url = runUrl(),
  record = recordSummary,
  log = console.log,
} = {}) {
  const dryRun = args.includes('--dry-run')
  const hasReport = existsSync(reportPath)
  const report = hasReport ? JSON.parse(readFileSync(reportPath, 'utf8')) : {}
  // A run that dies before writing its report is still news; only a report with
  // no failure closes an earlier issue.
  const failures = hasReport && Array.isArray(report.failures) ? report.failures : [MISSING_REPORT]

  const decision = plan({ issues: listIssues(), failures, dryRun })
  const done = (lines) => {
    record(lines)
    return lines
  }
  if (decision.action === 'none') {
    log('Nothing to do: every external link answers and no issue is open.')
    return done(summaryLines(decision))
  }
  if (decision.action === 'close') {
    const numbers = decision.numbers.map((number) => `#${number}`).join(', ')
    if (dryRun) {
      log(`Would close ${numbers}: every external link answers again.`)
      return done(summaryLines(decision))
    }
    const comment = closingComment(url)
    for (const number of decision.numbers) {
      exec(['issue', 'close', String(number), '--comment', comment])
    }
    log(`Closed ${numbers}: every external link answers again.`)
    return done(summaryLines(decision))
  }
  const body = issueBody(report, { runUrl: url })
  if (decision.action === 'skip') {
    log(`Nothing to file: ${decision.reason}.`)
    return done(summaryLines(decision))
  }
  if (dryRun) {
    log(`Would file: ${decision.title}`)
    log(body)
    return done(summaryLines(decision))
  }
  const filed = exec(['issue', 'create', '--title', decision.title, '--body', body])
  log(`Filed ${filed}`)
  return done(summaryLines(decision, filed))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
