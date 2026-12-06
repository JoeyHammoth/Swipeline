import assert from 'node:assert/strict'
import test from 'node:test'
import { baseLiterals } from './check-docs-specs.mjs'

test('flags a navigation that names the deploy base', () => {
  const source = `await page.goto('/Swipeline/v0/')`
  assert.deepEqual(baseLiterals(source), [{ number: 1, line: "await page.goto('/Swipeline/v0/')" }])
})

test('flags a URL assertion and a template string', () => {
  const source = [
    'await expect(page).toHaveURL(/\\/Swipeline\\/v0\\/$/)',
    'const deep = `/Swipeline/v0/reference/config`',
  ].join('\n')
  assert.equal(baseLiterals(source).length, 1, 'a regex literal is not a string')
  assert.equal(baseLiterals(source)[0].number, 2)
})

test('allows a relative path and a pathname suffix', () => {
  const source = [
    "await page.goto('v0/reference/config')",
    "expect(new URL(page.url()).pathname.endsWith('/v0/')).toBe(true)",
  ].join('\n')
  assert.deepEqual(baseLiterals(source), [])
})

test('allows the base in a comment, where the reason for the rule lives', () => {
  const source = ['// `/Swipeline/assets/` would mean the base was not applied.'].join('\n')
  assert.deepEqual(baseLiterals(source), [])
})

test('reports the line number of each occurrence', () => {
  const source = ['const a = 1', "page.goto('/Swipeline/')", "page.goto('/Swipeline/v0/')"].join(
    '\n',
  )
  assert.deepEqual(
    baseLiterals(source).map(({ number }) => number),
    [2, 3],
  )
})
