/**
 * Captures the screenshots the README and the quickstart embed, and checks that
 * the committed pair still shows the page.
 *
 * A screenshot of a page this repository builds is only worth committing if it
 * can be taken again: this builds the docs site, serves the build, drives the
 * playground through three swipes so the state a reader is promised is the state
 * in the picture (a card, the four actions, taste bars, the "why this card" line),
 * and writes the light and dark variants to `docs/public/brand/screenshots/` at a
 * fixed viewport and device scale factor. The files are committed, so the docs
 * build and the README never depend on a capture at view time.
 *
 * Next to them it writes `fingerprint.json`: the digest of the playground's text
 * and the pixel size of each file. A picture goes stale when the page it shows
 * changes, and nothing else in the repository can see that — a renamed button or
 * a rewritten line edits `docs/playground.md`, not the PNG. `--check` renders the
 * page again and compares, so the weekly workflow, or a pull request that touches
 * the playground, fails instead of shipping a picture of an older page.
 *
 * The comparison deliberately leaves height out. Text metrics differ between the
 * machine the pair was captured on and a CI runner, so a height comparison would
 * fail on font rendering rather than on a stale screenshot; the width is a layout
 * value, and the text digest is what a copy change moves.
 *
 * Usage: `pnpm docs:shots` to capture, `pnpm docs:shots:check` to verify (add
 * `--skip-build` to reuse the last build, and `--port 4174` when 4173 is taken).
 * Chrome is the default engine because the bundled Chromium is unavailable on some
 * development machines; set `PLAYWRIGHT_CHANNEL=chromium` (or any other installed
 * channel) to override it.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { pngSize } from './check-brand-assets.mjs'

const ROOT = new URL('..', import.meta.url).pathname
export const OUT_DIR = join(ROOT, 'docs/public/brand/screenshots')
/** What a failed check captured, kept for the workflow's artifact. */
export const CHECK_DIR = join(ROOT, 'test-results/docs-shots')
export const FINGERPRINT = 'fingerprint.json'
export const SCHEMES = ['light', 'dark']
/** GitHub renders the README image at 720 px; 2× keeps the text sharp there. */
const DEVICE_SCALE = 2
const VIEWPORT = { width: 1280, height: 900 }
export const BUDGET_BYTES = 600 * 1024

const args = process.argv.slice(2)
const skipBuild = args.includes('--skip-build')
const portFlag = args.indexOf('--port')
const PORT = Number(portFlag === -1 ? (process.env.DOCS_PORT ?? 4173) : args[portFlag + 1])
const BASE = `http://localhost:${PORT}/Swipeline`

const CHANNEL = process.env.PLAYWRIGHT_CHANNEL || 'chrome'

/** The playground's text, folded to a digest: a copy edit changes the picture. */
export function textDigest(text) {
  return createHash('sha256').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16)
}

/**
 * What a capture recorded, so a later run can tell whether the committed picture
 * still shows the page.
 */
export function fingerprintOf(shots) {
  const fingerprint = { viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE }, shots: {} }
  for (const scheme of SCHEMES) {
    const shot = shots[scheme]
    fingerprint.shots[scheme] = {
      width: shot.width,
      height: shot.height,
      text: textDigest(shot.text),
    }
  }
  return fingerprint
}

/**
 * Problems with the committed pair, each naming the file and what to do. With
 * `live` — what a fresh render measured — the page's current text and width are
 * compared against the capture; without it, the files and the fingerprint are
 * only checked against each other, which is what an offline run can do.
 */
