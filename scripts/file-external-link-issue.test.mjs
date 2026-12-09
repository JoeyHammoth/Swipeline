import assert from 'node:assert/strict'
import test from 'node:test'
import {
  duplicates,
  ISSUE_TITLE,
  issueBody,
  plan,
  summaryLines,
} from './file-external-link-issue.mjs'

const open = (number, title = ISSUE_TITLE) => ({ number, title })

test('the body names every target and the pages that link it', () => {
  const body = issueBody({
    failures: [
      'https://example.com/gone answered 404 (linked from /docs/guide.md)',
      'https://example.com/moved could not be reached (TimeoutError: timed out) (linked from /README.md)',
    ],
  })
  assert.match(
    body,
    /^- https:\/\/example\.com\/gone answered 404 \(linked from \/docs\/guide\.md\)$/m,
  )
  assert.match(body, /^- https:\/\/example\.com\/moved could not be reached/m)
  assert.match(body, /SKIPPED_HOSTS/)
})

test('a run that left no report still files, saying why', () => {
  const body = issueBody({})
  assert.match(body, /the check ended without writing a report; see the job log/)
})

test('the body links the run when the runner names one', () => {
  const body = issueBody({ failures: ['x'] }, { runUrl: 'https://github.com/o/r/actions/runs/9' })
  assert.match(body, /Run: https:\/\/github\.com\/o\/r\/actions\/runs\/9/)
})

test('files when no open issue carries the title', () => {
  const decision = plan({ issues: [{ number: 12, title: 'Something else entirely' }] })
  assert.deepEqual(decision, { action: 'file', title: ISSUE_TITLE, dryRun: false })
})

test('skips when the issue is already open, and names it', () => {
  assert.equal(plan({ issues: [open(103)] }).reason, '#103 is already open')
})

test('matches the whole title, not a shared prefix', () => {
  assert.deepEqual(duplicates([{ number: 5, title: `${ISSUE_TITLE} (again)` }]), [])
})

test('the run summary carries the filed issue link', () => {
  const decision = plan({ issues: [] })
  assert.deepEqual(summaryLines(decision, 'https://github.com/o/r/issues/7'), [
    `Filed "${ISSUE_TITLE}": https://github.com/o/r/issues/7`,
  ])
  assert.deepEqual(summaryLines(plan({ issues: [], dryRun: true })), [
    `Dry run: would file "${ISSUE_TITLE}".`,
  ])
  assert.deepEqual(summaryLines(plan({ issues: [open(4)] })), [
    'Nothing filed: #4 is already open.',
  ])
})
