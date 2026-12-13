/**
 * Captures the screenshots the README, the quickstart and the live-deck page
 * embed, and checks that the committed pairs still show those pages.
 *
 * A screenshot of a page this repository builds is only worth committing if it
 * can be taken again: this builds the docs site, serves the build, drives each
 * page into the state the picture promises, and writes the light and dark
 * variants to `docs/public/brand/screenshots/` at a fixed viewport and device
 * scale factor. The playground is driven through three swipes so the state a
 * reader is promised is the state in the picture (a card, the four actions,
 * taste bars, the "why this card" line); the live deck waits for the Web
 * Component to mount, because the page creates it in the browser. The files are
 * committed, so the docs build and the README never depend on a capture at view
 * time.
 *
 * Next to them it writes `fingerprint.json`: the digest of each page's text and
 * the pixel size of each file. A picture goes stale when the page it shows
 * changes, and nothing else in the repository can see that — a renamed button or
 * a rewritten line edits `docs/live-deck.md`, not the PNG. `--check` renders the
 * pages again and compares, so the weekly workflow, or a pull request that
 * touches a page, fails instead of shipping a picture of an older page.
 *
 * The comparison deliberately leaves height out. Text metrics differ between the
 * machine the pair was captured on and a CI runner, so a height comparison would
 * fail on font rendering rather than on a stale screenshot; the width is a
 * layout value, and the text digest is what a copy change moves.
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

/**
 * The pages that ship a committed picture. `prepare` is what makes the picture
 * show the state the page's prose promises rather than an empty first frame.
 */
export const TARGETS = [
  {
    /** Used in the file name: `playground-light.png`. */
    name: 'playground',
    /** The markdown page the picture belongs to, named when it goes stale. */
    page: 'docs/playground.md',
    /** The pages that show the picture; the quickstart rather than the page itself. */
    embeds: ['docs/getting-started/quickstart.md'],
    route: '/playground',
    /** The element the picture is of; its text is what the digest hashes. */
    selector: '.swl-playground',
    async prepare(page) {
      // Three swipes: the taste panel, the next-card line and the "why this card"
      // sentence only exist once the session has a history.
      await page.getByRole('button', { name: 'Superlike', exact: true }).click()
      await page.getByRole('button', { name: 'Like', exact: true }).click()
      await page.getByRole('button', { name: 'Like', exact: true }).click()
      await page.locator('.swl-taste li').first().waitFor()
      // Let the bar transitions settle; a mid-animation bar reads as a bug.
      await page.waitForTimeout(600)
    },
  },
  {
    name: 'live-deck',
    page: 'docs/live-deck.md',
    embeds: ['docs/live-deck.md'],
    route: '/live-deck',
    selector: '.live-deck',
    async prepare(page) {
      // The page mounts the Web Component in `onMounted`, so the first card is
      // what says the store and the element are wired; a screenshot taken before
      // it appears would show an empty panel.
      await page.locator('.swl-card').first().waitFor()
      // The stack draws behind the card and settles after the first frame.
      await page.waitForTimeout(300)
    },
  },
]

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

/** A page's text, folded to a digest: a copy edit changes the picture. */
export function textDigest(text) {
  return createHash('sha256').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16)
}

/**
 * What a capture recorded, per page and per scheme, so a later run can tell
 * whether the committed pictures still show the pages.
 */
export function fingerprintOf(captures) {
  const fingerprint = { viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE }, shots: {} }
  for (const target of TARGETS) {
    fingerprint.shots[target.name] = {}
    for (const scheme of SCHEMES) {
      const shot = captures[scheme][target.name]
      fingerprint.shots[target.name][scheme] = {
        width: shot.width,
        height: shot.height,
        text: textDigest(shot.text),
      }
    }
  }
  return fingerprint
}

/**
 * Problems with the committed pictures, each naming the file and what to do.
 * With `live` — what a fresh render measured — each page's current text and width
 * are compared against its capture; without it, the files and the fingerprint are
 * only checked against each other, which is what an offline run can do.
 */
