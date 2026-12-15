import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { checkAuditDocs, compareRuns } from './check-audit-docs.mjs'

const DOC = `# Accessibility audit

Run on 2026-11-27, Chromium, \`PLAYWRIGHT_CHANNEL=chrome pnpm e2e\` — 24 tests, all
passing.

**axe**, with the tags \`wcag2a\`, \`wcag2aa\`, \`wcag21a\`, \`wcag21aa\` and \`wcag22aa\`:

- 0 violations on all five fixture pages.
- **Binding conformance.** 7/7 checks per binding in the same run.
- **Behavioural checks**, on each of the four bindings, and eight tap checks.

Both print the same five labels from the platform's accessibility tree —
\`Dislike (Left)\`, \`Later (Down)\`, \`Like (Right)\`, \`Superlike (Up)\` and
\`Undo last swipe (U)\` — and fail if fewer than three labelled controls appear.

Last run 2026-11-27: 4/4 pages, 0 violations.

The suite is 36 tests in the docs suite, and none of them skip.

The archive reports 75 pages, one per markdown page, on the last build.

WebKit: 33/33 passed on 2026-12-07.
`

const AXE = `export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const`

const CONFORMANCE = `const FIXTURES = ['react', 'element', 'vue', 'svelte'] as const

expect(report).toEqual({ binding: name, checks: 7 })`

const VITE_APP = `export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        react: page('./react.html'),
        element: page('./element.html'),
        vue: page('./vue.html'),
        svelte: page('./svelte.html'),
        ssr: page('./ssr.html'),
      },
    },
  },
})`

const ANDROID_WORKFLOW = `steps:
  - name: Run the scripted swipe on an emulator
    with:
      script: bash examples/books-expo/scripts/android-smoke.sh`

const IOS_WORKFLOW = `steps:
  - name: Build, install and launch on a simulator
    run: bash examples/books-expo/scripts/ios-smoke.sh`

const ANDROID_SMOKE = `if ! grep -q 'content-desc="Book deck"' ui.xml; then
  exit 1
fi
COUNT=3
if [ "$COUNT" -lt 3 ]; then
  echo "::error::only $COUNT labelled controls in the accessibility tree"
fi`

const IOS_SMOKE = `ruby scripts/add-uitest-target.rb`

const IOS_UITEST = `let ready = NSPredicate { _, _ in app.buttons.count >= 3 }
XCTAssertFalse(label.isEmpty, "a control is exposed without a label")`

const GESTURES_KEYBOARD = `export const DEFAULT_KEYMAP: Readonly<Record<string, SwipeDirection>> = Object.freeze({
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
})

export const ACTION_LABELS: Readonly<Record<string, string>> = Object.freeze({
  like: 'Like',
  dislike: 'Dislike',
  superlike: 'Superlike',
  later: 'Later',
  skip: 'Skip',
  undo: 'Undo',
})

  const directions: SwipeDirection[] = ['left', 'right', 'up', 'down']

  const undoKey = options.undoKey ?? 'u'
`

const GESTURES_INTENT = `export const DEFAULT_DIRECTION_ACTIONS: Readonly<Record<SwipeDirection, SwipeAction>> =
  Object.freeze({
    right: 'like',
    left: 'dislike',
    up: 'superlike',
    down: 'later',
  })`

const I18N = `export const en = Object.freeze({
  'deck.undoAria': 'Undo last swipe (U)',
  'deck.announce': '{title}, card {position}',
})`

const NATIVE_GUIDE = `Both green — the run reported the same five labelled controls the Android
tree shows, failing if fewer than three labelled controls appear or any control is unlabelled.
`

const NATIVE_EXAMPLE = `- Android fails unless at least three controls expose labels.
- iOS fails unless at least three controls carry labels and no control is unlabelled.
`

