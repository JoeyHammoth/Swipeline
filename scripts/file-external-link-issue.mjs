/**
 * Files one issue when the weekly external-link check finds a target a reader
 * cannot open.
 *
 * A red run is invisible unless someone opens the Actions tab, and the targets
 * themselves are only in a step log. This turns the report the checker wrote into
 * an issue: one open issue at a time, so a later run that finds the same moved
 * page again does not file another, and the text names each target with the pages
 * that link it.
 *
 * Usage:
 *   node scripts/file-external-link-issue.mjs [--dry-run]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

export const ISSUE_TITLE = 'External docs links no longer answer'
export const REPORT = 'test-results/external-links.json'

const MISSING_REPORT = 'the check ended without writing a report; see the job log'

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
    'Fix the link, or add its host to `SKIPPED_HOSTS` in `scripts/check-external-links.mjs` if the host refuses automated requests. Re-run `pnpm docs:links:external` to check.',
  ]
  if (runUrl) lines.push('', `Run: ${runUrl}`)
  return `${lines.join('\n')}\n`
}

/** The open issues that already carry this title, as numbers. */
export function duplicates(issues) {
  return issues.filter((issue) => issue.title === ISSUE_TITLE).map((issue) => issue.number)
}

/** What a run should do, from the issues that are already open. */
export function plan({ issues = [], dryRun = false } = {}) {
  const found = duplicates(issues)
  if (found.length > 0) return { action: 'skip', reason: `#${found[0]} is already open` }
  return { action: 'file', title: ISSUE_TITLE, dryRun }
}

/** The line the run page shows, so a reader finds the issue without the log. */
export function summaryLines(decision, url = null) {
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

function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const hasReport = existsSync(REPORT)
  const report = hasReport ? JSON.parse(readFileSync(REPORT, 'utf8')) : {}
  if (hasReport && report.failures?.length === 0) {
    console.log('Nothing to file: the report holds no failure.')
    recordSummary(['Nothing filed: the report holds no failure.'])
    return
  }
  const body = issueBody(report, { runUrl: runUrl() })

  const decision = plan({ issues: openIssues(), dryRun })
  if (decision.action === 'skip') {
    console.log(`Nothing to file: ${decision.reason}.`)
    recordSummary(summaryLines(decision))
    return
  }
  if (dryRun) {
    console.log(`Would file: ${decision.title}`)
    console.log(body)
    recordSummary(summaryLines(decision))
    return
  }
  const url = gh(['issue', 'create', '--title', decision.title, '--body', body])
  console.log(`Filed ${url}`)
  recordSummary(summaryLines(decision, url))
}

if (
  process.argv[1] &&
  import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href
) {
  main()
}