export function shotProblems(root, live) {
  const problems = []
  const dir = join(root, 'docs/public/brand/screenshots')
  const sizes = {}

  for (const target of TARGETS) {
    sizes[target.name] = {}
    for (const scheme of SCHEMES) {
      const file = join(dir, `${target.name}-${scheme}.png`)
      if (!existsSync(file)) {
        problems.push(`${relative(root, file)}: missing; run \`pnpm docs:shots\``)
        continue
      }
      const bytes = readFileSync(file)
      sizes[target.name][scheme] = pngSize(bytes)
      if (bytes.length > BUDGET_BYTES) {
        problems.push(
          `${relative(root, file)}: ${Math.round(bytes.length / 1024)} KB, over the ${BUDGET_BYTES / 1024} KB budget`,
        )
      }
    }

    const light = sizes[target.name].light
    const dark = sizes[target.name].dark
    if (light && dark && (light.width !== dark.width || light.height !== dark.height)) {
      problems.push(
        `${relative(root, join(dir, `${target.name}-*.png`))}: the two schemes are different sizes (${light.width}×${light.height} vs ${dark.width}×${dark.height})`,
      )
    }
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

  for (const target of TARGETS) {
    for (const scheme of SCHEMES) {
      const recorded = fingerprint?.shots?.[target.name]?.[scheme]
      if (fingerprint && !recorded) {
        problems.push(
          `${relative(root, fingerprintFile)}: no record for the ${target.name} ${scheme} shot`,
        )
        continue
      }
      const size = sizes[target.name][scheme]
      if (recorded && size && (recorded.width !== size.width || recorded.height !== size.height)) {
        problems.push(
          `${relative(root, fingerprintFile)}: records a ${recorded.width}×${recorded.height} ${target.name} ${scheme} shot, but the PNG is ${size.width}×${size.height}`,
        )
      }
      if (!recorded || !live) continue
      if (recorded.text !== textDigest(live[scheme][target.name].text)) {
        problems.push(
          `${target.page}: the page's text changed since the ${scheme} shot was taken; run \`pnpm docs:shots\` and commit the pair`,
        )
      }
      if (size && live[scheme][target.name].width !== size.width) {
        problems.push(
          `${target.page}: the page is ${live[scheme][target.name].width} px wide now and the ${scheme} shot is ${size.width}; run \`pnpm docs:shots\``,
        )
      }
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

/** Every target page in one scheme, each as a PNG and as the text it shows. */
async function render(browser, scheme) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    colorScheme: scheme,
  })
  const page = await context.newPage()
  const shots = {}
  for (const target of TARGETS) {
    await page.goto(`${BASE}${target.route}`, { waitUntil: 'domcontentloaded' })
    await page.locator(target.selector).waitFor()
    await target.prepare(page)

    // `textContent`, not `innerText`: the digest must not depend on how a font
    // wraps the text, because the pair is captured on one machine and checked on
    // another.
    const text = await page.locator(target.selector).textContent()
    const png = await page.locator(target.selector).screenshot()
    shots[target.name] = { png, text, ...pngSize(png) }
  }
  await context.close()
  return { scheme, shots }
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
  const captures = {}
  try {
    await waitForServer(`${BASE}${TARGETS[0].route}`)
    const browser = await chromium.launch({ channel: CHANNEL })
    try {
      for (const scheme of SCHEMES) {
        const { shots } = await render(browser, scheme)
        captures[scheme] = shots
      }
    } finally {
      await browser.close()
    }
  } finally {
    server.kill()
  }

  for (const scheme of SCHEMES) {
    for (const target of TARGETS) {
      const shot = captures[scheme][target.name]
      const file = join(outDir, `${target.name}-${scheme}.png`)
      writeFileSync(file, shot.png)
      const kb = Math.round(statSync(file).size / 1024)
      console.log(
        `${target.name} ${scheme}: ${shot.width}×${shot.height} px, ${kb} KB -> ${relative(ROOT, file)}`,
      )
      if (statSync(file).size > BUDGET_BYTES) {
        throw new Error(
          `${target.name}-${scheme}.png is ${kb} KB, over the ${BUDGET_BYTES / 1024} KB budget; lower DEVICE_SCALE`,
        )
      }
    }
  }

  if (!check) {
    writeFileSync(
      join(OUT_DIR, FINGERPRINT),
      `${JSON.stringify(fingerprintOf(captures), null, 2)}\n`,
    )
    console.log('Screenshots written. The README and the pages embed them directly.')
    return
  }

  const problems = shotProblems(ROOT, captures)
  if (problems.length > 0) {
    console.error(`The committed screenshots no longer match the pages (${problems.length}):\n`)
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    console.error(`\nWhat the pages look like now is in ${relative(ROOT, CHECK_DIR)}.`)
    process.exit(1)
  }
  console.log('Committed screenshots still match the pages.')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main()
}
