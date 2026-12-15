import assert from 'node:assert/strict'
import test from 'node:test'
import {
  alreadyCommented,
  blocksTypeScript7,
  bundleSource,
  comment,
  inspect,
  latestRelease,
  MARKER,
  plan,
  REGISTRY,
  sourceUrl,
} from './check-svelte2tsx-ts7.mjs'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function textResponse(body, status = 200) {
  return new Response(body, { status, headers: { 'content-type': 'text/javascript' } })
}

test('detects the TypeScript 7 guard in a published bundle', () => {
  assert.equal(blocksTypeScript7('function throwIfTypeScript7(ts){ throw new Error("no") }'), true)
  assert.equal(blocksTypeScript7('emitDts is not compatible with TypeScript 7.0.2'), true)
  assert.equal(blocksTypeScript7('export function emitDts() {}'), false)
})

test('asks the npm registry for the latest release', async () => {
  const calls = []
  const version = await latestRelease(async (url) => {
    calls.push(String(url))
    return jsonResponse({ version: '0.7.66' })
  })
  assert.equal(version, '0.7.66')
  assert.deepEqual(calls, [REGISTRY])
})

test('reads the versioned bundle from unpkg', async () => {
  const calls = []
  const source = await bundleSource('0.7.66', async (url) => {
    calls.push(String(url))
    return textResponse('export const ok = true')
  })
  assert.equal(source, 'export const ok = true')
  assert.deepEqual(calls, [sourceUrl('0.7.66')])
})

test('inspect reports blocked and unblocked bundles', async () => {
  const fake = (bundle) => async (url) =>
    String(url) === REGISTRY ? jsonResponse({ version: '0.7.66' }) : textResponse(bundle)
  assert.deepEqual(await inspect({ fetchImpl: fake('throwIfTypeScript7()') }), {
    version: '0.7.66',
    blocked: true,
  })
  assert.deepEqual(await inspect({ fetchImpl: fake('export const ok = true') }), {
    version: '0.7.66',
    blocked: false,
  })
})

test('builds the one-time issue comment and recognises it', () => {
  const body = comment('0.7.66')
  assert.ok(body.startsWith(MARKER))
  assert.match(body, /svelte2tsx 0\.7\.66 accepts TypeScript 7/)
  assert.match(body, /issues\/94/)
  assert.equal(alreadyCommented(['other', body]), true)
  assert.equal(alreadyCommented(['other']), false)
})

test('plan stays silent while blocked and comments once when clear', () => {
  assert.equal(plan({ version: '0.7.65', blocked: true, commented: false }).action, 'blocked')
  assert.equal(plan({ version: '0.7.66', blocked: false, commented: true }).action, 'skip')
  assert.equal(
    plan({ version: '0.7.66', blocked: false, commented: false, dryRun: true }).action,
    'dry-run',
  )
  assert.equal(plan({ version: '0.7.66', blocked: false, commented: false }).action, 'comment')
})

test('fails clearly when the registry answer is not a version', async () => {
  await assert.rejects(
    latestRelease(async () => jsonResponse({}, 200)),
    /no svelte2tsx version/,
  )
})