const ACCESSIBILITY_GUIDE = `axe runs with the \`wcag2a\`, \`wcag2aa\`, \`wcag21a\`, \`wcag21aa\` and \`wcag22aa\`
tags against the four binding fixture pages in the \`e2e\` workflow.

| Every action has a keyboard shortcut | Arrow keys map to the configured actions; \`U\` undoes |

## Keyboard map (default)

| Key | Action |
|---|---|
| \`←\` | dislike |
| \`→\` | like |
| \`↑\` | superlike |
| \`↓\` | later |
| \`U\` | undo |
| \`Tab\` / \`Shift+Tab\` | move between actions |

## Screen reader narrative

When the card advances, the live region announces:

\`\`\`text
Project Hail Mary, card 4
\`\`\`

## Testing it
`

const I18N_GUIDE = `## Passing a catalog to a binding

\`\`\`tsx
<SwipeDeck store={store} messages={de} locale="de-DE" />
\`\`\`

## Keys

| Key | English |
|---|---|
| \`deck.undoAria\` | Undo last swipe (U) |
| \`deck.announce\` | \`{title}, card {position}\` |

\`en\` exports exactly this set, so it is the file to copy.

## What is localised, and what is not
`

const REACT_PROPS = `export interface SwipeDeckProps {
  store: DeckStore
  messages?: Messages
  locale?: string
  reducedMotion?: boolean
}`

const NATIVE_STATUS = `Both native jobs assert that at
least three controls carry labels in the platform's accessibility tree.`

const NATIVE_MANUAL = `That is the same four pages the suite scans. The Android job reads the
platform's accessibility tree and fails unless the deck root and at least three
controls carry labels.`

const EXPO_APP = `export default function App() {
  return <SwipeDeck store={deck.store} label="Book deck" />
}`

const EXAMPLES = `const APPS = [
  { name: 'books-react', port: 4181 },
  { name: 'recipes-react', port: 4182 },
  { name: 'movies-tmdb', port: 4183 },
  { name: 'papers-html', port: 4184 },
] as const

const AUDIT_TITLE = 'passes the WCAG A/AA rules'

// A locator names an element, not a page, and must not inflate the count.
const list = page.getByRole('list', { name: 'Papers' })`

/** The manifest `docs:archive` writes beside the copy: the ref and its pages. */
const archiveManifest = (pages = 75) =>
  JSON.stringify({
    ref: 'HEAD',
    label: 'v0.0.0-unreleased',
    pages: Array.from({ length: pages }, (_, index) => ({
      page: `page-${index}.html`,
      title: 'Page',
      headings: [],
      text: { characters: 0, digest: '0'.repeat(64) },
    })),
  })

function write(root, path, content) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

/** A throwaway repository root with the four files the checker reads. */
function fixture(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-audit-docs-'))
  const files = {
    'docs/reference/a11y-audit.md': DOC,
    'docs/.vitepress/dist/v0/.archive.json': archiveManifest(),
    'examples/conformance/vite.config.ts': VITE_APP,
    'e2e/axe.ts': AXE,
    'e2e/binding-conformance.spec.ts': CONFORMANCE,
    'e2e/examples/example-apps.spec.ts': EXAMPLES,
    '.github/workflows/android.yml': ANDROID_WORKFLOW,
    '.github/workflows/ios.yml': IOS_WORKFLOW,
    'examples/books-expo/scripts/android-smoke.sh': ANDROID_SMOKE,
    'examples/books-expo/scripts/ios-smoke.sh': IOS_SMOKE,
    'examples/books-expo/uitest/SmokeUITests.swift': IOS_UITEST,
    'packages/gestures/src/keyboard.ts': GESTURES_KEYBOARD,
    'packages/gestures/src/intent.ts': GESTURES_INTENT,
    'packages/i18n/src/index.ts': I18N,
    'docs/guides/react-native.md': NATIVE_GUIDE,
    'examples/books-expo/README.md': NATIVE_EXAMPLE,
    'docs/reference/binding-status.md': NATIVE_STATUS,
    'docs/reference/a11y-manual-script.md': NATIVE_MANUAL,
    'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE,
    'docs/reference/i18n.md': I18N_GUIDE,
    'packages/react/src/index.tsx': REACT_PROPS,
    'examples/books-expo/src/App.tsx': EXPO_APP,
    ...overrides,
  }
  for (const [path, content] of Object.entries(files)) write(root, path, content)
  return root
}

