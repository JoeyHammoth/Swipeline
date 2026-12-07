import assert from 'node:assert/strict'
import test from 'node:test'
import { driftBody, findDriftIssue, ISSUE_TITLE, runUrl } from './report-values-drift.mjs'

test('builds a body that names the run and the fix', () => {
  const body = driftBody({ url: 'https://github.com/JoeyHammoth/Swipeline/actions/runs/42' })
  assert.match(body, /`pnpm values:check` failed/)
  assert.match(body, /\nRun: https:\/\/github\.com\/JoeyHammoth\/Swipeline\/actions\/runs\/42\n/)
  assert.match(body, /Fix `values\.ts`/)
})

test('leaves the run line out when there is no run page', () => {
  const body = driftBody({ url: '' })
  assert.doesNotMatch(body, /^Run: /m)
  assert.match(body, /`pnpm values:check`/)
})

test('reuses the open issue that carries the title', () => {
  const issues = [
    { number: 7, title: 'Something else entirely' },
    { number: 12, title: ISSUE_TITLE },
  ]
  assert.equal(findDriftIssue(issues)?.number, 12)
})

test('has nothing to reuse when the title is not open', () => {
  assert.equal(findDriftIssue([{ number: 7, title: 'Something else entirely' }]), undefined)
})

test('builds a run page only from all three parts', () => {
  const parts = { server: 'https://github.com', repo: 'JoeyHammoth/Swipeline', id: '42' }
  assert.equal(runUrl(parts), 'https://github.com/JoeyHammoth/Swipeline/actions/runs/42')
  assert.equal(runUrl({ ...parts, id: undefined }), '')
  assert.equal(runUrl({ ...parts, repo: '' }), '')
})

test('keeps the title stable, since it is the match key', () => {
  assert.equal(ISSUE_TITLE, 'Adapter values drifted from their source')
})
