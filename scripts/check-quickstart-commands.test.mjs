import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { commands, quickstartProblems } from './check-quickstart-commands.mjs'

const PAGE = `# Quickstart

\`\`\`bash
corepack enable
pnpm install
pnpm build
pnpm --filter ./examples/books dev
\`\`\`
`

function workspace(page = PAGE) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-quickstart-'))
  const files = {
    'docs/getting-started/quickstart.md': page,
    'package.json': JSON.stringify({ scripts: { build: 'x', test: 'y' } }),
    'examples/books/package.json': JSON.stringify({ scripts: { dev: 'x' } }),
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}

function check(page) {
  const root = workspace(page)
  try {
    return quickstartProblems(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('accepts commands whose scripts exist in the manifest they run against', () => {
  assert.deepEqual(check(PAGE), [])
})

test('reads only script invocations, not package-manager builtins', () => {
  assert.deepEqual(commands(PAGE), [
    { filter: undefined, script: 'build' },
    { filter: './examples/books', script: 'dev' },
  ])
})

test('flags a root script the quickstart names but the manifest does not define', () => {
  assert.deepEqual(check(PAGE.replace('pnpm build', 'pnpm bulid')), [
    'docs/getting-started/quickstart.md: package.json has no "bulid" script, so `pnpm bulid` fails',
  ])
})

test('flags a filtered command whose package does not define the script', () => {
  assert.deepEqual(check(PAGE.replace('dev', 'serve')), [
    'docs/getting-started/quickstart.md: examples/books/package.json has no "serve" script, so `pnpm --filter ./examples/books serve` fails',
  ])
})

test('flags a filter path with no manifest', () => {
  assert.deepEqual(check(PAGE.replace('./examples/books', './examples/gone')), [
    'docs/getting-started/quickstart.md: no manifest at examples/gone/package.json for `pnpm --filter ./examples/gone dev`',
  ])
})