function withFixture(run, overrides) {
  const root = fixture(overrides)
  try {
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const report = (stats) => ({ stats: { expected: 24, unexpected: 0, skipped: 0, ...stats } })

const SCAN = 'recipes-react: the deck page passes the WCAG A/AA rules'

/** A report for the example suite: one spec per test title, as the reporter writes it. */
const examplesReport = (titles, stats = {}) => ({
  stats: { expected: titles.length, unexpected: 0, skipped: 0, ...stats },
  suites: [
    {
      title: 'example-apps.spec.ts',
      file: 'example-apps.spec.ts',
      specs: titles.map((title) => ({ title })),
      suites: [],
    },
  ],
})

const tapSpecs = ['react', 'element', 'vue', 'svelte'].flatMap((name) => [
  {
    title: `${name}: a finger tap is a touch pointer and the card keeps the pan`,
    file: 'safari-touch.spec.ts',
  },
  { title: `${name}: a finger tap on an action button commits it`, file: 'safari-touch.spec.ts' },
])

const webkitReport = ({ expected = 33, unexpected = 0, skipped = 0, specs = tapSpecs } = {}) => ({
  stats: { expected, unexpected, skipped },
  suites: [{ title: 'webkit', file: 'safari-touch.spec.ts', specs, suites: [] }],
})

const docsReport = ({
  expected = 36,
  unexpected = 0,
  skipped = 0,
  flaky = 0,
  specs = [{ title: 'the home page renders', file: 'docs-site.spec.ts' }],
} = {}) => ({
  stats: { expected, unexpected, skipped, flaky },
  suites: [{ title: 'the docs suite', file: 'docs-site.spec.ts', specs, suites: [] }],
})

test('accepts an audit page that matches the suite and the run', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { report: report() }).problems, [])
  })
})

test('fails when the run executed more tests than the page records', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, { report: report({ expected: 28 }) })
    assert.deepEqual(problems, [
      'docs/reference/a11y-audit.md records 24 fixture tests; the fixture run executed 28',
    ])
  })
})

test('fails when the run had a failure or a skip', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: report({ unexpected: 1, skipped: 2 }),
    })
    assert.deepEqual(problems, ['fixture run: 1 test failed', 'fixture run: 2 tests skipped'])
  })
})

test('fails when the axe tag set changed in the code', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md lists axe tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa; e2e/axe.ts runs wcag2a, wcag2aa, wcag21a, wcag21aa',
        'docs/guides/accessibility.md lists axe tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa; e2e/axe.ts runs wcag2a, wcag2aa, wcag21a, wcag21aa',
      ])
    },
    { 'e2e/axe.ts': `export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']` },
  )
})

test('fails when a binding reports a different number of checks', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records 7/7 conformance checks; e2e/binding-conformance.spec.ts reports 8',
      ])
    },
    {
      'e2e/binding-conformance.spec.ts': `const FIXTURES = ['react', 'element', 'vue', 'svelte'] as const

expect(report).toEqual({ binding: name, checks: 8 })`,
    },
  )
})

test('fails when the fixture build holds more pages than the page records', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records 5 fixture pages; examples/conformance/vite.config.ts builds 6',
      ])
    },
    {
      'examples/conformance/vite.config.ts': VITE_APP.replace(
        "ssr: page('./ssr.html'),",
        "ssr: page('./ssr.html'),\n        extra: page('./extra.html'),",
      ),
    },
  )
})

test('fails when the conformance spec drives fewer bindings than the page records', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records 4 bindings; e2e/binding-conformance.spec.ts drives 3',
        'docs/reference/a11y-manual-script.md records 4 fixture pages; e2e/binding-conformance.spec.ts drives 3',
        'docs/guides/accessibility.md records 4 fixture pages; e2e/binding-conformance.spec.ts drives 3',
      ])
    },
    {
      'e2e/binding-conformance.spec.ts': `const FIXTURES = ['react', 'element', 'vue'] as const

expect(report).toEqual({ binding: name, checks: 7 })`,
    },
  )
})

