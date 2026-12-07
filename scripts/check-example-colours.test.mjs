import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cardRules, checkExampleColours, rawColours } from './check-example-colours.mjs'

const ROOT = new URL('..', import.meta.url).pathname

test('a token fallback is not a finding, a bare hex is', () => {
  const css = '.a { color: var(--swl-color-muted, #4b5563); }\n.b { color: #c9c4ff; }'
  const findings = rawColours(css)
  assert.deepEqual(
    findings.map((finding) => finding.hex),
    ['#c9c4ff'],
  )
  assert.equal(findings[0].line, 1)
  assert.equal(findings[0].property, 'color')
})

test('card rules are scoped to the card root class', () => {
  const css = [
    '.intro__body { color: #a5a0c8; }',
    '.book__author { color: #c9c4ff; }',
    '.book__tags li { background: #2a2a4a; }',
    '.booking { color: #ffffff; }',
  ].join('\n')
  assert.deepEqual(
    cardRules(css, 'book').map((rule) => rule.selector),
    ['.book__author', '.book__tags li'],
  )
})

test('an example outside the root map fails instead of being skipped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-colours-'))
  try {
    mkdirSync(join(dir, 'examples', 'new-html', 'src'), { recursive: true })
    writeFileSync(join(dir, 'examples', 'new-html', 'src', 'main.ts'), 'export {}\n')

    const { problems } = checkExampleColours(dir, {})
    assert.match(problems[0], /new-html: add its card root class to CARD_ROOTS/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a bare colour in a card template is reported with its line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-colours-'))
  try {
    mkdirSync(join(dir, 'examples', 'new-html', 'src'), { recursive: true })
    writeFileSync(
      join(dir, 'examples', 'new-html', 'src', 'main.ts'),
      'const CARD_STYLES = `\n  .item__type { color: #c9c4ff; }\n`\n',
    )

    const { problems } = checkExampleColours(dir, { 'new-html': 'item' })
    assert.deepEqual(problems, [
      'examples/new-html/src/main.ts:2: color uses #c9c4ff outside var(--swl-color-…)',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a card root with no styles fails rather than passing quietly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swipeline-colours-'))
  try {
    mkdirSync(join(dir, 'examples', 'new-html', 'src'), { recursive: true })
    writeFileSync(join(dir, 'examples', 'new-html', 'src', 'main.ts'), 'export {}\n')

    const { problems } = checkExampleColours(dir, { 'new-html': 'item' })
    assert.match(problems[0], /no card styles for \.item/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every example in this repository is covered and clean', () => {
  assert.deepEqual(checkExampleColours(ROOT).problems, [])
})
