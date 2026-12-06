import assert from 'node:assert/strict'
import test from 'node:test'
import { copies, SINGLE_INSTANCE } from './check-dependency-copies.mjs'

const project = (name, deps = {}, devDeps = {}) => ({
  name,
  dependencies: deps,
  devDependencies: devDeps,
})
const entry = (version) => ({ from: 'x', version })

test('passes when every project resolves the same version', () => {
  const tree = [
    project('root', {}, { svelte: entry('5.60.2'), vite: entry('8.4.1') }),
    project('binding', {}, { svelte: entry('5.60.2') }),
    project('example', { svelte: entry('5.60.2') }, { vite: entry('8.4.1') }),
  ]

  const { duplicates, checked } = copies(tree)

  assert.deepEqual(duplicates, [])
  assert.equal(checked, 5)
})

test('names each version and the projects that resolve it', () => {
  const tree = [
    project('root', {}, { svelte: entry('5.60.2') }),
    project('example', { svelte: entry('5.59.2') }),
  ]

  const { duplicates } = copies(tree)

  assert.deepEqual(duplicates, [
    {
      name: 'svelte',
      versions: [
        { version: '5.59.2', projects: ['example'] },
        { version: '5.60.2', projects: ['root'] },
      ],
    },
  ])
})

test('ignores names that are not watched and projects without the dependency', () => {
  const tree = [
    project('root', {}, { vue: entry('3.5.0') }),
    project('other', {}, { vite: entry('8.4.1') }),
    project('empty'),
  ]

  const { duplicates, checked } = copies(tree)

  assert.deepEqual(duplicates, [])
  assert.equal(checked, 1, 'only the watched dependency counts')
})

test('watches the frameworks that fail when duplicated', () => {
  assert.deepEqual([...SINGLE_INSTANCE].sort(), ['react', 'react-dom', 'svelte', 'vite'])
})

test('reports a react split by package', () => {
  const tree = [
    project('root', {}, { react: entry('19.3.1') }),
    project('example', { react: entry('18.3.1') }),
  ]

  assert.deepEqual(
    copies(tree).duplicates.map((entry) => entry.name),
    ['react'],
  )
})