test('fails when the native label minimum is lower than the page records', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records a minimum of 3 labelled controls; examples/books-expo/scripts/android-smoke.sh enforces 2',
      ])
    },
    { 'examples/books-expo/scripts/android-smoke.sh': ANDROID_SMOKE.replace('-lt 3', '-lt 2') },
  )
})

test('fails when the iOS UI test waits for a different minimum', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records a minimum of 3 labelled controls; examples/books-expo/uitest/SmokeUITests.swift waits for 4',
      ])
    },
    { 'examples/books-expo/uitest/SmokeUITests.swift': IOS_UITEST.replace('>= 3', '>= 4') },
  )
})

test('fails when the page names a label count the binding does not expose', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records 6 native labels; the binding exposes 5',
      ])
    },
    { 'docs/reference/a11y-audit.md': DOC.replace('same five labels', 'same six labels') },
  )
})

test('fails when the page names a label the binding does not expose', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md lists native labels the binding does not expose: missing `Love (Right)`; unexpected `Like (Right)`',
      ])
    },
    {
      'packages/gestures/src/keyboard.ts': GESTURES_KEYBOARD.replace(
        "like: 'Like'",
        "like: 'Love'",
      ),
    },
  )
})

test('fails when the native guide names a different label count', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/react-native.md records 6 labelled controls; the binding exposes 5',
      ])
    },
    { 'docs/guides/react-native.md': NATIVE_GUIDE.replace('same five', 'same six') },
  )
})

test('fails when the Expo README states a different minimum', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'examples/books-expo/README.md records a minimum of 4 labelled controls; docs/reference/a11y-audit.md records 3',
      ])
    },
    {
      'examples/books-expo/README.md': NATIVE_EXAMPLE.replace(
        'at least three controls expose',
        'at least four controls expose',
      ),
    },
  )
})

test('fails when the binding status states a different minimum', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/binding-status.md records a minimum of 4 labelled controls; docs/reference/a11y-audit.md records 3',
      ])
    },
    { 'docs/reference/binding-status.md': NATIVE_STATUS.replace('three', 'four') },
  )
})

test('fails when the manual script states a different minimum', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-manual-script.md records a minimum of 4 labelled controls; docs/reference/a11y-audit.md records 3',
      ])
    },
    { 'docs/reference/a11y-manual-script.md': NATIVE_MANUAL.replace('three', 'four') },
  )
})

test('fails when the manual script names a different fixture-page count', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-manual-script.md records 3 fixture pages; e2e/binding-conformance.spec.ts drives 4',
      ])
    },
    { 'docs/reference/a11y-manual-script.md': NATIVE_MANUAL.replace('same four', 'same three') },
  )
})

test('fails when the accessibility guide names a different fixture-page count', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/accessibility.md records 5 fixture pages; e2e/binding-conformance.spec.ts drives 4',
      ])
    },
    {
      'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE.replace(
        'the four binding',
        'the five binding',
      ),
    },
  )
})

test('fails when the keyboard map names a different action', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/accessibility.md maps ↓ to skip; the binding maps ↓ to later',
      ])
    },
    {
      'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE.replace(
        '| `↓` | later |',
        '| `↓` | skip |',
      ),
    },
  )
})

test('fails when the keyboard map names a different undo key', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/accessibility.md maps Z to undo; packages/gestures/src/keyboard.ts uses u',
      ])
    },
    {
      'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE.replace(
        '| `U` | undo |',
        '| `Z` | undo |',
      ),
    },
  )
})

test('fails when the requirements row names a different undo key', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/accessibility.md says Z undoes; packages/gestures/src/keyboard.ts uses u',
      ])
    },
    {
      'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE.replace('`U` undoes', '`Z` undoes'),
    },
  )
})

