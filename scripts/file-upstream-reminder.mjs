/**
 * Files the reminder that the VitePress patch has become dead weight.
 *
 * This lived as inline shell in the weekly workflow, which meant the one part of
 * the upstream check that writes to the issue tracker was also the part nothing
 * could exercise without waiting for VitePress to fix the markup. Extracting it
 * makes the duplicate rule testable and gives every run a `--dry-run` that reports
 * what it would do and touches nothing.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

export const REMINDER_TITLE = 'VitePress fixed the search markup: drop the patch'

const DEFAULT_BODY = `The latest VitePress release produces no WCAG A/AA violation in the search dialog,
the search button or a sidebar group, so the patch those corrections live in is no
longer needed.

- bump the pinned version in \`pnpm-workspace.yaml\`
- delete \`patches/vitepress@<version>.patch\` and its \`patchedDependencies\` entry
- drop the guard that asserts the corrections are installed
- keep the weekly check: it now asks whether this recurs

See \`docs/operations/upstream-vitepress-pr.md\`.`

/** The open issues that already carry the reminder, as numbers. */
export function duplicates(issues) {
  return issues.filter((issue) => issue.title === REMINDER_TITLE).map((issue) => issue.number)
}

/** What a run should do, from the issues that are already open. */
export function plan({ issues = [], dryRun = false } = {}) {
  const found = duplicates(issues)
  if (found.length > 0) {
    return { action: 'skip', reason: `#${found[0]} is already open` }
  }
  return { action: 'file', title: REMINDER_TITLE, dryRun }
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8' }).trim()
}

/** Open issues whose title mentions the reminder, so an exact match can be made. */
function openIssues() {
  const raw = gh([
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    '50',
    '--search',
    `"${REMINDER_TITLE}" in:title`,
    '--json',
    'number,title',
  ])
  return JSON.parse(raw)
}

function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const at = args.indexOf('--body-file')
  const body = at === -1 ? DEFAULT_BODY : readFileSync(args[at + 1], 'utf8')

  const decision = plan({ issues: openIssues(), dryRun })
  if (decision.action === 'skip') {
    console.log(`Nothing to file: ${decision.reason}.`)
    return
  }
  if (dryRun) {
    console.log(`Would file: ${decision.title}`)
    console.log(body.split('\n')[0])
    return
  }
  const url = gh(['issue', 'create', '--title', decision.title, '--body', body])
  console.log(`Filed ${url}`)
}

if (
  process.argv[1] &&
  import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href
) {
  main()
}
