/**
 * Keeps `docs/reference/a11y-audit.md` honest about what the browser suite
 * actually does.
 *
 * The audit page records results, not intentions: a tag list, a test count, a
 * conformance count and a page count. Those numbers go stale the moment a spec
 * gains a test or the axe tag set changes, and a wrong number in an audit is
 * worse than no number. This compares the page with the code, and with the JSON
 * report Playwright writes during the nightly run, so the claim and the run cannot
 * drift apart unnoticed.
 *
 * It also compares the two runs of one suite, test for test: the docs site in
 * Chromium and WebKit, and the tag-built archive each engine drives separately.
 * Two invocations that each ran a different subset would both pass on their own.
 *
 * Usage:
 *   pnpm audit:docs              # after `pnpm e2e`
 *   pnpm audit:docs --webkit     # after `pnpm e2e:webkit`
 *   pnpm audit:docs --examples   # after `pnpm e2e:examples`
 *   pnpm audit:docs --docs       # after `pnpm e2e:docs`
 *   pnpm audit:docs --docs-webkit # after the WebKit half of `pnpm e2e:docs`
 *   pnpm audit:docs --archive    # after the tag job's two archive runs
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DEFAULT_ARCHIVE_DIR, readManifest } from './check-archive.mjs'

const DOC = 'docs/reference/a11y-audit.md'
const AXE = 'e2e/axe.ts'
const CONFORMANCE = 'e2e/binding-conformance.spec.ts'
const CONFORMANCE_APP = 'examples/conformance/vite.config.ts'
const EXAMPLES = 'e2e/examples/example-apps.spec.ts'
const ANDROID_WORKFLOW = '.github/workflows/android.yml'
const IOS_WORKFLOW = '.github/workflows/ios.yml'
const IOS_UITEST = 'examples/books-expo/uitest/SmokeUITests.swift'
const GESTURES_KEYBOARD = 'packages/gestures/src/keyboard.ts'
const GESTURES_INTENT = 'packages/gestures/src/intent.ts'
const I18N = 'packages/i18n/src/index.ts'
const NATIVE_GUIDE = 'docs/guides/react-native.md'
const NATIVE_EXAMPLE = 'examples/books-expo/README.md'
const NATIVE_STATUS = 'docs/reference/binding-status.md'
const NATIVE_MANUAL = 'docs/reference/a11y-manual-script.md'
const ACCESSIBILITY_GUIDE = 'docs/guides/accessibility.md'
const I18N_GUIDE = 'docs/reference/i18n.md'
const REACT_PROPS = 'packages/react/src/index.tsx'
const EXPO_APP = 'examples/books-expo/src/App.tsx'
const REPORTS = {
  fixtures: 'test-results/audit-fixtures.json',
  webkit: 'test-results/audit-webkit.json',
  examples: 'test-results/audit-examples.json',
  docs: 'test-results/audit-docs-site.json',
  docsWebkit: 'test-results/audit-docs-site-webkit.json',
}

/** Every backticked token on the line that lists the axe tag set. */
function claimedTags(markdown) {
  const line = markdown.split('\n').find((text) => text.includes('with the tags'))
  if (!line) return undefined
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1])
}

/** The first capture of `pattern`, as a number. */
function number(markdown, pattern) {
  const match = markdown.match(pattern)
  return match ? Number(match[1]) : undefined
}

/** `N/N <unit>` claims must agree with themselves; returns N or undefined. */
function ratio(markdown, pattern, unit) {
  const match = markdown.match(pattern)
  if (!match) return undefined
  return { value: Number(match[1]), total: Number(match[2]), unit }
}

const NUMBER_WORDS = new Map([
  ['one', 1],
  ['two', 2],
  ['three', 3],
  ['four', 4],
  ['five', 5],
  ['six', 6],
  ['seven', 7],
  ['eight', 8],
  ['nine', 9],
  ['ten', 10],
])

/** A count the page states in prose (`five`, or `5`), from `pattern`'s capture. */
function counted(markdown, pattern) {
  const match = markdown.match(pattern)
  if (!match) return undefined
  const word = match[1].toLowerCase()
  const value = NUMBER_WORDS.get(word) ?? Number(word)
  return Number.isInteger(value) ? value : undefined
}

/** The pages the conformance app builds: one per binding plus the SSR page. */
function codedFixturePages(source) {
  const input = source.match(/input:\s*\{([\s\S]*?)\n\s*\}/)
  if (!input) return undefined
  return [...input[1].matchAll(/\.html/g)].length
}

/** The bindings `e2e/binding-conformance.spec.ts` drives. */
function codedBindings(source) {
  const array = source.match(/const FIXTURES\s*=\s*\[([^\]]*)\]/)
  if (!array) return undefined
  return [...array[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
}

/**
 * Every backticked token on the accessibility guide's axe line. The guide repeats
 * the tag set the audit page records, so the two must name the same rules.
 */
function guideTags(markdown) {
  const line = markdown.split('\n').find((text) => text.includes('runs with the'))
  if (!line) return undefined
  // Start after the phrase: the guide backticks the tool's own name before it.
  const listed = line.slice(line.indexOf('runs with the'))
  return [...listed.matchAll(/`([^`]+)`/g)].map((match) => match[1])
}

const KEY_SYMBOLS = new Map([
  ['ArrowLeft', '←'],
  ['ArrowRight', '→'],
  ['ArrowUp', '↑'],
  ['ArrowDown', '↓'],
])

/** The guide's keyboard table as `key → action`. */
function guideKeyboard(markdown) {
  const section = markdown.match(/## Keyboard map[^\n]*\n([\s\S]*?)\n## /)
  if (!section) return undefined
  return new Map(
    [...section[1].matchAll(/^\| `([^`]+)` \| ([a-z]+) \|$/gm)].map((match) => [
      match[1],
      match[2],
    ]),
  )
}

