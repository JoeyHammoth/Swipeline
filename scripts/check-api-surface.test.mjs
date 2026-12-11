import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { numberWord, surfaceProblems } from './check-api-surface.mjs'

function workspace(packages, page) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-surface-'))
  for (const [name, dir] of Object.entries(packages)) {
    mkdirSync(join(root, 'packages', dir, 'src'), { recursive: true })
    writeFileSync(
      join(root, 'packages', dir, 'package.json'),
      JSON.stringify({ name, version: '0.0.0' }),
    )
    writeFileSync(
      join(root, 'packages', dir, 'src/index.ts'),
      'export const thing = 1\nexport interface Shape { a: 1 }\n',
    )
  }
  mkdirSync(join(root, 'docs/reference'), { recursive: true })
  writeFileSync(join(root, 'docs/reference/api-surface.md'), page)
  return root
}

const twoPackages = {
  '@swipeline/alpha': 'alpha',
  '@swipeline/beta': 'beta',
}

const page = (rows, counts = 'Two packages, 4 exports.') => `# Surface

Intro.

## Classification

${counts}

| Package | Default | Exceptions |
|---|---|---|
${rows.join('\n')}

## What the review changed

Nothing.
`

const rows = ['| `@swipeline/alpha` | contract | — |', '| `@swipeline/beta` | supported | — |']

function check(built) {
  try {
    return surfaceProblems(built)
  } finally {
    rmSync(built, { recursive: true, force: true })
  }
}

test('accepts a table that covers every package and the right counts', () => {
  assert.deepEqual(check(workspace(twoPackages, page(rows))), [])
})

test('flags a package with no row, which is how it shipped unclassified', () => {
  const problems = check(workspace(twoPackages, page([rows[0]])))
  assert.equal(problems.length, 1)
  assert.match(problems[0], /@swipeline\/beta: no row/)
})

test('flags a row for a package that no longer exists', () => {
  const problems = check(
    workspace(twoPackages, page([...rows, '| `@swipeline/gone` | supported | — |'])),
  )
  assert.match(problems[0], /gone: has a row but is not a workspace package/)
})

test('accepts an exception the package actually exports', () => {
  const problems = check(
    workspace(
      twoPackages,
      page(['| `@swipeline/alpha` | contract | `Shape`: supported |', rows[1]]),
    ),
  )
  assert.deepEqual(problems, [])
})

test('flags an exception symbol the reference does not list', () => {
  const problems = check(
    workspace(
      twoPackages,
      page(['| `@swipeline/alpha` | contract | `Ghost`: supported |', rows[1]]),
    ),
  )
  assert.deepEqual(problems, [
    '@swipeline/alpha: exception `Ghost` is not a symbol in the generated reference',
  ])
})

test('flags an exception cell it cannot read', () => {
  const problems = check(
    workspace(
      twoPackages,
      page(['| `@swipeline/alpha` | contract | `Shape` supported |', rows[1]]),
    ),
  )
  assert.match(problems[0], /cannot read the exception cell/)
})

test('flags a default level the page itself does not define', () => {
  const problems = check(
    workspace(twoPackages, page(['| `@swipeline/alpha` | maybe | — |', rows[1]])),
  )
  assert.deepEqual(problems, [
    '@swipeline/alpha: default level "maybe" is not contract, supported, internal or decision',
  ])
})

test('flags a duplicate row', () => {
  const problems = check(workspace(twoPackages, page([...rows, rows[1]])))
  assert.deepEqual(problems, ['@swipeline/beta: listed twice in the table'])
})

test('flags a count that disagrees with the tree, in words or digits', () => {
  const words = check(workspace(twoPackages, page(rows, 'Three packages, 4 exports.')))
  assert.match(words[0], /page says "Three" packages, the workspace has 2/)

  const digits = check(workspace(twoPackages, page(rows, 'Two packages, 5 exports.')))
  assert.match(digits[0], /page says 5 exports, the reference has 4/)

  const withExtraClaim = page(rows).replace('Nothing.', 'The result: 3 exports, one level each.')
  const elsewhere = check(workspace(twoPackages, withExtraClaim))
  assert.match(elsewhere[0], /page says 3 exports elsewhere/)
})

test('flags a page it cannot read rather than passing silently', () => {
  const problems = check(workspace(twoPackages, '# Surface\n\nNo table here.\n'))
  assert.match(problems[0], /cannot find the classification table/)
})

test('spells small numbers the way the page does', () => {
  assert.equal(numberWord(1), 'one')
  assert.equal(numberWord(11), 'eleven')
  assert.equal(numberWord(20), 'twenty')
  assert.equal(numberWord(31), 'thirty-one')
  assert.equal(numberWord(99), 'ninety-nine')
})
