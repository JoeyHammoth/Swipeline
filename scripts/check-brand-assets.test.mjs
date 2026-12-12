import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { brandProblems, brandTargets, pngSize, svgSize } from './check-brand-assets.mjs'
import { familyBlock, familyProblems, withFamily } from './package-readme-family.mjs'

const BRAND = join('docs', 'public', 'brand')

function banner(alt, width = 1280, height = 320) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" aria-label="${alt}"><rect/></svg>`
}

/** A PNG header of the requested size, which is all the checker reads. */
function png(width, height) {
  const bytes = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12)
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return bytes
}

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-brand-'))
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }
  return root
}

function cleanTree() {
  return fixture({
    [`${BRAND}/banner-light.svg`]: banner('Swipeline: from any source to a ranked deck'),
    [`${BRAND}/banner-dark.svg`]: banner('Swipeline: from any source to a ranked deck'),
    [`${BRAND}/social-preview.png`]: png(1280, 640),
    [`${BRAND}/icons/blocks.svg`]: '<svg width="48" height="48"></svg>',
    'README.md':
      '<img src="docs/public/brand/banner-light.svg"> <img src="docs/public/brand/icons/blocks.svg">',
  })
}

test('a tree whose references resolve has no problems', () => {
  const root = cleanTree()
  try {
    assert.deepEqual(brandProblems(root), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('brandTargets reads the three spellings of the same asset', () => {
  const found = brandTargets(
    'docs/public/brand/banner-light.svg /brand/icons/plug.svg https://example.com/docs/public/brand/icons/keyboard.svg',
  )
  assert.deepEqual(found.sort(), ['banner-light.svg', 'icons/keyboard.svg', 'icons/plug.svg'])
})

test('a reference to a missing asset is reported against the file that makes it', () => {
  const root = fixture({
    [`${BRAND}/banner-light.svg`]: banner('a'),
    [`${BRAND}/banner-dark.svg`]: banner('a'),
    [`${BRAND}/social-preview.png`]: png(1280, 640),
    'README.md': '![hero](docs/public/brand/hero.svg)',
  })
  try {
    const problems = brandProblems(root)
    assert.equal(problems.length, 1)
    assert.match(problems[0], /README\.md: references docs\/public\/brand\/hero\.svg/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the two banner schemes must be one design with one alt text', () => {
  const root = cleanTree()
  try {
    writeFileSync(join(root, BRAND, 'banner-dark.svg'), banner('A different tagline'))
    const problems = brandProblems(root)
    assert.match(problems.join('\n'), /different alt text/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a banner over the budget is a problem, not a warning', () => {
  const root = cleanTree()
  try {
    const padding = '<!--'.concat('x'.repeat(41 * 1024), '-->')
    writeFileSync(
      join(root, BRAND, 'banner-light.svg'),
      banner('Swipeline: from any source to a ranked deck').replace('<rect/>', padding),
    )
    assert.match(brandProblems(root).join('\n'), /over the 40 KB banner budget/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a social preview of the wrong size is reported with the size GitHub wants', () => {
  const root = cleanTree()
  try {
    writeFileSync(join(root, BRAND, 'social-preview.png'), png(1200, 630))
    assert.match(brandProblems(root).join('\n'), /1200×630, GitHub wants 1280×640/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an icon nobody uses is reported, because a redesign left it behind', () => {
  const root = cleanTree()
  try {
    writeFileSync(join(root, BRAND, 'icons', 'orphan.svg'), '<svg width="48" height="48"></svg>')
    assert.match(brandProblems(root).join('\n'), /icons\/orphan\.svg: not referenced/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('prose that records the Icons8 removal passes; a reference to the host does not', () => {
  const root = cleanTree()
  try {
    writeFileSync(
      join(root, 'docs', 'notes.md'),
      'The Icons8 illustrations that earlier revisions used have been removed.\n',
    )
    assert.deepEqual(brandProblems(root), [])
    writeFileSync(join(root, 'docs', 'notes.md'), '![art](/brand/icons8/books.png)\n')
    assert.match(brandProblems(root).join('\n'), /docs\/notes\.md: points at Icons8/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('pngSize and svgSize read what the files declare', () => {
  assert.deepEqual(pngSize(png(1280, 640)), { width: 1280, height: 640 })
  assert.deepEqual(svgSize(banner('a', 760, 600)), { width: 760, height: 600 })
  assert.equal(svgSize('<svg viewBox="0 0 10 10"></svg>'), undefined)
})

test('withFamily adds one header, keeps the prose, and is idempotent', () => {
  const readme = '# @swipeline/core\n\nSchemas and the engine.\n'
  const once = withFamily(readme)
  assert.ok(once.startsWith(familyBlock()))
  assert.ok(once.endsWith(readme))
  assert.equal(withFamily(once), once)
})

test('withFamily replaces a header that has gone stale', () => {
  const stale = familyBlock().replace('Swipeline', 'An older name')
  const updated = withFamily(`${stale}\n\n# @swipeline/core\n`)
  assert.ok(updated.includes('Swipeline: from any source to a ranked deck'))
  assert.ok(!updated.includes('An older name'))
  assert.equal(updated.match(/FAMILY:START/g).length, 1)
})

test('familyProblems names a README with no header and accepts one with it', () => {
  const root = fixture({
    'packages/core/README.md': '# @swipeline/core\n',
    'packages/rank/README.md': withFamily('# @swipeline/rank\n'),
  })
  try {
    assert.deepEqual(familyProblems(root), [
      'packages/core/README.md: no family header (run `pnpm readmes:sync`)',
    ])
    writeFileSync(join(root, 'packages/core/README.md'), withFamily('# @swipeline/core\n'))
    assert.deepEqual(familyProblems(root), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