/** The arrows the binding maps, and the undo letter it defaults to. */
function codedKeyboard({ keyboard, intent }) {
  const keymap = frozenEntries(keyboard, 'DEFAULT_KEYMAP')
  const actions = frozenEntries(intent, 'DEFAULT_DIRECTION_ACTIONS')
  const undo = keyboard.match(/undoKey \?\? '(\w)'/)
  if (!keymap || !actions || !undo) return undefined
  const rows = new Map()
  for (const [key, direction] of keymap) {
    const symbol = KEY_SYMBOLS.get(key)
    const action = actions.get(direction)
    if (!symbol || !action) return undefined
    rows.set(symbol, action)
  }
  return { rows, undo: undo[1] }
}

/** The props `SwipeDeckProps` declares. */
function propNames(source) {
  const block = source.match(/interface SwipeDeckProps \{([\s\S]*?)\n\}/)
  if (!block) return undefined
  return [...block[1].matchAll(/^\s*(\w+)\??:/gm)].map((match) => match[1])
}

/** The props the i18n reference's `<SwipeDeck … />` example passes. */
function exampleProps(markdown) {
  const tag = markdown.match(/<SwipeDeck\b([^>]*)\/>/)
  if (!tag) return undefined
  return [...tag[1].matchAll(/(\w+)=/g)].map((match) => match[1])
}

/** The sample line the guide shows after "live region announces". */
function announcementSample(markdown) {
  const block = markdown.match(/live region announces[\s\S]*?```text\n([^\n]+)\n```/)
  if (!block) return undefined
  return block[1]
}

/** True when `sample` is `template` with its placeholders filled in. */
function fitsTemplate(template, sample) {
  const pattern = template
    .split(/(\{\w+\})/)
    .map((part) => {
      if (part === '{title}') return '(.+)'
      if (part === '{position}') return '(\\d+)'
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('')
  return new RegExp(`^${pattern}$`).test(sample)
}

/** The tags `e2e/axe.ts` runs. */
function codedTags(source) {
  const array = source.match(/WCAG_TAGS\s*=\s*\[([^\]]*)\]/)
  if (!array) return undefined
  return [...array[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
}

/** The number of checks each binding reports in `e2e/binding-conformance.spec.ts`. */
function codedConformanceChecks(source) {
  const match = source.match(/checks:\s*(\d+)/)
  return match ? Number(match[1]) : undefined
}

/**
 * The example apps `e2e/examples/example-apps.spec.ts` scans. An app entry is
 * `{ name: '…', port: … }`; a locator's `{ name: '…' }` names an element, not a
 * page, so it must not inflate the count the audit page records.
 */
function codedExampleApps(source) {
  return [...source.matchAll(/name:\s*'([^']+)'\s*,\s*port:\s*\d+/g)].map((match) => match[1])
}

/**
 * The title every page-scanning test in the example suite carries. A test that
 * checks something else — a URL, a Back button — runs in the same suite and is
 * not a page, so the count the page records must not include it.
 */
function codedAuditTitle(source) {
  const match = source.match(/AUDIT_TITLE\s*=\s*'([^']+)'/)
  return match ? match[1] : undefined
}

/**
 * The smoke script a native workflow runs. The audit page names the workflow, not
 * the script, so the count is read through the job that actually executes it.
 */
function nativeScript(workflow) {
  const match = workflow.match(/bash\s+(examples\/books-expo\/scripts\/[\w.-]+)/)
  return match ? match[1] : undefined
}

/** The labelled-control minimum `android-smoke.sh` enforces. */
function androidMinimum(source) {
  const match = source.match(/-lt\s+(\d+)/)
  return match ? Number(match[1]) : undefined
}

/** The labelled-control minimum the iOS UI test waits for. */
function iosMinimum(source) {
  const match = source.match(/buttons\.count\s*>=\s*(\d+)/)
  return match ? Number(match[1]) : undefined
}

/** The labels the native paragraph lists, in the order it names them. */
function nativeLabels(markdown) {
  const paragraph = markdown.match(/Both print the same [\s\S]*?\n\n/)
  if (!paragraph) return []
  return [...paragraph[0].matchAll(/`([^`]+ \([^`)]+\))`/g)].map((match) => match[1])
}

/** The keys the i18n reference's table lists, from its backticked cells. */
function documentedKeys(markdown) {
  const section = markdown.match(/## Keys\n([\s\S]*?)\n## /)
  if (!section) return undefined
  return [...section[1].matchAll(/`([a-z]+\.[a-zA-Z]+)`/g)].map((match) => match[1])
}

/** The keys `en` in `packages/i18n/src/index.ts` defines. */
function catalogKeys(source) {
  const match = source.match(/export const en[^=]*=\s*Object\.freeze\(\{([\s\S]*?)\n\}\)/)
  if (!match) return undefined
  return [...match[1].matchAll(/'([^']+)':/g)].map((entry) => entry[1])
}

/** The entries of an `Object.freeze({ key: 'value' })` declaration. */
function frozenEntries(source, name) {
  const match = source.match(new RegExp(`${name}[^=]*=\\s*Object\\.freeze\\(\\{([\\s\\S]*?)\\}\\)`))
  if (!match) return undefined
  return new Map([...match[1].matchAll(/(\w+):\s*'([^']+)'/g)].map((entry) => [entry[1], entry[2]]))
}

/**
 * The labels the native deck exposes, from the code that builds its buttons: one
 * per gesture direction with the shortcut letter, plus the undo control's
 * translated label.
 */
function nativeLabelSet({ keyboard, intent, i18n }) {
  const actions = frozenEntries(intent, 'DEFAULT_DIRECTION_ACTIONS')
  const labels = frozenEntries(keyboard, 'ACTION_LABELS')
  const keymap = frozenEntries(keyboard, 'DEFAULT_KEYMAP')
  const order = keyboard.match(/const directions:\s*SwipeDirection\[\]\s*=\s*\[([^\]]*)\]/)
  const undo = i18n.match(/'deck\.undoAria':\s*'([^']+)'/)
  if (!actions || !labels || !keymap || !order || !undo) return undefined

  const shortcuts = new Map()
  for (const [key, direction] of keymap) {
    if (!shortcuts.has(direction)) shortcuts.set(direction, key.replace('Arrow', ''))
  }
  const exposed = []
  for (const entry of order[1].matchAll(/'([^']+)'/g)) {
    const label = labels.get(actions.get(entry[1]))
    const shortcut = shortcuts.get(entry[1])
    if (label === undefined || shortcut === undefined) return undefined
    exposed.push(`${label} (${shortcut})`)
  }
  return new Set([...exposed, undo[1]])
}

/** The specs in a run whose title carries the audit marker. */
function auditedTests(report, marker) {
  let count = 0
  const walk = (suites = []) => {
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) {
        if (String(spec.title ?? '').includes(marker)) count += 1
      }
      walk(suite.suites ?? [])
    }
  }
  walk(report?.suites)
  return count
}

