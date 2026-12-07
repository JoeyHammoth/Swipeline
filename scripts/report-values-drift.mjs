/**
 * Files a drifted value list where a person will see it.
 *
 * `pnpm values:check` fails when arXiv or TheMealDB stops offering a value an
 * adapter publishes, and a red scheduled run is easy to miss. This owns one
 * issue for that: it opens it the first time and comments on it after that, so a
 * week that keeps failing adds a note rather than a second issue.
 *
 * Usage: node scripts/report-values-drift.mjs
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** The title this check owns; it is also what makes a second run idempotent. */
export const ISSUE_TITLE = 'Adapter values drifted from their source'

/** The run page the issue points at, or '' outside Actions. */
export function runUrl({ server, repo, id } = {}) {
  return server && repo && id ? `${server}/${repo}/actions/runs/${id}` : ''
}

/** The issue body: what failed, where the log is, and what fixes it. */
export function driftBody({ url }) {
  const lines = [
    '`pnpm values:check` failed on the weekly run, so a value one of the adapters',
    'publishes is no longer what its source offers. A reader who sends a value the',
    'picker still lists gets a 400 naming the values the route accepts.',
    '',
  ]
  if (url !== '') lines.push(`Run: ${url}`, '')
  lines.push(
    '- The log names the list that drifted and the entries that moved.',
    '- Fix `values.ts` in the adapter; a curated list moves with its source.',
    '- Close this issue once the next weekly run is green.',
  )
  return lines.join('\n')
}

/** The open issue this check filed before, if there is one. */
export function findDriftIssue(issues) {
  return issues.find((issue) => issue.title === ISSUE_TITLE)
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

function openIssues() {
  const raw = gh([
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    '100',
    '--json',
    'number,title',
    '--repo',
    repository(),
  ])
  return JSON.parse(raw)
}

function main() {
  const url = runUrl({
    server: 'https://github.com',
    repo: repository(),
    id: process.env.GITHUB_RUN_ID,
  })
  const body = driftBody({ url })
  console.log(body)

  const existing = findDriftIssue(openIssues())
  if (existing) {
    gh(
      ['issue', 'comment', String(existing.number), '--repo', repository(), '--body-file', '-'],
      body,
    )
    console.log(`\nCommented on #${existing.number}: ${ISSUE_TITLE}`)
    return
  }

  gh(['issue', 'create', '--repo', repository(), '--title', ISSUE_TITLE, '--body-file', '-'], body)
  console.log(`\nOpened: ${ISSUE_TITLE}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
