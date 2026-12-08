import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  archivePages,
  archiveTarget,
  checkArchive,
  localFragments,
  pageAnchors,
  pageProblems,
  rootUrls,
} from './check-archive.mjs'
import { pageTextDigest } from './docs-archive.mjs'

const BASE = '/Swipeline/v0/'
const SITE_ROOT = '/Swipeline/'

function page({ banner = true, label = 'v0.4.1', extra = '' } = {}) {
  return [
    '<!doctype html><html><head>',
    '<title>Config | Swipeline</title>',
    '</head><body>',
    banner
      ? `<div class="version-banner" role="note">Archived docs for <strong>${label}</strong>. <a href="${SITE_ROOT}" target="_top">Read the current docs</a>.</div>`
      : '',
    '<h1>Config</h1>',
    extra,
    '</body></html>',
  ].join('\n')
}

function write(root, path, content) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

/**
 * One page entry as `docs:archive` writes it: the page, the title its `#` heading
 * gives it, its headings in order, and the text its build wrote. The digest comes
 * from the built HTML, so an entry matches the page it was taken from by
 * construction and a test only overrides what it means to disagree about.
 */
const DEFAULT_PAGE = page()

function pageEntry(
  path,
  html = DEFAULT_PAGE,
  { title = 'Config', headings = [{ level: 1, text: 'Config' }] } = {},
) {
  return { page: path, title, headings, text: pageTextDigest(html) }
}

/** The page list for a fixture copy, one entry per built page but the 404. */
function pageEntries(pages) {
  return Object.keys(pages)
    .filter((path) => path.endsWith('.html') && path !== '404.html')
    .map((path) => pageEntry(path, pages[path]))
}

/**
 * A throwaway built archive. `manifest` is the page list the archive build writes;
 * by default it names the pages in the fixture, so a test only spells it out when
 * the disagreement between the markdown and the copy is the thing under test.
 */
function fixture(
  pages = { 'index.html': page(), 'reference/config.html': page() },
  manifest = pageEntries(pages),
) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  for (const [path, html] of Object.entries(pages)) write(root, path, html)
  write(root, '.archive.json', JSON.stringify({ ref: 'v0.4.1', label: 'v0.4.1', pages: manifest }))
  return root
}

function withFixture(run, pages, manifest) {
  const root = fixture(pages, manifest)
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('reads the pages of an archive in a stable order', () => {
  withFixture((root) => {
    assert.deepEqual(
      archivePages(root).map((path) => path.slice(root.length + 1)),
      ['index.html', 'reference/config.html'],
    )
  })
})

test('collects only root-absolute URLs', () => {
  const html =
    '<link href="/Swipeline/v0/assets/a.css"><img src="https://cdn.example/a.png"><a href="#top">x</a><script src="//example/b.js"></script>'
  assert.deepEqual(rootUrls(html), ['/Swipeline/v0/assets/a.css'])
})

test('resolves a link to the file inside the archive it names', () => {
  assert.equal(archiveTarget('/Swipeline/v0/', BASE), 'index.html')
  assert.equal(archiveTarget('/Swipeline/v0/adapters/', BASE), 'adapters/index.html')
  assert.equal(archiveTarget('/Swipeline/v0/reference/config', BASE), 'reference/config.html')
  assert.equal(
    archiveTarget('/Swipeline/v0/reference/config.html#usage', BASE),
    'reference/config.html',
  )
  assert.equal(archiveTarget('/Swipeline/v0/assets/style.css?v=1', BASE), 'assets/style.css')
  // A version is a page name, not a file extension.
  assert.equal(archiveTarget('/Swipeline/v0/releases/0.4.1', BASE), 'releases/0.4.1.html')
  assert.equal(archiveTarget('/Swipeline/reference/config', BASE), null)
})

test('accepts a page that carries the banner and stays inside the archive', () => {
  assert.deepEqual(pageProblems(page(), { base: BASE, siteRoot: SITE_ROOT }), [])
})

test('fails a page with no banner', () => {
  assert.deepEqual(pageProblems(page({ banner: false }), { base: BASE, siteRoot: SITE_ROOT }), [
    'has no archive banner',
  ])
})

test('fails a banner that names no snapshot', () => {
  assert.deepEqual(pageProblems(page({ label: 'the docs' }), { base: BASE, siteRoot: SITE_ROOT }), [
    'the banner does not name a v0.x snapshot',
  ])
})

test('fails an asset or link that left the archive for the current site', () => {
  assert.deepEqual(
    pageProblems(page({ extra: '<a href="/Swipeline/reference/config">Config</a>' }), {
      base: BASE,
      siteRoot: SITE_ROOT,
    }),
    ['/Swipeline/reference/config is outside the archive (expected /Swipeline/v0/)'],
  )
})

test('accepts the same build served at a site root', () => {
  const html = [
    '<link rel="stylesheet" href="/v0/assets/style.css">',
    '<div class="version-banner" role="note">Archived docs for <strong>v0.4.1</strong>.',
    '<a href="/" target="_top">Read the current docs</a>.</div>',
  ].join('\n')
  assert.deepEqual(pageProblems(html, { base: '/v0/', siteRoot: '/' }), [])
})

test('accepts an archive with no problems', () => {
  withFixture((root) => {
    const { pages, problems } = checkArchive({ dir: root, base: BASE })
    assert.equal(pages.length, 2)
    assert.deepEqual(problems, [])
  })
})

test('names the page each problem came from', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [`${join(root, 'reference/config.html')}: has no archive banner`])
    },
    { 'reference/config.html': page({ banner: false }) },
  )
})