test('fails when the announcement example is not what the template renders', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/accessibility.md announces "Card 4 of 20: Project Hail Mary"; `deck.announce` is "{title}, card {position}"',
      ])
    },
    {
      'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE.replace(
        'Project Hail Mary, card 4',
        'Card 4 of 20: Project Hail Mary',
      ),
    },
  )
})

test('fails when the i18n example passes a prop the binding does not declare', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        "docs/reference/i18n.md's example passes props the binding does not declare: `catalog`",
      ])
    },
    {
      'docs/reference/i18n.md': I18N_GUIDE.replace('messages={de}', 'catalog={de}'),
    },
  )
})

test('fails when the accessibility guide lists a different axe tag set', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/accessibility.md lists axe tags wcag2a, wcag2aa, wcag21a, wcag21aa; e2e/axe.ts runs wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa',
      ])
    },
    {
      'docs/guides/accessibility.md': ACCESSIBILITY_GUIDE.replace(' and `wcag22aa`', ''),
    },
  )
})

test('fails when the i18n table omits a key the catalog defines', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/i18n.md omits keys the `en` catalog defines: `deck.label`',
      ])
    },
    {
      'packages/i18n/src/index.ts': I18N.replace(
        "'deck.undoAria': 'Undo last swipe (U)',",
        "'deck.undoAria': 'Undo last swipe (U)',\n  'deck.label': 'Swipe deck',",
      ),
    },
  )
})

test('fails when the i18n table lists a key the catalog dropped', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/i18n.md lists keys the `en` catalog does not define: `actions.skip`',
      ])
    },
    {
      'docs/reference/i18n.md': I18N_GUIDE.replace(
        '| `deck.undoAria` | Undo last swipe (U) |',
        '| `deck.undoAria` | Undo last swipe (U) |\n| `actions.skip` | Skip |',
      ),
    },
  )
})

test('fails when the iOS test stops rejecting unlabelled controls', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'examples/books-expo/uitest/SmokeUITests.swift: no "label.isEmpty" check for an unlabelled control',
      ])
    },
    {
      'examples/books-expo/uitest/SmokeUITests.swift': IOS_UITEST.split('\n')[0],
    },
  )
})

test('fails when the guide drops the unlabelled-control rule the test enforces', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/guides/react-native.md does not say the iOS run fails on an unlabelled control; examples/books-expo/uitest/SmokeUITests.swift checks label.isEmpty',
      ])
    },
    {
      'docs/guides/react-native.md': NATIVE_GUIDE.replace(' or any control is unlabelled', ''),
    },
  )
})

test('fails when the Android job looks for a different deck label', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'examples/books-expo/scripts/android-smoke.sh looks for a "Book deck" deck root; examples/books-expo/src/App.tsx labels it "Reading deck"',
      ])
    },
    { 'examples/books-expo/src/App.tsx': EXPO_APP.replace('Book deck', 'Reading deck') },
  )
})

test('fails when the WebKit run drove a different number of tap checks', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: webkitReport({ specs: tapSpecs.slice(0, 7) }),
      webkit: true,
    })
    assert.deepEqual(problems, [
      'docs/reference/a11y-audit.md records 8 tap checks; the WebKit run drove 7',
    ])
  })
})

test('fails when the example app list and the page disagree', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records 4 example pages; e2e/examples/example-apps.spec.ts defines 3',
      ])
    },
    {
      'e2e/examples/example-apps.spec.ts': `const APPS = [
  { name: 'books-react', port: 4181 },
  { name: 'recipes-react', port: 4182 },
  { name: 'movies-tmdb', port: 4183 },
] as const`,
    },
  )
})

test('fails when there is no run report to compare against', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root)
    assert.deepEqual(problems, ['no fixture run report to compare; run pnpm e2e first'])
  })
})

test('accepts a WebKit run that matches the page', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { report: webkitReport(), webkit: true }).problems, [])
  })
})