/** Tests the report says were skipped, with the file each one came from. */
function skippedTests(report) {
  const skipped = []
  const walk = (suites = []) => {
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) {
        for (const test of spec.tests ?? []) {
          if (test.status === 'skipped') {
            skipped.push({ file: spec.file ?? suite.file, title: spec.title })
          }
        }
      }
      walk(suite.suites ?? [])
    }
  }
  walk(report?.suites)
  return skipped
}

/**
 * Every test in a report as `file::title`, with a repeated title counted rather
 * than collapsed: two engines can run the same number of tests and still not have
 * run the same ones.
 */
function testNames(report) {
  const names = new Map()
  const walk = (suites = []) => {
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) {
        const key = `${spec.file ?? suite.file ?? '?'}::${spec.title}`
        names.set(key, (names.get(key) ?? 0) + 1)
      }
      walk(suite.suites ?? [])
    }
  }
  walk(report?.suites)
  return names
}

/** What Playwright's JSON reporter says a run did. */
function runStats(report) {
  const stats = report?.stats ?? {}
  return {
    expected: Number(stats.expected ?? 0),
    unexpected: Number(stats.unexpected ?? 0),
    skipped: Number(stats.skipped ?? 0),
    flaky: Number(stats.flaky ?? 0),
  }
}

/** Tests one report holds that the other lacks, named rather than counted. */
function onlyIn(left, right, label, engine, other) {
  const problems = []
  for (const [key, count] of left) {
    if ((right.get(key) ?? 0) >= count) continue
    const [file, ...title] = key.split('::')
    problems.push(`${label}: "${title.join('::')}" (${file}) ran in ${engine} but not in ${other}`)
  }
  return problems
}

/**
 * Two runs of one suite, compared: no failure or skip on either side, the same
 * tests in both, and neither report empty. Each engine runs its own
 * `playwright test` invocation, so matching counts are not evidence of a
 * matching suite.
 */
export function compareRuns(chromium, webkit, label = 'archive runs') {
  const problems = []
  for (const [engine, report] of [
    ['Chromium', chromium],
    ['WebKit', webkit],
  ]) {
    const stats = runStats(report)
    if (stats.unexpected > 0) {
      problems.push(
        `${label}: ${stats.unexpected} test${stats.unexpected === 1 ? '' : 's'} failed in ${engine}`,
      )
    }
    if (stats.skipped > 0) {
      // Named when the report says which test sat out, and counted otherwise;
      // a skip neither engine has a reason for is the thing worth reading.
      const skipped = skippedTests(report)
      for (const test of skipped) {
        problems.push(`${label}: "${test.title}" (${test.file}) skipped in ${engine}`)
      }
      if (stats.skipped > skipped.length) {
        problems.push(
          `${label}: ${stats.skipped} test${stats.skipped === 1 ? '' : 's'} skipped in ${engine}`,
        )
      }
    }
    if (testNames(report).size === 0) problems.push(`${label}: the ${engine} report holds no tests`)
  }
  const chromiumNames = testNames(chromium)
  const webkitNames = testNames(webkit)
  problems.push(...onlyIn(chromiumNames, webkitNames, label, 'Chromium', 'WebKit'))
  problems.push(...onlyIn(webkitNames, chromiumNames, label, 'WebKit', 'Chromium'))
  return problems
}

/**
 * Compare the audit page with the suite and, when given one, with a run report.
 *
 * `report` is the parsed JSON Playwright writes; tests inject it so they never
 * need a browser.
 */