test('accepts the generated 404 page, which has no markdown to carry a banner', () => {
  withFixture(
    (root) => {
      // A copy that could not reach its pages still fails: the 404 alone is not an
      // archive, which the empty-directory case covers.
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [])
    },
    { '404.html': '<!doctype html><h1>Not found</h1>', 'index.html': page() },
  )
})

test('fails a link to a page the archive does not have', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'index.html')}: /Swipeline/v0/guides/missing points at guides/missing.html, which the archive does not have`,
      ])
    },
    {
      'index.html': page({ extra: '<a href="/Swipeline/v0/guides/missing">Guide</a>' }),
      'reference/config.html': page(),
    },
  )
})

test('accepts a link to a page and an asset the archive has', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [])
    },
    {
      'index.html': page({
        extra:
          '<a href="/Swipeline/v0/reference/config#usage">Config</a>' +
          '<link rel="preload" href="/Swipeline/v0/assets/style.css">',
      }),
      'reference/config.html': page({ extra: '<h3 id="usage">Usage</h3>' }),
      'assets/style.css': 'body{color:red}',
    },
  )
})

test('collects the ids a fragment can land on', () => {
  assert.deepEqual(
    [...pageAnchors('<h2 id="usage">Usage</h2><div id="caf%C3%A9"></div><span class="x">y</span>')],
    ['usage', 'café'],
  )
})

test('collects the fragments a page links inside itself', () => {
  const html = '<a href="#usage">Usage</a><a href="#">Top</a><a href="/v0/other#x">Other</a>'
  assert.deepEqual(localFragments(html), ['usage'])
})

test('fails a link whose fragment names no anchor on the page it names', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'index.html')}: /Swipeline/v0/reference/config#usage points at #usage, which reference/config.html has no anchor for`,
      ])
    },
    {
      'index.html': page({ extra: '<a href="/Swipeline/v0/reference/config#usage">Usage</a>' }),
      'reference/config.html': page(),
    },
  )
})

test('accepts a link whose fragment lands on an element of the page it names', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [])
    },
    {
      'index.html': page({ extra: '<a href="/Swipeline/v0/reference/config#usage">Usage</a>' }),
      'reference/config.html': page({ extra: '<h3 id="usage">Usage</h3>' }),
    },
  )
})

test('fails an in-page fragment that names no anchor on the page itself', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'index.html')}: #known-gaps points at an anchor this page does not carry`,
      ])
    },
    { 'index.html': page({ extra: '<a href="#known-gaps">Known gaps</a>' }) },
  )
})

test('does not look for an anchor on a page the archive does not have', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'index.html')}: /Swipeline/v0/guides/missing#usage points at guides/missing.html, which the archive does not have`,
      ])
    },
    {
      'index.html': page({ extra: '<a href="/Swipeline/v0/guides/missing#usage">Usage</a>' }),
      'reference/config.html': page(),
    },
  )
})

test('does not read a fragment on an asset as an anchor', () => {
  withFixture(
    (root) => {
      assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [])
    },
    {
      'index.html': page({ extra: '<a href="/Swipeline/v0/assets/style.css#layers">Style</a>' }),
      'reference/config.html': page(),
      'assets/style.css': 'body{color:red}',
    },
  )
})