export function shotProblems(root, live) {
  const problems = []
  const dir = join(root, 'docs/public/brand/screenshots')
  const sizes = {}

  for (const scheme of SCHEMES) {
    const file = join(dir, `playground-${scheme}.png`)
    if (!existsSync(file)) {
      problems.push(`${relative(root, file)}: missing; run \`pnpm docs:shots\``)
      continue
    }
    const bytes = readFileSync(file)
    sizes[scheme] = pngSize(bytes)
    if (bytes.length > BUDGET_BYTES) {
      problems.push(
        `${relative(root, file)}: ${Math.round(bytes.length / 1024)} KB, over the ${BUDGET_BYTES / 1024} KB budget`,
      )
    }
  }

  if (
    sizes.light &&
    sizes.dark &&
    (sizes.light.width !== sizes.dark.width || sizes.light.height !== sizes.dark.height)
  ) {
    problems.push(
      `${relative(root, join(dir, 'playground-*.png'))}: the two schemes are different sizes (${sizes.light.width}×${sizes.light.height} vs ${sizes.dark.width}×${sizes.dark.height})`,
    )
  }

  const fingerprintFile = join(dir, FINGERPRINT)
  let fingerprint
  if (!existsSync(fingerprintFile)) {
    problems.push(`${relative(root, fingerprintFile)}: missing; run \`pnpm docs:shots\``)
  } else {
    try {
      fingerprint = JSON.parse(readFileSync(fingerprintFile, 'utf8'))
    } catch {
      problems.push(`${relative(root, fingerprintFile)}: is not valid JSON`)
    }
  }

  for (const scheme of SCHEMES) {
    const recorded = fingerprint?.shots?.[scheme]
    if (fingerprint && !recorded) {
      problems.push(`${relative(root, fingerprintFile)}: no record for the ${scheme} shot`)
      continue
    }
    const size = sizes[scheme]
    if (recorded && size && (recorded.width !== size.width || recorded.height !== size.height)) {
      problems.push(
        `${relative(root, fingerprintFile)}: records a ${recorded.width}×${recorded.height} ${scheme} shot, but the PNG is ${size.width}×${size.height}`,
      )
    }
    if (!recorded || !live) continue
    if (recorded.text !== textDigest(live[scheme].text)) {
      problems.push(
        `docs/playground.md: the playground's text changed since the ${scheme} shot was taken; run \`pnpm docs:shots\` and commit the pair`,
      )
    }
    if (size && live[scheme].width !== size.width) {
      problems.push(
        `docs/playground.md: the playground is ${live[scheme].width} px wide now and the ${scheme} shot is ${size.width}; run \`pnpm docs:shots\``,
      )
    }
  }

  return problems
}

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

/** The playground after three swipes, as a PNG and as the text it shows. */
async function render(browser, scheme) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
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

  // `textContent`, not `innerText`: the digest must not depend on how a font
  // wraps the text, because the pair is captured on one machine and checked on
  // another.
  const text = await page.locator('.swl-playground').textContent()
  const png = await page.locator('.swl-playground').screenshot()
  await context.close()

  const { width, height } = pngSize(png)
  return { scheme, png, text, width, height }
}

async function main() {
  const check = args.includes('--check')
  const outDir = check ? CHECK_DIR : OUT_DIR
  mkdirSync(outDir, { recursive: true })
  mkdirSync(OUT_DIR, { recursive: true })
  if (!skipBuild) await run('pnpm', ['docs:build'])

  const server = spawn('pnpm', ['exec', 'vitepress', 'preview', 'docs', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  })
  const shots = {}
  try {
    await waitForServer(`${BASE}/playground`)
    const browser = await chromium.launch({ channel: CHANNEL })
    try {
      for (const scheme of SCHEMES) shots[scheme] = await render(browser, scheme)
    } finally {
      await browser.close()
    }
  } finally {
    server.kill()
  }

  for (const scheme of SCHEMES) {
    const shot = shots[scheme]
    const file = join(outDir, `playground-${scheme}.png`)
    writeFileSync(file, shot.png)
    const kb = Math.round(statSync(file).size / 1024)
    console.log(`${scheme}: ${shot.width}×${shot.height} px, ${kb} KB -> ${relative(ROOT, file)}`)
    if (statSync(file).size > BUDGET_BYTES) {
      throw new Error(
        `playground-${scheme}.png is ${kb} KB, over the ${BUDGET_BYTES / 1024} KB budget; lower DEVICE_SCALE`,
      )
    }
  }

  if (!check) {
    writeFileSync(join(OUT_DIR, FINGERPRINT), `${JSON.stringify(fingerprintOf(shots), null, 2)}\n`)
    console.log('Screenshots written. The README and the quickstart embed them directly.')
    return
  }

  const problems = shotProblems(ROOT, shots)
  if (problems.length > 0) {
    console.error(`The committed screenshots no longer match the page (${problems.length}):\n`)
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    console.error(`\nWhat the page looks like now is in ${relative(ROOT, CHECK_DIR)}.`)
    process.exit(1)
  }
  console.log('Committed screenshots still match the page.')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main()
}
