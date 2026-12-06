/**
 * Builds a published VitePress release into a throwaway site and scans the parts
 * our patch corrects, in a browser, with the same axe rule set the docs site is
 * held to.
 *
 * Reading the release's own sources with string markers answers "does the file
 * still say `role="button"`?", which is a guess about what that means. The rules
 * this repo cares about are about rendered markup — a `dialog` containing the
 * input, results that are links, a button whose name matches its label — so the
 * probe builds the release, opens the search dialog and a sidebar group, and asks
 * axe.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const PORT = 4399
const BASE = `http://127.0.0.1:${PORT}`

/**
 * The surfaces and the selectors that identify them. A violation counts only when
 * one of its nodes is inside one of these: a fresh site may have unrelated
 * findings, and this probe is a question about our corrections, not an audit of
 * the release.
 */
const SURFACES = [
  { name: 'the search dialog', selector: '.VPLocalSearchBox' },
  { name: 'the search button', selector: '.DocSearch-Button' },
  { name: 'a sidebar group', selector: '.VPSidebarItem' },
]

/** A minimal site: a sidebar group to collapse, and a word to search for. */
const SITE = {
  'package.json': JSON.stringify({ name: 'vitepress-probe', private: true, type: 'module' }),
  'docs/index.md': '# Probe\n\nThe adapter lives here.\n',
  'docs/guide.md': '# Guide\n\nThe adapter lives here.\n',
  'docs/.vitepress/config.mjs': `export default {
  title: 'Probe',
  themeConfig: {
    search: { provider: 'local' },
    sidebar: [
      { text: 'Group', collapsed: false, items: [{ text: 'Guide', link: '/guide' }] },
    ],
  },
}
`,
}

function writeSite(root) {
  for (const [path, content] of Object.entries(SITE)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

async function waitForServer(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`${url} did not answer within ${timeoutMs}ms`)
}

/**
 * The axe violations inside the surfaces above, for one release. `version` is any
 * version the registry serves, so a run never depends on what is installed here.
 */
export async function probeRelease(version, { channel = process.env.PLAYWRIGHT_CHANNEL } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'vitepress-probe-'))
  const bin = join(work, 'node_modules/vitepress/bin/vitepress.js')
  let server
  let browser
  try {
    writeSite(work)
    // A version from the registry, or a tarball path, which is how the patched
    // package is probed by hand to see what "fixed" looks like.
    const spec =
      version.startsWith('/') || version.endsWith('.tgz') ? version : `vitepress@${version}`
    execFileSync('npm', ['install', spec, '--no-audit', '--no-fund'], {
      cwd: work,
      stdio: 'pipe',
    })
    execFileSync(process.execPath, [bin, 'build', 'docs'], { cwd: work, stdio: 'pipe' })
    server = spawn(
      process.execPath,
      [bin, 'preview', 'docs', '--host', '127.0.0.1', '--port', String(PORT)],
      {
        cwd: work,
        stdio: 'pipe',
      },
    )
    await waitForServer(`${BASE}/`)

    const { chromium } = await import('@playwright/test')
    const AxeBuilder = (await import('@axe-core/playwright')).default
    browser = await chromium.launch(channel ? { channel } : {})
    // AxeBuilder injects itself into a page, which Playwright only allows from a
    // context it created (`Please use browser.newContext()`).
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    // A docs page, so the sidebar group and its caret are rendered.
    await page.goto(`${BASE}/guide`)
    await page.locator('.DocSearch-Button').click()
    await page.locator('#localsearch-input').fill('adapter')
    await page.locator('.result').first().waitFor({ timeout: 30_000 })
    // Move the selection, which is when the dialog rewrites its own attributes.
    await page.keyboard.press('ArrowDown')

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()

    const violations = []
    for (const violation of results.violations) {
      const targets = violation.nodes
        .flatMap((node) => node.target.map((target) => String(target)))
        .filter((target) => SURFACES.some((surface) => target.includes(surface.selector)))
      if (targets.length === 0) continue
      violations.push({ id: violation.id, targets: [...new Set(targets)].slice(0, 3) })
    }

    await page.keyboard.press('Escape')
    await context.close()
    return { version, violations }
  } finally {
    await browser?.close().catch(() => {})
    server?.kill('SIGTERM')
    rmSync(work, { recursive: true, force: true })
  }
}

if (
  process.argv[1] &&
  import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href
) {
  const version = process.argv[2]
  if (!version) {
    console.error('Usage: node scripts/probe-vitepress-release.mjs <version>')
    process.exit(2)
  }
  const { violations } = await probeRelease(version)
  console.log(
    violations.length === 0
      ? `vitepress@${version}: no violations in the search dialog, the search button or a sidebar group.`
      : `vitepress@${version}: ${violations.length} violation(s):\n${violations
          .map((violation) => `  - ${violation.id} at ${violation.targets.join(', ')}`)
          .join('\n')}`,
  )
}