test('fails when the WebKit run executed a different number of tests', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: webkitReport({ expected: 32 }),
      webkit: true,
    })
    assert.deepEqual(problems, [
      'docs/reference/a11y-audit.md records 33 WebKit tests; the WebKit run executed 32',
    ])
  })
})

test('fails when the WebKit run had a failure or a skip', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: webkitReport({ unexpected: 1, skipped: 1 }),
      webkit: true,
    })
    assert.deepEqual(problems, [
      'WebKit run: 1 test failed',
      'WebKit run: 1 test skipped; the WebKit config excludes what it cannot run rather than skipping it',
    ])
  })
})

test('fails when the page records no WebKit result', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: webkitReport(), webkit: true })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md: no "N/N passed on <date>" WebKit result to compare the run against',
      ])
    },
    { 'docs/reference/a11y-audit.md': DOC.replace('WebKit: 33/33 passed on 2026-12-07.', '') },
  )
})

test('fails when there is no WebKit run report to compare against', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { webkit: true }).problems, [
      'no WebKit run report to compare; run pnpm e2e:webkit first',
    ])
  })
})

test('accepts a docs run that matches the page', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { report: docsReport(), docs: true }).problems, [])
  })
})

test('fails when the built archive has more pages than the page records', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: docsReport(), docs: true })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md records 75 archive pages; the archive built 76',
      ])
    },
    { 'docs/.vitepress/dist/v0/.archive.json': archiveManifest(76) },
  )
})

test('fails when there is no archive manifest to count the pages', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: docsReport(), docs: true })
      assert.deepEqual(problems, [
        'docs/.vitepress/dist/v0: no archive manifest to count its pages; run pnpm e2e:docs first',
      ])
    },
    { 'docs/.vitepress/dist/v0/.archive.json': '' },
  )
})

test('fails when the docs run executed a different number of tests', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ expected: 38 }),
      docs: true,
    })
    assert.deepEqual(problems, [
      'docs/reference/a11y-audit.md records 36 tests in the docs suite; the docs run executed 38',
    ])
  })
})

test('names a skipped test, since nothing in the docs suite skips', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({
        expected: 35,
        skipped: 1,
        specs: [
          {
            title: 'the search dialog passes the WCAG A/AA rules',
            file: 'docs-accessibility.spec.ts',
            tests: [{ status: 'skipped' }],
          },
        ],
      }),
      docs: true,
    })
    assert.deepEqual(problems, [
      'docs run: "the search dialog passes the WCAG A/AA rules" (docs-accessibility.spec.ts) skipped; nothing in the docs suite skips',
    ])
  })
})

test('counts a skip the report does not name', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ expected: 35, skipped: 1 }),
      docs: true,
    })
    assert.deepEqual(problems, ['docs run: 1 tests skipped; nothing in the docs suite skips'])
  })
})

test('fails when the docs run had a failure', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ unexpected: 1 }),
      docs: true,
    })
    assert.deepEqual(problems, ['docs run: 1 test failed'])
  })
})

test('counts a flaky test as executed, since it passed on retry', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ expected: 35, flaky: 1 }),
      docs: true,
    })
    assert.deepEqual(problems, [])
  })
})

test('fails when there is no docs run report to compare against', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { docs: true }).problems, [
      'no docs run report to compare; run pnpm e2e:docs first',
    ])
  })
})

test('accepts a WebKit docs run that matches the page and the Chromium run', () => {
  withFixture((root) => {
    assert.deepEqual(
      checkAuditDocs(root, {
        report: docsReport(),
        chromium: docsReport(),
        docsWebkit: true,
      }).problems,
      [],
    )
  })
})

test('fails when the WebKit docs run executed a different number of tests', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ expected: 38 }),
      chromium: docsReport(),
      docsWebkit: true,
    })
    assert.deepEqual(problems, [
      'docs/reference/a11y-audit.md records 36 tests in the docs suite; the WebKit docs run executed 38',
    ])
  })
})

