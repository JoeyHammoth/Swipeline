import assert from 'node:assert/strict'
import test from 'node:test'
import {
  closingComment,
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
  const decision = plan({
    issues: [{ number: 12, title: 'Something else entirely' }],
    failures: ['x'],
  })
  assert.deepEqual(decision, { action: 'file', title: ISSUE_TITLE, dryRun: false })
})

test('skips when the issue is already open, and names it', () => {
  assert.equal(plan({ issues: [open(103)], failures: ['x'] }).reason, '#103 is already open')
})

test('closes the issue when every target answers again', () => {
  assert.deepEqual(plan({ issues: [open(103)], failures: [] }), {
    action: 'close',
    numbers: [103],
    dryRun: false,
  })
})

test('does nothing when every target answers and no issue is open', () => {
  assert.deepEqual(plan({ issues: [], failures: [] }), { action: 'none' })
})

test('matches the whole title, not a shared prefix', () => {
  assert.deepEqual(duplicates([{ number: 5, title: `${ISSUE_TITLE} (again)` }]), [])
})

test('the run summary carries the filed issue link', () => {
  const decision = plan({ issues: [], failures: ['x'] })
  assert.deepEqual(summaryLines(decision, 'https://github.com/o/r/issues/7'), [
    `Filed "${ISSUE_TITLE}": https://github.com/o/r/issues/7`,
  ])
  assert.deepEqual(summaryLines(plan({ issues: [], failures: ['x'], dryRun: true })), [
    `Dry run: would file "${ISSUE_TITLE}".`,
  ])
  assert.deepEqual(summaryLines(plan({ issues: [open(4)], failures: ['x'] })), [
    'Nothing filed: #4 is already open.',
  ])
})

test('the closing comment names the run that answered everywhere', () => {
  assert.match(
    closingComment('https://github.com/o/r/actions/runs/9'),
    /Run: https:\/\/github\.com\/o\/r\/actions\/runs\/9$/,
  )
  assert.equal(
    closingComment(undefined),
    'The weekly external-link check now answers every target again; closing.',
  )
})

test('the run summary says which issues a green run closed', () => {
  const decision = plan({ issues: [open(3), open(9)], failures: [] })
  assert.deepEqual(summaryLines(decision), ['Closed #3, #9: every external link answers again.'])
  assert.deepEqual(summaryLines({ ...decision, dryRun: true }), [
    'Dry run: would close #3, #9: every external link answers again.',
  ])
  assert.deepEqual(summaryLines({ action: 'none' }), [
    'Nothing to do: every external link answers and no issue is open.',
  ])
})
