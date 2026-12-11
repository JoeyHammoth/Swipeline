import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  closingComment,
  duplicates,
  ISSUE_TITLE,
  issueBody,
  main,
  plan,
  summaryLines,
} from './file-external-link-issue.mjs'

/** A report file, and its directory, for a run to read. */
function withReport(report, run) {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-issue-'))
  try {
    const path = join(dir, 'report.json')
    writeFileSync(path, JSON.stringify(report))
    return run(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const quiet = () => {}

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

test('main files one issue with the report body and records its link', () => {
  withReport({ failures: ['https://example.com/gone answered 404'] }, (reportPath) => {
    const calls = []
    const recorded = []
    const lines = main({
      reportPath,
      listIssues: () => [],
      exec: (args) => {
        calls.push(args)
        return 'https://github.com/o/r/issues/8'
      },
      url: 'https://github.com/o/r/actions/runs/9',
      log: quiet,
      record: (value) => recorded.push(value),
    })
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].slice(0, 4), ['issue', 'create', '--title', ISSUE_TITLE])
    assert.match(calls[0][5], /https:\/\/example\.com\/gone answered 404/)
    assert.match(calls[0][5], /Run: https:\/\/github\.com\/o\/r\/actions\/runs\/9/)
    assert.deepEqual(lines, [`Filed "${ISSUE_TITLE}": https://github.com/o/r/issues/8`])
    assert.deepEqual(recorded, [lines])
  })
})

test('main closes an open issue with the run link', () => {
  withReport({ failures: [] }, (reportPath) => {
    const calls = []
    const lines = main({
      reportPath,
      listIssues: () => [open(42)],
      exec: (args) => {
        calls.push(args)
        return ''
      },
      url: 'https://github.com/o/r/actions/runs/999',
      log: quiet,
      record: quiet,
    })
    assert.deepEqual(calls, [
      [
        'issue',
        'close',
        '42',
        '--comment',
        closingComment('https://github.com/o/r/actions/runs/999'),
      ],
    ])
    assert.deepEqual(lines, ['Closed #42: every external link answers again.'])
  })
})

test('main skips while the issue is already open, and records why', () => {
  withReport({ failures: ['https://example.com/gone answered 404'] }, (reportPath) => {
    const calls = []
    const recorded = []
    const lines = main({
      reportPath,
      listIssues: () => [open(4)],
      exec: (args) => {
        calls.push(args)
        return ''
      },
      log: quiet,
      record: (value) => recorded.push(value),
    })
    assert.deepEqual(calls, [])
    assert.deepEqual(lines, ['Nothing filed: #4 is already open.'])
    assert.deepEqual(recorded, [lines])
  })
})

test('main does nothing on a green report with no open issue', () => {
  withReport({ failures: [] }, (reportPath) => {
    const calls = []
    const lines = main({
      reportPath,
      listIssues: () => [],
      exec: (args) => {
        calls.push(args)
        return ''
      },
      log: quiet,
      record: quiet,
    })
    assert.deepEqual(calls, [])
    assert.deepEqual(lines, ['Nothing to do: every external link answers and no issue is open.'])
  })
})

test('main files when the check left no report', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-issue-'))
  try {
    const calls = []
    main({
      reportPath: join(dir, 'absent.json'),
      listIssues: () => [],
      exec: (args) => {
        calls.push(args)
        return 'https://github.com/o/r/issues/9'
      },
      log: quiet,
      record: quiet,
    })
    assert.match(calls[0][5], /the check ended without writing a report/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('main leaves a dry run without touching an issue', () => {
  withReport({ failures: [] }, (reportPath) => {
    const calls = []
    const lines = main({
      args: ['--dry-run'],
      reportPath,
      listIssues: () => [open(3)],
      exec: (args) => {
        calls.push(args)
        return ''
      },
      log: quiet,
      record: quiet,
    })
    assert.deepEqual(calls, [])
    assert.deepEqual(lines, ['Dry run: would close #3: every external link answers again.'])
  })
})

test('main files nothing on a dry run with failures, and says what it would file', () => {
  withReport({ failures: ['https://example.com/gone answered 404'] }, (reportPath) => {
    const calls = []
    const recorded = []
    const lines = main({
      args: ['--dry-run'],
      reportPath,
      listIssues: () => [],
      exec: (args) => {
        calls.push(args)
        return ''
      },
      log: quiet,
      record: (value) => recorded.push(value),
    })
    assert.deepEqual(calls, [])
    assert.deepEqual(lines, [`Dry run: would file "${ISSUE_TITLE}".`])
    assert.deepEqual(recorded, [lines])
  })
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