test('names a test the WebKit docs run skipped', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({
        expected: 35,
        skipped: 1,
        specs: [
          {
            title: 'the home page renders and lists the site sections',
            file: 'docs-site.spec.ts',
            tests: [{ status: 'skipped' }],
          },
        ],
      }),
      chromium: docsReport({
        expected: 36,
        specs: [
          { title: 'the home page renders and lists the site sections', file: 'docs-site.spec.ts' },
        ],
      }),
      docsWebkit: true,
    })
    assert.deepEqual(problems, [
      'docs runs: "the home page renders and lists the site sections" (docs-site.spec.ts) skipped in WebKit',
    ])
  })
})

test('fails when an engine ran a test the other did not', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({
        specs: [{ title: 'the home page renders', file: 'docs-site.spec.ts' }],
      }),
      chromium: docsReport({
        specs: [
          { title: 'the home page renders', file: 'docs-site.spec.ts' },
          { title: 'the search dialog passes', file: 'docs-accessibility.spec.ts' },
        ],
      }),
      docsWebkit: true,
    })
    assert.deepEqual(problems, [
      'docs runs: "the search dialog passes" (docs-accessibility.spec.ts) ran in Chromium but not in WebKit',
    ])
  })
})

test('names a test only WebKit ran', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({
        specs: [
          { title: 'the home page renders', file: 'docs-site.spec.ts' },
          { title: 'the phone menu opens', file: 'docs-site.spec.ts' },
        ],
      }),
      chromium: docsReport({
        specs: [{ title: 'the home page renders', file: 'docs-site.spec.ts' }],
      }),
      docsWebkit: true,
    })
    assert.deepEqual(problems, [
      'docs runs: "the phone menu opens" (docs-site.spec.ts) ran in WebKit but not in Chromium',
    ])
  })
})

test('fails when the Chromium docs run skipped a test, which nothing in the suite does', () => {
  withFixture((root) => {
    const specs = [{ title: 'the home page renders', file: 'docs-site.spec.ts' }]
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ specs }),
      chromium: docsReport({ expected: 35, skipped: 1, specs }),
      docsWebkit: true,
    })
    assert.deepEqual(problems, ['docs runs: 1 test skipped in Chromium'])
  })
})

test('counts a test title that ran twice, so two runs of one title are not one', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: docsReport({ specs: [{ title: 'a page loads', file: 'docs-site.spec.ts' }] }),
      chromium: docsReport({
        specs: [
          { title: 'a page loads', file: 'docs-site.spec.ts' },
          { title: 'a page loads', file: 'docs-site.spec.ts' },
        ],
      }),
      docsWebkit: true,
    })
    assert.deepEqual(problems, [
      'docs runs: "a page loads" (docs-site.spec.ts) ran in Chromium but not in WebKit',
    ])
  })
})

test('fails when there is no Chromium report to compare the WebKit run with', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { report: docsReport(), docsWebkit: true }).problems, [
      'no Chromium docs report to compare the WebKit run with; run pnpm e2e:docs first',
    ])
  })
})

test('fails when there is no WebKit docs report to compare against', () => {
  withFixture((root) => {
    assert.deepEqual(checkAuditDocs(root, { docsWebkit: true }).problems, [
      'no docs WebKit run report to compare; run the WebKit docs config first',
    ])
  })
})

test('fails when the page records no docs counts', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: docsReport(), docs: true })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md: no "N tests in the docs suite" result to compare the docs run against',
      ])
    },
    {
      'docs/reference/a11y-audit.md': DOC.replace(
        'The suite is 36 tests in the docs suite, and none of them skip.',
        '',
      ),
    },
  )
})

test('compares the example run with the recorded page count', () => {
  withFixture((root) => {
    assert.deepEqual(
      checkAuditDocs(root, {
        report: examplesReport([SCAN, SCAN, SCAN, SCAN]),
        examples: true,
      }).problems,
      [],
    )
  })
})