export function checkAuditDocs(
  root,
  { report, chromium, examples = false, docs = false, docsWebkit = false, webkit = false } = {},
) {
  const problems = []
  const markdown = readFileSync(join(root, DOC), 'utf8')
  const suite = docs || docsWebkit ? 'docs' : examples ? 'example' : 'fixture'

  const tags = claimedTags(markdown)
  const axeTags = codedTags(readFileSync(join(root, AXE), 'utf8'))
  if (!tags) {
    problems.push(`${DOC}: no "with the tags" list to compare the axe rule set against`)
  } else if (!axeTags) {
    problems.push(`${AXE}: no WCAG_TAGS array to compare the audit page against`)
  } else if (tags.join(',') !== axeTags.join(',')) {
    problems.push(`${DOC} lists axe tags ${tags.join(', ')}; ${AXE} runs ${axeTags.join(', ')}`)
  }

  // The guide beside the audit states the same tag set. A rule added to `axe.ts`
  // would leave the guide promising a scan narrower than the one that runs.
  const guideTagList = guideTags(readFileSync(join(root, ACCESSIBILITY_GUIDE), 'utf8'))
  if (!guideTagList) {
    problems.push(
      `${ACCESSIBILITY_GUIDE}: no "axe runs with the" tag list to compare the axe rule set against`,
    )
  } else if (axeTags && guideTagList.join(',') !== axeTags.join(',')) {
    problems.push(
      `${ACCESSIBILITY_GUIDE} lists axe tags ${guideTagList.join(', ')}; ${AXE} runs ${axeTags.join(', ')}`,
    )
  }

  // The i18n reference is the table a translator copies. It says `en` exports
  // exactly this set, so a key added to the catalog but not here leaves a
  // translation missing a string the binding renders.
  const listedKeys = documentedKeys(readFileSync(join(root, I18N_GUIDE), 'utf8'))
  const exportedKeys = catalogKeys(readFileSync(join(root, I18N), 'utf8'))
  if (!listedKeys) {
    problems.push(`${I18N_GUIDE}: no "## Keys" table to compare the catalog against`)
  } else if (!exportedKeys) {
    problems.push(`${I18N}: no \`en\` catalog to compare the i18n table against`)
  } else {
    const missing = exportedKeys.filter((key) => !listedKeys.includes(key))
    const extra = listedKeys.filter((key) => !exportedKeys.includes(key))
    if (missing.length > 0) {
      problems.push(
        `${I18N_GUIDE} omits keys the \`en\` catalog defines: ${missing.map((key) => `\`${key}\``).join(', ')}`,
      )
    }
    if (extra.length > 0) {
      problems.push(
        `${I18N_GUIDE} lists keys the \`en\` catalog does not define: ${extra.map((key) => `\`${key}\``).join(', ')}`,
      )
    }
  }

  // The example teaches the prop names, so a renamed prop would leave every
  // reader's first attempt failing type-check.
  const examplePropList = exampleProps(readFileSync(join(root, I18N_GUIDE), 'utf8'))
  const declaredProps = propNames(readFileSync(join(root, REACT_PROPS), 'utf8'))
  if (!examplePropList) {
    problems.push(`${I18N_GUIDE}: no "<SwipeDeck … />" example to compare with the binding's props`)
  } else if (!declaredProps) {
    problems.push(`${REACT_PROPS}: no SwipeDeckProps interface to compare the i18n example against`)
  } else {
    const undeclared = examplePropList.filter((prop) => !declaredProps.includes(prop))
    if (undeclared.length > 0) {
      problems.push(
        `${I18N_GUIDE}'s example passes props the binding does not declare: ${undeclared.map((prop) => `\`${prop}\``).join(', ')}`,
      )
    }
  }

  // The keyboard map is repeated from the binding, and it had drifted: the guide
  // said Z undid the last swipe while the controller has always used u.
  const accessibilityGuide = readFileSync(join(root, ACCESSIBILITY_GUIDE), 'utf8')
  const guideKeys = guideKeyboard(accessibilityGuide)
  const codedKeys = codedKeyboard({
    keyboard: readFileSync(join(root, GESTURES_KEYBOARD), 'utf8'),
    intent: readFileSync(join(root, GESTURES_INTENT), 'utf8'),
  })
  if (!guideKeys) {
    problems.push(
      `${ACCESSIBILITY_GUIDE}: no "## Keyboard map" table to compare the binding against`,
    )
  } else if (!codedKeys) {
    problems.push(
      `${GESTURES_KEYBOARD}: no keymap and undo key to compare the keyboard table against`,
    )
  } else {
    for (const [symbol, action] of codedKeys.rows) {
      const stated = guideKeys.get(symbol)
      if (stated === undefined) {
        problems.push(
          `${ACCESSIBILITY_GUIDE} has no ${symbol} row; the binding maps ${symbol} to ${action}`,
        )
      } else if (stated !== action) {
        problems.push(
          `${ACCESSIBILITY_GUIDE} maps ${symbol} to ${stated}; the binding maps ${symbol} to ${action}`,
        )
      }
    }
    const undoRow = [...guideKeys].find(([, action]) => action === 'undo')
    if (!undoRow) {
      problems.push(`${ACCESSIBILITY_GUIDE}: the keyboard map has no undo row`)
    } else if (undoRow[0].toLowerCase() !== codedKeys.undo.toLowerCase()) {
      problems.push(
        `${ACCESSIBILITY_GUIDE} maps ${undoRow[0]} to undo; ${GESTURES_KEYBOARD} uses ${codedKeys.undo}`,
      )
    }
    // The announcement is one template with the card's title and position; the
    // page used to show a richer sentence no binding ever renders.
    const announce = readFileSync(join(root, I18N), 'utf8').match(/'deck\.announce':\s*'([^']+)'/)
    const sample = announcementSample(accessibilityGuide)
    if (!sample) {
      problems.push(
        `${ACCESSIBILITY_GUIDE}: no announcement example after "live region announces" to compare with the template`,
      )
    } else if (!announce) {
      problems.push(`${I18N}: no 'deck.announce' template to compare the announcement example with`)
    } else if (!fitsTemplate(announce[1], sample)) {
      problems.push(
        `${ACCESSIBILITY_GUIDE} announces ${JSON.stringify(sample)}; \`deck.announce\` is "${announce[1]}"`,
      )
    }

    const sentence = accessibilityGuide.match(/configured actions; `([^`]+)` undoes/)
    if (!sentence) {
      problems.push(`${ACCESSIBILITY_GUIDE}: no "N undoes" sentence to compare the undo key with`)
    } else if (sentence[1].toLowerCase() !== codedKeys.undo.toLowerCase()) {
      problems.push(
        `${ACCESSIBILITY_GUIDE} says ${sentence[1]} undoes; ${GESTURES_KEYBOARD} uses ${codedKeys.undo}`,
      )
    }
  }

  const conformance = ratio(markdown, /(\d+)\/(\d+) checks per binding/, 'checks')
  const checks = codedConformanceChecks(readFileSync(join(root, CONFORMANCE), 'utf8'))
  if (!conformance) {
    problems.push(`${DOC}: no "N/N checks per binding" result to compare`)
  } else if (conformance.value !== conformance.total) {
    problems.push(`${DOC} records ${conformance.value}/${conformance.total} conformance checks`)
  } else if (checks !== conformance.value) {
    problems.push(
      `${DOC} records ${conformance.value}/${conformance.total} conformance checks; ${CONFORMANCE} reports ${checks ?? 'none'}`,
    )
  }

  // Two counts stated in prose come from the suite rather than from a run: how
  // many fixture pages the conformance app builds, and how many bindings the
  // conformance spec drives. A new binding adds a page, so leaving either to the
  // reader is how a page written for four outlives a fifth.
  const fixturePageClaim = counted(markdown, /0 violations on all (\w+) fixture pages/)
  const fixturePages = codedFixturePages(readFileSync(join(root, CONFORMANCE_APP), 'utf8'))
  if (fixturePageClaim === undefined) {
    problems.push(`${DOC}: no "N fixture pages" result to compare the conformance app against`)
  } else if (fixturePages === undefined) {
    problems.push(`${CONFORMANCE_APP}: no build input to count the fixture pages from`)
  } else if (fixturePages !== fixturePageClaim) {
    problems.push(
      `${DOC} records ${fixturePageClaim} fixture pages; ${CONFORMANCE_APP} builds ${fixturePages}`,
    )
  }

  const bindingClaim = counted(markdown, /on each of the (\w+) bindings/)
  const bindings = codedBindings(readFileSync(join(root, CONFORMANCE), 'utf8'))
  if (bindingClaim === undefined) {
    problems.push(
      `${DOC}: no "on each of the N bindings" result to compare the conformance spec against`,
    )
  } else if (!bindings) {
    problems.push(`${CONFORMANCE}: no FIXTURES list to count the bindings from`)
  } else if (bindings.length !== bindingClaim) {
    problems.push(
      `${DOC} records ${bindingClaim} bindings; ${CONFORMANCE} drives ${bindings.length}`,
    )
  }

  // Two pages name how many fixture pages the browser suite drives. That number
  // is the binding list, not the conformance build's inputs, which also hold the
  // SSR page the suite does not scan.
  const pageClaims = [
    [NATIVE_MANUAL, /same (\w+) pages/],
    [ACCESSIBILITY_GUIDE, /against the (\w+) binding fixture pages/],
  ]
  for (const [path, pattern] of pageClaims) {
    const claim = counted(readFileSync(join(root, path), 'utf8'), pattern)
    if (claim === undefined) {
      problems.push(`${path}: no "N fixture pages" result to compare with the binding list`)
    } else if (bindings && claim !== bindings.length) {
      problems.push(
        `${path} records ${claim} fixture pages; ${CONFORMANCE} drives ${bindings.length}`,
      )
    }
  }

  // The native section records what the two weekly jobs print and what the deck
  // exposes. The labels come from the binding's own button builder, the minimum
  // from the scripts the jobs run: a renamed action or a raised threshold changes
  // the code before it changes this page.
  const nativeLabelClaim = counted(markdown, /same (\w+) labels/)
  const listedLabels = nativeLabels(markdown)
  const expectedLabels = nativeLabelSet({
    keyboard: readFileSync(join(root, GESTURES_KEYBOARD), 'utf8'),
    intent: readFileSync(join(root, GESTURES_INTENT), 'utf8'),
    i18n: readFileSync(join(root, I18N), 'utf8'),
  })
  if (nativeLabelClaim === undefined) {
    problems.push(`${DOC}: no "same N labels" result to compare with the native trees`)
  } else if (!expectedLabels) {
    problems.push(`${GESTURES_KEYBOARD}: no button labels to compare with the native trees`)
  } else {
    if (expectedLabels.size !== nativeLabelClaim) {
      problems.push(
        `${DOC} records ${nativeLabelClaim} native labels; the binding exposes ${expectedLabels.size}`,
      )
    }
    const missing = [...expectedLabels].filter((label) => !listedLabels.includes(label))
    const extra = listedLabels.filter((label) => !expectedLabels.has(label))
    if (missing.length > 0 || extra.length > 0) {
      const parts = []
      if (missing.length > 0) {
        parts.push(`missing ${missing.map((label) => `\`${label}\``).join(', ')}`)
      }
      if (extra.length > 0) {
        parts.push(`unexpected ${extra.map((label) => `\`${label}\``).join(', ')}`)
      }
      problems.push(`${DOC} lists native labels the binding does not expose: ${parts.join('; ')}`)
    }
  }

  const minimumClaim = counted(markdown, /fewer than (\w+) labelled\s+controls/)
  if (minimumClaim === undefined) {
    problems.push(
      `${DOC}: no "fewer than N labelled controls" result to compare the native jobs against`,
    )
  } else {
    const androidJob = nativeScript(readFileSync(join(root, ANDROID_WORKFLOW), 'utf8'))
    if (!androidJob) {
      problems.push(`${ANDROID_WORKFLOW}: no smoke script to read the label minimum from`)
    } else {
      const script = readFileSync(join(root, androidJob), 'utf8')
      const minimum = androidMinimum(script)
      if (minimum === undefined) {
        problems.push(`${androidJob}: no "-lt N" labelled-control minimum`)
      } else if (minimum !== minimumClaim) {
        problems.push(
          `${DOC} records a minimum of ${minimumClaim} labelled controls; ${androidJob} enforces ${minimum}`,
        )
      }

      // The job looks for the deck root by the label the app gives it; a rename
      // in `App.tsx` would leave the job looking for a string that no longer exists.
      const rootLabel = script.match(/content-desc="([^"]+)"/)
      const deckLabel = readFileSync(join(root, EXPO_APP), 'utf8').match(
        /<SwipeDeck[^>]*\blabel="([^"]+)"/,
      )
      if (!deckLabel) {
        problems.push(`${EXPO_APP}: no "<SwipeDeck label>" to compare the Android tree with`)
      } else if (!rootLabel) {
        problems.push(`${androidJob}: no 'content-desc="…"' deck root to compare`)
      } else if (rootLabel[1] !== deckLabel[1]) {
        problems.push(
          `${androidJob} looks for a "${rootLabel[1]}" deck root; ${EXPO_APP} labels it "${deckLabel[1]}"`,
        )
      }
    }

    const iosJob = nativeScript(readFileSync(join(root, IOS_WORKFLOW), 'utf8'))
    if (!iosJob) {
      problems.push(`${IOS_WORKFLOW}: no smoke script to read the label minimum from`)
    } else {
      const iosTest = readFileSync(join(root, IOS_UITEST), 'utf8')
      const minimum = iosMinimum(iosTest)
      if (minimum === undefined) {
        problems.push(`${IOS_UITEST}: no "buttons.count >= N" labelled-control minimum`)
      } else if (minimum !== minimumClaim) {
        problems.push(
          `${DOC} records a minimum of ${minimumClaim} labelled controls; ${IOS_UITEST} waits for ${minimum}`,
        )
      }

      // The iOS test also rejects an exposed control with no label, and two pages
      // say so. If the assertion goes, the pages would promise a check no job makes.
      const checksUnlabelled = /label\.isEmpty/.test(iosTest)
      const stating = [NATIVE_GUIDE, NATIVE_EXAMPLE].filter((path) =>
        /unlabelled|without a label/.test(readFileSync(join(root, path), 'utf8')),
      )
      if (checksUnlabelled) {
        for (const path of [NATIVE_GUIDE, NATIVE_EXAMPLE]) {
          if (!stating.includes(path)) {
            problems.push(
              `${path} does not say the iOS run fails on an unlabelled control; ${IOS_UITEST} checks label.isEmpty`,
            )
          }
        }
      } else if (stating.length > 0) {
        problems.push(`${IOS_UITEST}: no "label.isEmpty" check for an unlabelled control`)
      }
    }
  }

  // Two pages beside the audit repeat the native facts: the guide states the
  // label count and the minimum, the example README states the minimum once per
  // platform. They move with the binding and the jobs or they are wrong.
  const guide = readFileSync(join(root, NATIVE_GUIDE), 'utf8')
  const guideLabels = counted(guide, /same (\w+) labelled controls/)
  if (guideLabels === undefined) {
    problems.push(`${NATIVE_GUIDE}: no "same N labelled controls" result to compare`)
  } else if (expectedLabels && guideLabels !== expectedLabels.size) {
    problems.push(
      `${NATIVE_GUIDE} records ${guideLabels} labelled controls; the binding exposes ${expectedLabels.size}`,
    )
  }
  const guideMinimum = counted(guide, /fewer than (\w+) labelled\s+controls/)
  if (guideMinimum === undefined) {
    problems.push(`${NATIVE_GUIDE}: no "fewer than N labelled controls" result to compare`)
  } else if (minimumClaim !== undefined && guideMinimum !== minimumClaim) {
    problems.push(
      `${NATIVE_GUIDE} records a minimum of ${guideMinimum} labelled controls; ${DOC} records ${minimumClaim}`,
    )
  }

  const example = readFileSync(join(root, NATIVE_EXAMPLE), 'utf8')
  const exampleMinima = [
    ...example.matchAll(/at least (\w+) controls (?:expose|carry) labels/g),
  ].map((match) => match[1])
  if (exampleMinima.length === 0) {
    problems.push(`${NATIVE_EXAMPLE}: no "at least N controls ... labels" claim to compare`)
  } else if (minimumClaim !== undefined) {
    for (const word of exampleMinima) {
      const value = NUMBER_WORDS.get(word.toLowerCase()) ?? Number(word)
      if (value !== minimumClaim) {
        problems.push(
          `${NATIVE_EXAMPLE} records a minimum of ${value} labelled controls; ${DOC} records ${minimumClaim}`,
        )
      }
    }
  }

  // Two more pages state the same minimum: the binding-status summary and the
  // manual screen-reader script. A raised threshold has to reach them too.
  for (const path of [NATIVE_STATUS, NATIVE_MANUAL]) {
    const source = readFileSync(join(root, path), 'utf8')
    const claim = counted(source, /at\s+least (\w+)\s+controls carry labels/)
    if (claim === undefined) {
      problems.push(`${path}: no "at least N controls carry labels" result to compare`)
    } else if (minimumClaim !== undefined && claim !== minimumClaim) {
      problems.push(
        `${path} records a minimum of ${claim} labelled controls; ${DOC} records ${minimumClaim}`,
      )
    }
  }

  const pages = ratio(markdown, /(\d+)\/(\d+) pages, 0 violations/, 'pages')
  const examplesSource = readFileSync(join(root, EXAMPLES), 'utf8')
  const apps = codedExampleApps(examplesSource)
  const auditTitle = codedAuditTitle(examplesSource)
  if (examples && !auditTitle) {
    problems.push(`${EXAMPLES}: no AUDIT_TITLE to count the pages the run scanned`)
  }
  if (!pages) {
    problems.push(`${DOC}: no "N/N pages" result to compare`)
  } else if (pages.value !== pages.total) {
    problems.push(`${DOC} records ${pages.value}/${pages.total} example pages`)
  } else if (apps.length !== pages.value) {
    problems.push(`${DOC} records ${pages.value} example pages; ${EXAMPLES} defines ${apps.length}`)
  }

  // WebKit is the same fixture suite in Safari's engine, and the page records a
  // pass count rather than a fixture number: `N/N passed on <date>`, which has to
  // be the run's own test count. The WebKit config excludes what it cannot run
  // (`e2e/touch-gestures.spec.ts`) instead of skipping it.
  if (webkit) {
    const claimed = ratio(markdown, /(\d+)\/(\d+) passed on \d{4}-\d{2}-\d{2}/, 'tests')
    if (!claimed) {
      problems.push(`${DOC}: no "N/N passed on <date>" WebKit result to compare the run against`)
    } else if (claimed.value !== claimed.total) {
      problems.push(`${DOC} records ${claimed.value}/${claimed.total} WebKit tests`)
    }
    if (!report) {
      problems.push('no WebKit run report to compare; run pnpm e2e:webkit first')
      return { problems }
    }

    const stats = runStats(report)
    if (stats.unexpected > 0) {
      problems.push(
        `WebKit run: ${stats.unexpected} test${stats.unexpected === 1 ? '' : 's'} failed`,
      )
    }
    if (stats.skipped > 0) {
      problems.push(
        `WebKit run: ${stats.skipped} test${stats.skipped === 1 ? '' : 's'} skipped; the WebKit config excludes what it cannot run rather than skipping it`,
      )
    }
    if (claimed && stats.expected !== claimed.total) {
      problems.push(
        `${DOC} records ${claimed.total} WebKit tests; the WebKit run executed ${stats.expected}`,
      )
    }

    // The page says how many tap checks Safari's half runs. The suite's own
    // titles carry the word, so the run is the count rather than a transcription.
    const tapClaim = counted(markdown, /(\w+) tap checks/)
    const taps = auditedTests(report, 'tap')
    if (tapClaim === undefined) {
      problems.push(`${DOC}: no "N tap checks" result to compare the WebKit run against`)
    } else if (taps !== tapClaim) {
      problems.push(`${DOC} records ${tapClaim} tap checks; the WebKit run drove ${taps}`)
    }
    return { problems }
  }

  // The docs site has its own suite and its own report; it records a size rather
  // than fixture counts, and it builds its own archive, so no test in it has a
  // reason to skip. The suite runs in Chromium and WebKit, so each engine's report
  // is compared with the same count the page records, and the WebKit run with the
  // Chromium one test for test: the same size is not the same suite.
  if (docs || docsWebkit) {
    const label = docsWebkit ? 'docs WebKit run' : 'docs run'
    const run = docsWebkit ? 'the WebKit docs run' : 'the docs run'
    const claimed = number(markdown, /(\d+) tests in the docs suite/)
    if (claimed === undefined) {
      problems.push(`${DOC}: no "N tests in the docs suite" result to compare ${run} against`)
    }

    // The page records the size of the archived copy too, and that number comes
    // from the build rather than from a run: `docs:archive` writes a manifest
    // beside the copy it just built, and the page's count has to be that build's.
    // A page added or removed in the docs tree changes it without changing a test.
    const archivePages = number(markdown, /(\d+) pages, one per markdown page/)
    const archive = readManifest(join(root, DEFAULT_ARCHIVE_DIR))
    if (archivePages === undefined) {
      problems.push(
        `${DOC}: no "N pages, one per markdown page" result to compare the built archive against`,
      )
    } else if (!archive) {
      problems.push(
        `${DEFAULT_ARCHIVE_DIR}: no archive manifest to count its pages; run pnpm e2e:docs first`,
      )
    } else if (archive.pages.length !== archivePages) {
      problems.push(
        `${DOC} records ${archivePages} archive pages; the archive built ${archive.pages.length}`,
      )
    }
    if (!report) {
      problems.push(
        docsWebkit
          ? 'no docs WebKit run report to compare; run the WebKit docs config first'
          : 'no docs run report to compare; run pnpm e2e:docs first',
      )
      return { problems }
    }

    const stats = runStats(report)
    // The site job runs the whole docs suite twice, so its two reports are
    // compared with the same rules the tag job's archive reports get: a failure
    // or a skip on either side, a report that holds nothing, and every test
    // named in both. The count check below cannot see a Chromium run that failed
    // a test it still counted.
    if (docsWebkit) {
      if (!chromium) {
        problems.push(
          'no Chromium docs report to compare the WebKit run with; run pnpm e2e:docs first',
        )
        return { problems }
      }
      problems.push(...compareRuns(chromium, report, 'docs runs'))
    } else {
      if (stats.unexpected > 0) {
        problems.push(
          `${label}: ${stats.unexpected} test${stats.unexpected === 1 ? '' : 's'} failed`,
        )
      }
      // A skip is named rather than counted: the count says nothing about which
      // test sat the run out, and the archive the suite needs is built every run.
      const skipped = skippedTests(report)
      if (stats.skipped > skipped.length) {
        problems.push(`${label}: ${stats.skipped} tests skipped; nothing in the docs suite skips`)
      }
      for (const test of skipped) {
        problems.push(
          `${label}: "${test.title}" (${test.file}) skipped; nothing in the docs suite skips`,
        )
      }
    }
    // A retried test that passed is still part of the run; only an unexpected
    // result is a failure, and that is checked separately above.
    const executed = stats.expected + stats.flaky + stats.skipped
    if (claimed !== undefined && executed !== claimed) {
      problems.push(
        `${DOC} records ${claimed} tests in the docs suite; ${run} executed ${executed}`,
      )
    }
    return { problems }
  }

  const documented = examples ? pages?.value : number(markdown, /(\d+) tests, all\s+passing/)
  if (documented === undefined) {
    problems.push(
      `${DOC}: no "${examples ? 'N/N pages' : 'N tests, all passing'}" result to compare the run against`,
    )
  }

  if (!report) {
    problems.push(
      `no ${suite} run report to compare; run pnpm e2e${examples ? ':examples' : ''} first`,
    )
    return { problems }
  }

  const stats = runStats(report)
  if (stats.unexpected > 0) {
    problems.push(
      `${suite} run: ${stats.unexpected} test${stats.unexpected === 1 ? '' : 's'} failed`,
    )
  }
  if (stats.skipped > 0) {
    problems.push(`${suite} run: ${stats.skipped} test${stats.skipped === 1 ? '' : 's'} skipped`)
  }
  if (!examples && documented !== undefined && stats.expected !== documented) {
    problems.push(
      `${DOC} records ${documented} fixture tests; the fixture run executed ${stats.expected}`,
    )
  }
  // An example run holds page scans and other checks alike, so what it proves
  // about the page count is the specs whose title says they scan a page.
  if (examples && documented !== undefined && auditTitle !== undefined) {
    const scanned = auditedTests(report, auditTitle)
    if (scanned !== documented) {
      problems.push(
        `${DOC} records ${documented} example pages; the example run scanned ${scanned}`,
      )
    }
  }

  return { problems }
}

/** Read the report at `path`, if the run wrote one. */
function readReport(path) {
  if (!existsSync(path)) return undefined
  return JSON.parse(readFileSync(path, 'utf8'))
}

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter(
    (arg) => !['--examples', '--docs', '--docs-webkit', '--webkit', '--archive'].includes(arg),
  )
  if (unknown.length > 0) {
    console.error(`Unknown argument${unknown.length === 1 ? '' : 's'}: ${unknown.join(' ')}`)
    console.error('Usage: pnpm audit:docs [--webkit|--examples|--docs|--docs-webkit|--archive]')
    process.exit(2)
  }

  const webkit = args.includes('--webkit')
  const examples = args.includes('--examples')
  const docs = args.includes('--docs')
  const docsWebkit = args.includes('--docs-webkit')
  const archive = args.includes('--archive')
  if ([webkit, examples, docs, docsWebkit, archive].filter(Boolean).length > 1) {
    console.error('Use one of --webkit, --examples, --docs, --docs-webkit or --archive.')
    process.exit(2)
  }

  // The tag job drives the tag-built copy with one `playwright test` per engine,
  // so nothing else compares those two runs; each report is written by the same
  // configs the docs run uses, and an empty side is a missing run, not a match.
  if (archive) {
    const chromiumRun = readReport(join(process.cwd(), REPORTS.docs))
    const webkitRun = readReport(join(process.cwd(), REPORTS.docsWebkit))
    const problems = []
    if (!chromiumRun) {
      problems.push('no Chromium archive report to compare; run the Chromium archive specs first')
    }
    if (!webkitRun) {
      problems.push('no WebKit archive report to compare; run the WebKit archive specs first')
    }
    if (chromiumRun && webkitRun) problems.push(...compareRuns(chromiumRun, webkitRun))
    if (problems.length > 0) {
      console.error('The two archive runs do not match:\n')
      for (const problem of problems) console.error(`  ✗ ${problem}`)
      process.exit(1)
    }
    console.log(
      'Archive runs match: Chromium and WebKit drove the same archived tests, and neither skipped one.',
    )
    return
  }

  const suite = docsWebkit
    ? 'docsWebkit'
    : docs
      ? 'docs'
      : webkit
        ? 'webkit'
        : examples
          ? 'examples'
          : 'fixtures'
  const report = readReport(join(process.cwd(), REPORTS[suite]))
  // The WebKit run is checked against the Chromium one, so it needs both.
  const chromium = docsWebkit ? readReport(join(process.cwd(), REPORTS.docs)) : undefined
  const { problems } = checkAuditDocs(process.cwd(), {
    ...(report ? { report } : {}),
    ...(chromium ? { chromium } : {}),
    webkit,
    examples,
    docs,
    docsWebkit,
  })

  if (problems.length > 0) {
    console.error('The accessibility audit page does not match the suite:\n')
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    process.exit(1)
  }

  if (docsWebkit) {
    console.log(
      'Audit docs match the WebKit docs run: it ran the same tests as the Chromium run, the number the page records, and skipped none.',
    )
    return
  }
  if (docs) {
    console.log(
      'Audit docs match the docs suite: the run executed the tests the page records, and skipped none.',
    )
    return
  }
  if (webkit) {
    console.log(
      'Audit docs match the WebKit run: the run executed the tests the page records, and skipped none.',
    )
    return
  }
  console.log(
    examples
      ? 'Audit docs match the suite: the example run scanned every page the page records.'
      : 'Audit docs match the suite: the fixture run executed the tests, axe tags and conformance checks the page records.',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
