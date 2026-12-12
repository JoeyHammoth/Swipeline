import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  archiveBase,
  archiveLabel,
  archiveRef,
  documentedPages,
  latestV0Tag,
  pageHeadings,
  tagParts,
  UNRELEASED_LABEL,
} from './docs-archive.mjs'

const workflow = (name) =>
  readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')

test('reads the numeric parts of a v0 tag', () => {
  assert.deepEqual(tagParts('v0.4.1'), [0, 4, 1, 0])
  assert.deepEqual(tagParts('v0.10'), [0, 10, 0, 0])
  assert.equal(tagParts('v1.0.0'), null)
  assert.equal(tagParts('0.4.1'), null)
  assert.equal(tagParts('v0.x'), null)
})

test('picks the newest v0 tag by number, not by string order', () => {
  assert.equal(latestV0Tag(['v0.4.1', 'v0.10.0', 'v0.9.9']), 'v0.10.0')
  assert.equal(latestV0Tag(['v0.4.1', 'v1.0.0', 'v2.1.0']), 'v0.4.1')
  assert.equal(latestV0Tag(['v1.0.0']), null)
  assert.equal(latestV0Tag([]), null)
})

test('keeps tags trimmed and ignores blank lines from git', () => {
  assert.equal(latestV0Tag(['', ' v0.5.0 ', '\n']), 'v0.5.0')
})

test('archives a tag when there is one, the working tree only on request', () => {
  assert.equal(archiveRef(['v0.4.1', 'v0.10.0'], undefined, false), 'v0.10.0')
  assert.equal(archiveRef([], undefined, false), null)
  assert.equal(archiveRef([''], undefined, false), null)
  assert.equal(archiveRef([], undefined, true), 'HEAD')
  assert.equal(archiveRef(['v0.4.1'], undefined, true), 'v0.4.1')
  assert.equal(archiveRef(['v0.4.1'], 'abc123', false), 'abc123')
  assert.equal(archiveRef(['v0.4.1'], '  ', true), 'v0.4.1')
})

test('a tag build is labelled with its tag, a HEAD snapshot with the placeholder', () => {
  assert.equal(archiveLabel('v0.9.9', undefined), 'v0.9.9')
  assert.equal(archiveLabel('HEAD', undefined), UNRELEASED_LABEL)
  assert.equal(archiveLabel('HEAD', '  '), UNRELEASED_LABEL)
  assert.equal(archiveLabel('HEAD', 'hand-made'), 'hand-made')
  assert.equal(archiveLabel('v0.9.9', ' hand-made '), 'hand-made')
})

// The archive is built from a tag only during a deploy, and a checkout that does
// not fetch tags makes it silently fall back to nothing. The browser suite passes
// --fallback-head, so its own green run cannot notice that.
test('workflows that build the archive fetch tags and full history', () => {
  for (const name of ['docs.yml', 'docs-site.yml']) {
    assert.match(workflow(name), /fetch-depth: 0/, `${name} must fetch tags for the archive`)
  }
})

test('the deploy archives a tag, never the working tree', () => {
  const deploy = workflow('docs.yml')
  assert.match(deploy, /pnpm docs:archive/)
  assert.doesNotMatch(deploy, /--fallback-head/)
})

test('lists the page each markdown file in the docs tree builds', () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-docs-'))
  try {
    for (const dir of ['reference', '.vitepress', 'public/brand', 'wiki']) {
      mkdirSync(join(root, dir), { recursive: true })
    }
    const files = {
      'index.md': '# Swipeline\n\n## Status\n',
      'reference/config.md': '# Config\n\n## Usage\n',
      'reference/index.md': '',
      '.vitepress/config.md': '# Not a page\n',
      'public/brand/ATTRIBUTION.md': '',
      // The wiki source is published to its own repository and excluded from
      // the site by `srcExclude`, so it is not a page the build emits.
      'wiki/Home.md': '# Wiki home\n',
    }
    for (const [file, content] of Object.entries(files)) {
      writeFileSync(join(root, file), content)
    }
    // `index.md` is the site root, a nested `index.md` is a directory page, and a
    // markdown file under `public/` is copied verbatim *and* built as a page, so
    // all three are pages a reader can open. Each entry carries the title and
    // headings the checker compares with the built HTML.
    assert.deepEqual(documentedPages(root), [
      {
        page: 'index.html',
        title: 'Swipeline',
        headings: [
          { level: 1, text: 'Swipeline' },
          { level: 2, text: 'Status' },
        ],
      },
      { page: 'public/brand/ATTRIBUTION.html', title: null, headings: [] },
      {
        page: 'reference/config.html',
        title: 'Config',
        headings: [
          { level: 1, text: 'Config' },
          { level: 2, text: 'Usage' },
        ],
      },
      { page: 'reference/index.html', title: null, headings: [] },
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('reads a page title and its headings from the markdown', () => {
  assert.deepEqual(
    pageHeadings('# Config\n\nIntro.\n\n## Usage\n\n### `pnpm e2e` and [docs](/docs)\n'),
    {
      title: 'Config',
      headings: [
        { level: 1, text: 'Config' },
        { level: 2, text: 'Usage' },
        { level: 3, text: 'pnpm e2e and docs' },
      ],
    },
  )
})

test('skips the frontmatter, fenced code and a heading id', () => {
  const markdown =
    '---\ntitle: Home\nlayout: home\n---\n\n# Home {#top}\n\n```ts\n# not a heading\n```\n\n## After\n'
  assert.deepEqual(pageHeadings(markdown), {
    title: 'Home',
    headings: [
      { level: 1, text: 'Home' },
      { level: 2, text: 'After' },
    ],
  })
})

test('leaves a page with no level-one heading without a title', () => {
  assert.deepEqual(pageHeadings('## Only a section\n'), {
    title: null,
    headings: [{ level: 2, text: 'Only a section' }],
  })
})

test('keeps a hash that is part of a heading word', () => {
  assert.equal(pageHeadings('## C# and F#\n').headings[0]?.text, 'C# and F#')
})

test('appends v0 to a project-pages base', () => {
  assert.equal(archiveBase('/Swipeline/'), '/Swipeline/v0/')
  assert.equal(archiveBase('/Swipeline'), '/Swipeline/v0/')
  assert.equal(archiveBase('/'), '/v0/')
})
