import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  duplicates,
  plan,
  REMINDER_TITLE,
  recordSummary,
  summaryLines,
} from './file-upstream-reminder.mjs'

const open = (number, title = REMINDER_TITLE) => ({ number, title })

test('files when no open issue carries the reminder', () => {
  const decision = plan({ issues: [{ number: 12, title: 'Something else entirely' }] })
  assert.deepEqual(decision, { action: 'file', title: REMINDER_TITLE, dryRun: false })
})

test('skips when the reminder is already open, and names it', () => {
  const decision = plan({ issues: [open(98)] })
  assert.equal(decision.action, 'skip')
  assert.equal(decision.reason, '#98 is already open')
})

test('matches the whole title, not a shared prefix', () => {
  const nearMiss = { number: 5, title: `${REMINDER_TITLE} (again)` }
  assert.deepEqual(duplicates([nearMiss]), [])
  assert.equal(plan({ issues: [nearMiss] }).action, 'file')
})

test('reports every duplicate, so a stray pair is visible', () => {
  assert.deepEqual(duplicates([open(3), open(9), { number: 4, title: 'unrelated' }]), [3, 9])
  assert.equal(plan({ issues: [open(3), open(9)] }).reason, '#3 is already open')
})

test('the run summary carries the filed issue link', () => {
  const decision = plan({ issues: [] })
  assert.deepEqual(summaryLines(decision, 'https://github.com/o/r/issues/7'), [
    `Filed "${REMINDER_TITLE}": https://github.com/o/r/issues/7`,
  ])
  assert.deepEqual(summaryLines(plan({ issues: [], dryRun: true })), [
    `Dry run: would file "${REMINDER_TITLE}".`,
  ])
  assert.deepEqual(summaryLines(plan({ issues: [open(4)] })), [
    'Nothing filed: #4 is already open.',
  ])
})

test('a run without a summary file writes nothing and says so', () => {
  // `null`, not `undefined`: an omitted argument falls back to the environment,
  // and the runner sets GITHUB_STEP_SUMMARY, so only an explicit null means "none".
  assert.equal(recordSummary(['anything'], null), false)
  assert.equal(recordSummary([], ''), false)
})

test('a run with a summary file appends one line per call', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reminder-summary-'))
  const target = join(dir, 'summary.md')
  try {
    assert.equal(recordSummary(summaryLines(plan({ issues: [open(11)] })), target), true)
    assert.equal(recordSummary(['second'], target), true)
    assert.equal(readFileSync(target, 'utf8'), 'Nothing filed: #11 is already open.\nsecond\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a dry run keeps the decision but never asks to write', () => {
  const decision = plan({ issues: [], dryRun: true })
  assert.equal(decision.action, 'file')
  assert.equal(decision.dryRun, true)
  assert.equal(plan({ dryRun: true, issues: [open(1)] }).action, 'skip')
})