test('fails an empty archive instead of passing it', () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  try {
    assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [
      `${root}: the archive holds no pages`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('fails a page the archived markdown promised but the copy does not have', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'reference/config.html')}: v0.4.1 has this page in its markdown but the archive is missing it`,
      ])
    },
    { 'index.html': page() },
    [pageEntry('index.html'), pageEntry('reference/config.html')],
  )
})

test('fails a page left over from another ref', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'index.html')}: no markdown at v0.4.1 builds this page`,
      ])
    },
    { 'index.html': page(), 'reference/config.html': page() },
    [pageEntry('reference/config.html')],
  )
})

test('fails an archive with no page list, and says how to write one', () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  try {
    write(root, 'index.html', page())
    assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [
      `${root}: no usable .archive.json; rebuild with pnpm docs:archive so the copy lists the pages, titles and headings it promised`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('fails an old page list that names pages but carries no headings', () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  try {
    write(root, 'index.html', page())
    write(root, '.archive.json', JSON.stringify({ ref: 'v0.4.1', pages: ['index.html'] }))
    assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [
      `${root}: no usable .archive.json; rebuild with pnpm docs:archive so the copy lists the pages, titles and headings it promised`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('fails a page list whose entries carry no page text', () => {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  try {
    write(root, 'index.html', page())
    write(
      root,
      '.archive.json',
      JSON.stringify({
        ref: 'v0.4.1',
        pages: [{ page: 'index.html', title: 'Config', headings: [{ level: 1, text: 'Config' }] }],
      }),
    )
    assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [
      `${root}: no usable .archive.json; rebuild with pnpm docs:archive so the copy lists the pages, titles and headings it promised`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('fails a page whose title belongs to another page', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'reference/config.html')}: <title> says "Guide | Swipeline", but the markdown titles the page "Config"`,
      ])
    },
    {
      'index.html': page(),
      'reference/config.html': page().replace('Config | Swipeline', 'Guide | Swipeline'),
    },
  )
})

test('fails a page that lost a heading its markdown has', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'reference/config.html')}: the markdown's ### "Usage" heading is not on the page`,
      ])
    },
    { 'index.html': page(), 'reference/config.html': page() },
    [
      pageEntry('index.html'),
      pageEntry('reference/config.html', DEFAULT_PAGE, {
        headings: [
          { level: 1, text: 'Config' },
          { level: 3, text: 'Usage' },
        ],
      }),
    ],
  )
})

test('fails a page whose headings are in a different order', () => {
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'reference/config.html')}: the markdown's # "Config" heading is not on the page`,
      ])
    },
    { 'index.html': page(), 'reference/config.html': page({ extra: '<h2>Usage</h2>' }) },
    [
      pageEntry('index.html'),
      pageEntry('reference/config.html', page({ extra: '<h2>Usage</h2>' }), {
        headings: [
          { level: 2, text: 'Usage' },
          { level: 1, text: 'Config' },
        ],
      }),
    ],
  )
})

test('accepts a heading the markdown does not have, as the home layout renders', () => {
  const home = page({ extra: '<h2>A block the markdown does not have</h2>' })
  withFixture(
    (root) => {
      assert.deepEqual(checkArchive({ dir: root, base: BASE }).problems, [])
    },
    { 'index.html': home },
    [pageEntry('index.html', home)],
  )
})

test('fails a page whose text is not the text the build wrote', () => {
  const built = page({ extra: '<p>An older revision of this page.</p>' })
  withFixture(
    (root) => {
      const { problems } = checkArchive({ dir: root, base: BASE })
      assert.deepEqual(problems, [
        `${join(root, 'reference/config.html')}: the page's text is ${pageTextDigest(built).characters} characters where the build wrote ${pageTextDigest(DEFAULT_PAGE).characters}`,
      ])
    },
    { 'index.html': page(), 'reference/config.html': built },
    // The list records what the build wrote, which is the page as it was before
    // the extra paragraph: the copy on disk is a different revision of it.
    [pageEntry('index.html'), pageEntry('reference/config.html')],
  )
})

test('names the ref the copy was built from', () => {
  withFixture((root) => {
    assert.equal(checkArchive({ dir: root, base: BASE }).manifest?.ref, 'v0.4.1')
  })
})

test('fails a missing archive unless the caller allows it', () => {
  const missing = join(tmpdir(), 'swipeline-archive-that-does-not-exist')
  assert.deepEqual(checkArchive({ dir: missing, base: BASE }).problems, [
    `${missing}: no archived build to check; run pnpm docs:archive first`,
  ])
  assert.deepEqual(checkArchive({ dir: missing, base: BASE, allowMissing: true }).problems, [])
})
