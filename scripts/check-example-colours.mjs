/**
 * Example decks must colour their cards through the palette, not through hex
 * values picked for the page around them.
 *
 * A custom card sits on a surface the binding owns (`--swl-color-bg`), while the
 * page around it is the example's own dark chrome. A text colour that reads well
 * on the page is therefore invisible on the card — that is how `breweries-html`
 * shipped pale lavender text on a white card, and axe only caught it once a card
 * happened to render.
 *
 * The rule: inside an example's card styles, every colour is
 * `var(--swl-color-…)`, with a fallback allowed. Page chrome (`body`, the intro
 * copy) is the example's own surface and is not inspected.
 *
 * Card styles live in two places, both found through the example's card root
 * class in `CARD_ROOTS`:
 *   - a `const …STYLES = ` template literal in `src/main.ts(x)`: the element
 *     examples put the card's CSS inside the shadow root this way
 *   - rule blocks in `src/app.css` whose selector names the root class, which is
 *     how the React examples style their `renderCard` output
 *
 * A new example with a `src/main.ts(x)` fails until it is listed, so the check
 * cannot go quiet by omission.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Card root class per example; `null` when the app renders the binding's card. */
export const CARD_ROOTS = Object.freeze({
  'books-react': 'book',
  'breweries-html': 'brewery',
  'movies-tmdb': null,
  'papers-html': 'paper',
  'recipes-react': 'recipe',
})

const TOKEN = /var\(--swl-color-[a-z0-9-]+(?:\s*,\s*#[0-9a-fA-F]{3,8})?\)/g
const HEX = /#[0-9a-fA-F]{3,8}\b/
const DECLARATION = /([a-zA-Z-]+)\s*:\s*([^;{}]+)/g
const RULE = /([^{}]+)\{([^{}]*)\}/g
const TEMPLATE_STYLES = /const\s+([A-Za-z0-9_]*STYLES[A-Za-z0-9_]*)\s*=\s*`([\s\S]*?)`/g

/** Zero-based line of `index` in `text`. */
function lineAt(text, index) {
  let line = 0
  for (let i = 0; i < index; i += 1) if (text[i] === '\n') line += 1
  return line
}

/**
 * Colour values in `css` that are not palette tokens.
 *
 * Token references are stripped first, fallback and all, so `#4b5563` inside
 * `var(--swl-color-muted, #4b5563)` is not a finding while a bare `#4b5563` is.
 * `baseLine` is added to the reported line so a fragment can name a line in the
 * file it came from.
 */
export function rawColours(css, baseLine = 0) {
  const findings = []
  for (const match of css.matchAll(DECLARATION)) {
    const value = match[2].replace(TOKEN, ' ')
    if (!HEX.test(value)) continue
    const hex = value.match(HEX)[0]
    findings.push({
      line: baseLine + lineAt(css, (match.index ?? 0) + match[0].indexOf(hex)),
      property: match[1],
      hex,
    })
  }
  return findings
}

/** Selectors in `css` whose rule paints the card, with the body that follows. */
export function cardRules(css, rootClass) {
  const rules = []
  const selectorPattern = new RegExp(`\\.${rootClass}(?![A-Za-z0-9-])`)
  for (const match of css.matchAll(RULE)) {
    const selector = match[1].replace(/\s+/g, ' ').trim()
    if (!selectorPattern.test(selector)) continue
    rules.push({
      selector,
      body: match[2],
      bodyIndex: (match.index ?? 0) + match[0].indexOf('{') + 1,
    })
  }
  return rules
}

/** Card CSS embedded in a `…STYLES` template literal, with its line in the file. */
export function templateStyles(source) {
  const templates = []
  for (const match of source.matchAll(TEMPLATE_STYLES)) {
    templates.push({ name: match[1], css: match[2], line: lineAt(source, match.index ?? 0) })
  }
  return templates
}

/**
 * Findings for one tree: a colour outside the palette in an example's card
 * styles. `roots` is injectable so a test can describe a fixture.
 */
export function checkExampleColours(root = ROOT, roots = CARD_ROOTS) {
  const problems = []
  const examplesDir = join(root, 'examples')
  if (!existsSync(examplesDir)) return { problems }

  const apps = readdirSync(examplesDir).filter(
    (entry) =>
      existsSync(join(examplesDir, entry, 'src', 'main.ts')) ||
      existsSync(join(examplesDir, entry, 'src', 'main.tsx')),
  )

  for (const app of apps.sort()) {
    if (!(app in roots)) {
      problems.push(
        `${app}: add its card root class to CARD_ROOTS in scripts/check-example-colours.mjs`,
      )
      continue
    }
    const rootClass = roots[app]
    if (rootClass === null) continue

    const dir = join(examplesDir, app)
    const mainPath = ['src/main.ts', 'src/main.tsx']
      .map((entry) => join(dir, entry))
      .find((path) => existsSync(path))
    const cssPath = join(dir, 'src/app.css')
    const findings = []
    let examined = 0

    if (mainPath) {
      for (const style of templateStyles(readFileSync(mainPath, 'utf8'))) {
        examined += 1
        for (const finding of rawColours(style.css, style.line)) {
          findings.push({ file: relative(root, mainPath), ...finding })
        }
      }
    }

    if (existsSync(cssPath)) {
      const css = readFileSync(cssPath, 'utf8')
      const rules = cardRules(css, rootClass)
      examined += rules.length
      for (const rule of rules) {
        for (const finding of rawColours(rule.body, lineAt(css, rule.bodyIndex))) {
          findings.push({ file: relative(root, cssPath), ...finding })
        }
      }
    }

    if (examined === 0) {
      // A rename that hides the card from the check would otherwise read as a pass.
      problems.push(`${app}: no card styles for .${rootClass} in src/main.ts(x) or src/app.css`)
      continue
    }

    for (const finding of findings) {
      problems.push(
        `${finding.file}:${finding.line + 1}: ${finding.property} uses ${finding.hex} outside var(--swl-color-…)`,
      )
    }
  }

  return { problems }
}

function main() {
  const { problems } = checkExampleColours()
  if (problems.length > 0) {
    console.error(`Example card colours outside the palette (${problems.length}):\n`)
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    process.exit(1)
  }
  console.log('Example card colours OK (every card colour is a palette token).')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
