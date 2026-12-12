/**
 * Captures the screenshots the README and the quickstart embed.
 *
 * A screenshot of a page this repository builds is only worth committing if it
 * can be taken again: this builds the docs site, serves the build, drives the
 * playground through three swipes so the state a reader is promised is the state
 * in the picture (a card, the four actions, taste bars, the "why this card" line),
 * and writes the light and dark variants to `docs/public/brand/screenshots/` at a
 * fixed viewport and device scale factor. The files are committed, so the docs
 * build and the README never depend on a capture at view time.
 *
 * Usage: `pnpm docs:shots` (add `--skip-build` to reuse the last build, and
 * `--port 4174` when 4173 is taken). Chrome is the default engine because the
 * bundled Chromium is unavailable on some development machines; set
 * `PLAYWRIGHT_CHANNEL=chromium` (or any other installed channel) to override it.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { pngSize } from './check-brand-assets.mjs'

const ROOT = new URL('..', import.meta.url).pathname
export const OUT_DIR = join(ROOT, 'docs/public/brand/screenshots')
/** GitHub renders the README image at 720 px; 2× keeps the text sharp there. */
const DEVICE_SCALE = 2
const BUDGET_BYTES = 600 * 1024

const args = process.argv.slice(2)
const skipBuild = args.includes('--skip-build')
const portFlag = args.indexOf('--port')
const PORT = Number(portFlag === -1 ? (process.env.DOCS_PORT ?? 4173) : args[portFlag + 1])
const BASE = `http://localhost:${PORT}/Swipeline`

const CHANNEL = process.env.PLAYWRIGHT_CHANNEL || 'chrome'

function run(command, commandArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { cwd: ROOT, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)),
    )
  })
}

async function waitForServer(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // The preview server has not bound the port yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`${url} did not answer within ${timeoutMs / 1000}s`)
}

async function capture(browser, scheme) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: DEVICE_SCALE,
    colorScheme: scheme,
  })
  const page = await context.newPage()
  await page.goto(`${BASE}/playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.swl-playground').waitFor()

  // Three swipes: the taste panel, the next-card line and the "why this card"
  // sentence only exist once the session has a history.
  await page.getByRole('button', { name: 'Superlike', exact: true }).click()
  await page.getByRole('button', { name: 'Like', exact: true }).click()
  await page.getByRole('button', { name: 'Like', exact: true }).click()
  await page.locator('.swl-taste li').first().waitFor()
  // Let the bar transitions settle; a mid-animation bar reads as a bug.
  await page.waitForTimeout(600)

  const shot = await page.locator('.swl-playground').screenshot()
  const file = join(OUT_DIR, `playground-${scheme}.png`)
  writeFileSync(file, shot)
  await context.close()

  const { width, height } = pngSize(readFileSync(file))
  const kb = Math.round(statSync(file).size / 1024)
  console.log(`${scheme}: ${width}×${height} px, ${kb} KB -> ${file.slice(ROOT.length)}`)
  if (statSync(file).size > BUDGET_BYTES) {
    throw new Error(
      `playground-${scheme}.png is ${kb} KB, over the ${BUDGET_BYTES / 1024} KB budget; lower DEVICE_SCALE`,
    )
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  if (!skipBuild) await run('pnpm', ['docs:build'])

  const server = spawn('pnpm', ['exec', 'vitepress', 'preview', 'docs', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  })
  try {
    await waitForServer(`${BASE}/playground`)
    const browser = await chromium.launch({ channel: CHANNEL })
    try {
      for (const scheme of ['light', 'dark']) await capture(browser, scheme)
    } finally {
      await browser.close()
    }
  } finally {
    server.kill()
  }
  console.log('Screenshots written. The README and the quickstart embed them directly.')
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  await main()
}
