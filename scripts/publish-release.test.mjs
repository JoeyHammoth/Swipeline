import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isRateLimit, publishWithRetry } from './publish-release.mjs'

test('isRateLimit recognises the npm and pnpm rate-limit messages', () => {
  assert.equal(isRateLimit('status 429 Too Many Requests'), true)
  assert.equal(isRateLimit('rate limited exceeded'), true)
  assert.equal(isRateLimit('E403 Forbidden'), false)
})

test('a rate-limited publish is retried until it succeeds', async () => {
  let calls = 0
  const waits = []
  const status = await publishWithRetry({
    run: () => {
      calls += 1
      return calls === 1
        ? {
            status: 1,
            output:
              'Failed to publish package (status 429 Too Many Requests): rate limited exceeded',
          }
        : { status: 0, output: '' }
    },
    wait: (ms) => {
      waits.push(ms)
    },
    delays: [1000, 2000],
    log: { warn() {} },
  })

  assert.equal(status, 0)
  assert.equal(calls, 2)
  assert.deepEqual(waits, [1000])
})

test('a publish that is not rate-limited stops at once', async () => {
  let calls = 0
  const status = await publishWithRetry({
    run: () => {
      calls += 1
      return { status: 2, output: 'E403 Forbidden' }
    },
    wait: () => {
      throw new Error('should not wait')
    },
    delays: [1000],
    log: { warn() {} },
  })

  assert.equal(status, 2)
  assert.equal(calls, 1)
})

test('the publish stops after the retry schedule is spent', async () => {
  let calls = 0
  const status = await publishWithRetry({
    run: () => {
      calls += 1
      return { status: 1, output: '429 Too Many Requests' }
    },
    wait: async () => {},
    delays: [1, 2],
    log: { warn() {} },
  })

  assert.equal(status, 1)
  assert.equal(calls, 3)
})