test('fails when the example run covered fewer pages than recorded', () => {
  withFixture((root) => {
    const { problems } = checkAuditDocs(root, {
      report: examplesReport([SCAN, SCAN, SCAN]),
      examples: true,
    })
    assert.deepEqual(problems, [
      'docs/reference/a11y-audit.md records 4 example pages; the example run scanned 3',
    ])
  })
})

test('a test that checks something other than a page does not change the count', () => {
  withFixture((root) => {
    assert.deepEqual(
      checkAuditDocs(root, {
        report: examplesReport([
          SCAN,
          SCAN,
          SCAN,
          SCAN,
          'recipes-react: a shared filter link and Back restore the deck',
        ]),
        examples: true,
      }).problems,
      [],
    )
  })
})

test('fails when the suite has no audit title to count', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, {
        report: examplesReport([SCAN, SCAN, SCAN, SCAN]),
        examples: true,
      })
      assert.deepEqual(problems, [
        'e2e/examples/example-apps.spec.ts: no AUDIT_TITLE to count the pages the run scanned',
      ])
    },
    {
      'e2e/examples/example-apps.spec.ts': `const APPS = [
  { name: 'books-react', port: 4181 },
  { name: 'recipes-react', port: 4182 },
  { name: 'movies-tmdb', port: 4183 },
  { name: 'papers-html', port: 4184 },
] as const`,
    },
  )
})

/** A report from one engine's run of the archive specs. */
const archived = ({ expected = 2, unexpected = 0, skipped = 0, titles } = {}) => ({
  stats: { expected, unexpected, skipped },
  suites: [
    {
      title: 'the archived docs (tag v0.99.99)',
      file: 'docs-archive.spec.ts',
      specs: (
        titles ?? [
          'an archived page says it is frozen and leads home',
          'the archived pages in WebKit',
        ]
      ).map((title) => ({ title })),
      suites: [],
    },
  ],
})

test('accepts two archive runs that drove the same tests', () => {
  assert.deepEqual(compareRuns(archived(), archived()), [])
})

test('names the archived test an engine did not drive', () => {
  assert.deepEqual(
    compareRuns(
      archived(),
      archived({ titles: ['an archived page says it is frozen and leads home'] }),
    ),
    [
      'archive runs: "the archived pages in WebKit" (docs-archive.spec.ts) ran in Chromium but not in WebKit',
    ],
  )
})

test('fails an archive run that failed or skipped a test', () => {
  assert.deepEqual(
    compareRuns(
      archived({ unexpected: 1 }),
      archived({
        expected: 1,
        skipped: 1,
        titles: ['an archived page says it is frozen and leads home'],
      }),
    ),
    [
      'archive runs: 1 test failed in Chromium',
      'archive runs: 1 test skipped in WebKit',
      'archive runs: "the archived pages in WebKit" (docs-archive.spec.ts) ran in Chromium but not in WebKit',
    ],
  )
})

test('an empty archive report is a missing run, not a match', () => {
  const problems = compareRuns(archived(), { stats: {} })
  assert.ok(problems.includes('archive runs: the WebKit report holds no tests'))
})

test('fails when the page has no counts left to compare', () => {
  withFixture(
    (root) => {
      const { problems } = checkAuditDocs(root, { report: report() })
      assert.deepEqual(problems, [
        'docs/reference/a11y-audit.md: no "with the tags" list to compare the axe rule set against',
        'docs/reference/a11y-audit.md: no "N/N checks per binding" result to compare',
        'docs/reference/a11y-audit.md: no "N fixture pages" result to compare the conformance app against',
        'docs/reference/a11y-audit.md: no "on each of the N bindings" result to compare the conformance spec against',
        'docs/reference/a11y-audit.md: no "same N labels" result to compare with the native trees',
        'docs/reference/a11y-audit.md: no "fewer than N labelled controls" result to compare the native jobs against',
        'docs/reference/a11y-audit.md: no "N/N pages" result to compare',
        'docs/reference/a11y-audit.md: no "N tests, all passing" result to compare the run against',
      ])
    },
    { 'docs/reference/a11y-audit.md': '# Accessibility audit\n' },
  )
})
