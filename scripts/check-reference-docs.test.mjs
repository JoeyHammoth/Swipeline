import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  bindingStatusProblems,
  cliProblems,
  configProblems,
  eventDocsProblems,
  serverRouteProblems,
  themingProblems,
} from './check-reference-docs.mjs'

function workspace(files) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-reference-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}

function check(problemsOf, files) {
  const root = workspace(files)
  try {
    return problemsOf(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function changed(files, path, from, to) {
  return { ...files, [path]: files[path].replace(from, to) }
}

const CONFIG_PAGE = [
  '# Deck configuration',
  '',
  '## Manifest (`swipeline.deck.json`)',
  '',
  '| Key | Required | Notes |',
  '|---|---|---|',
  '| `id` | yes | Lower-case letters |',
  '| `actor` | no | Defaults to `local` |',
  '| `source` | yes | Only `http-json` today |',
  '| `actions` | no | Gesture-to-action overrides |',
  '| `prefetch` | no | `buffer` and `refillAt` |',
  '| `undoDepth` | no | 0–50 |',
  '| `template` | no | `text`, `media`, `facts` or `compare` |',
  '',
  '## `source`',
  '',
  '`type` is accepted as an alias for `mode` in a manifest.',
  '',
  '### Pagination',
  '',
  '| `mode` / `type` | Options |',
  '|---|---|',
  '| `page` | `param` (default `page`), `pageSize`, `start` |',
  '| `offset` | `param` (default `offset`), `pageSize`, `start` |',
  '| `cursor` | `param`, `nextPath` (default `next`) |',
  '| `none` | One request |',
  '',
  '## Code config (`deck.config.ts`)',
  '',
  '| Field | Default | Meaning |',
  '|---|---|---|',
  '| `deckId` | required | Namespace |',
  '| `actor` | required | Actor |',
  '| `source` | required | Adapter |',
  '| `events` | `MemoryEventStore` | The log |',
  '| `sinks` | none | Receivers |',
  '| `consent` | none | Gate |',
  '| `actions` | right/like, left/dislike, up/superlike, down/later | Map |',
  '| `prefetch.buffer` / `refillAt` | 8 / 3 | Cards ahead |',
  '| `undoDepth` | 5 | Undos |',
  '| `clock`, `idFactory` | real time, ULID | Injected |',
  '',
  '## Stores',
].join('\n')

const CONFIG_SOURCE = `
export const deckManifestSourceSchema = z
  .object({
    type: z.literal('http-json'),
    id: z.string().min(1),
    url: z.url(),
    itemsPath: z.string().min(1).optional(),
    map: z
      .object({
        id: z.string().min(1),
        title: z.string().min(1),
      })
      .strict(),
    pagination: z
      .object({
        type: z.enum(['page', 'offset', 'cursor', 'none']).optional(),
        param: z.string().min(1).optional(),
        pageSize: z.number().int().positive().max(200).optional(),
        start: z.number().int().min(0).optional(),
        nextPath: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export const deckManifestSchema = z
  .object({
    id: z.string().min(1),
    actor: z.string().min(1).optional(),
    source: deckManifestSourceSchema,
    actions: z
      .object({
        right: swipeActionSchema.optional(),
        left: swipeActionSchema.optional(),
      })
      .strict()
      .optional(),
    prefetch: z
      .object({
        buffer: z.number().int().positive().max(200),
        refillAt: z.number().int().min(0).max(200),
      })
      .strict()
      .optional(),
    undoDepth: z.number().int().min(0).max(50).optional(),
    template: z.enum(['text', 'media', 'facts', 'compare']).optional(),
  })
  .strict()
`

const ENGINE_SOURCE = `
export interface EngineConfig<TRaw = unknown> {
  deckId: string
  actor: string | (() => string)
  source: SourceAdapter<TRaw>
  events?: EventStore
  sinks?: readonly Sink[]
  consent?: ConsentPolicy
  actions?: Partial<Record<'right' | 'left' | 'up' | 'down', SwipeAction>>
  prefetch?: { buffer: number; refillAt: number }
  undoDepth?: number
  clock?: () => number
  idFactory?: () => string
}

export const DEFAULT_ACTIONS: Readonly<Record<'right' | 'left' | 'up' | 'down', SwipeAction>> =
  Object.freeze({ right: 'like', left: 'dislike', up: 'superlike', down: 'later' })

const DEFAULT_BUFFER = 8
const DEFAULT_REFILL_AT = 3
const DEFAULT_UNDO_DEPTH = 5
const events = config.events ?? new MemoryEventStore()
`

const HTTP_JSON_SOURCE = `
const pagination: PaginationConfig = config.pagination ?? { mode: 'none' }
const mode = pagination.type ?? pagination.mode
url.searchParams.set(pagination.param ?? 'page', String(page))
url.searchParams.set(pagination.param ?? 'offset', String(offset))
const next = readPath(pageJson, pagination.nextPath ?? 'next')
`

const configBase = {
  'docs/reference/config.md': CONFIG_PAGE,
  'packages/core/src/config.ts': CONFIG_SOURCE,
  'packages/core/src/engine.ts': ENGINE_SOURCE,
  'packages/adapter-http-json/src/index.ts': HTTP_JSON_SOURCE,
}

test('config: accepts a page that mirrors the manifest and engine config', () => {
  assert.deepEqual(check(configProblems, configBase), [])
})

test('config: flags a manifest key the schema does not define', () => {
  const problems = check(
    configProblems,
    changed(
      configBase,
      'docs/reference/config.md',
      '| `template` |',
      '| `retries` | no | Retry count |\n| `template` |',
    ),
  )
  assert.match(problems[0], /lists manifest keys the code does not define: `retries`/)
})

test('config: flags a manifest key the page omits', () => {
  const problems = check(
    configProblems,
    changed(
      configBase,
      'docs/reference/config.md',
      '\n| `template` | no | `text`, `media`, `facts` or `compare` |',
      '',
    ),
  )
  assert.match(problems[0], /omits manifest keys the code defines: `template`/)
})

test('config: flags an undoDepth bound that moved in the schema', () => {
  const problems = check(
    configProblems,
    changed(configBase, 'docs/reference/config.md', '0–50', '0–25'),
  )
  assert.match(problems[0], /bounds undoDepth to 0–25; .*config\.ts uses 0–50/)
})

test('config: flags an EngineConfig field the page does not document', () => {
  const problems = check(
    configProblems,
    changed(
      configBase,
      'packages/core/src/engine.ts',
      '  actor: string | (() => string)',
      '  actor: string | (() => string)\n  retries?: number',
    ),
  )
  assert.match(problems[0], /omits EngineConfig keys the code defines: `retries`/)
})

test('config: flags a changed default the page still states', () => {
  const problems = check(
    configProblems,
    changed(configBase, 'packages/core/src/engine.ts', 'DEFAULT_BUFFER = 8', 'DEFAULT_BUFFER = 10'),
  )
  assert.match(problems[0], /states prefetch defaults 8 \/ 3; .*engine\.ts uses 10 \/ 3/)
})

test('config: flags a changed default action map', () => {
  const problems = check(
    configProblems,
    changed(configBase, 'packages/core/src/engine.ts', "right: 'like'", "right: 'superlike'"),
  )
  assert.match(problems[0], /maps right to like; .*engine\.ts maps it to superlike/)
})

test('config: flags a pagination mode the adapter no longer supports', () => {
  const problems = check(
    configProblems,
    changed(
      configBase,
      'packages/core/src/config.ts',
      "z.enum(['page', 'offset', 'cursor', 'none'])",
      "z.enum(['page', 'offset', 'none'])",
    ),
  )
  assert.match(problems[0], /documents pagination modes page, offset, cursor, none/)
})

const PASSING_ROWS = [
  '| React | `@swipeline/react` | Official — passing | [`packages/react/test/conformance.test.tsx`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/react/test/conformance.test.tsx) | Chromium and WebKit |',
  '| Vue 3 | `@swipeline/vue` | Official — passing | [`packages/vue/test/conformance.test.ts`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/vue/test/conformance.test.ts) | Chromium and WebKit |',
]

const BINDING_PAGE = [
  '# Binding status',
  '',
  '| Binding | Package | Status | jsdom suite | Browser suite |',
  '|---|---|---|---|---|',
  ...PASSING_ROWS,
  '| React Native / Expo | `@swipeline/react-native` | Official — both platforms on a device runtime | [`packages/react-native/test/swipe-deck.test.tsx`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/react-native/test/swipe-deck.test.tsx) | Android emulator and iOS simulator |',
  '| Solid, Angular | — | Planned | — | — |',
  '',
  'Every binding passes the same seven behaviours through `assertBindingConformance`:',
  'the first card renders from the snapshot, there is at least one control per action,',
  'the root is an `HTMLElement`, ArrowRight advances, `u` undoes, a polite live region',
  'exists, and `destroy` detaches the root. A failing binding reports one error.',
  '',
  'It starts the fixture app with one page per binding (`/react.html`, `/vue.html`).',
].join('\n')

const BINDING_GUIDE = [
  '## Conformance',
  '',
  'Covered: render from the snapshot, a control per action, an `HTMLElement` root,',
  'ArrowRight advancing, `u` undoing, a polite live region, and teardown that',
  'detaches the root. Failures are collected into one error.',
].join('\n')

const BINDING_SPEC = `
const FIXTURES = ['react', 'vue'] as const
expect(report).toEqual({ binding: name, checks: 7 })
`

const BINDING_TESTKIT = `
checks += 1
checks += 1
checks += 1
checks += 1
checks += 1
checks += 1
checks += 1
`

const bindingBase = {
  'docs/reference/binding-status.md': BINDING_PAGE,
  'docs/guides/write-a-binding.md': BINDING_GUIDE,
  'e2e/binding-conformance.spec.ts': BINDING_SPEC,
  'packages/binding-testkit/src/index.ts': BINDING_TESTKIT,
  'playwright.webkit.config.ts': 'export default {}\n',
  'packages/react/package.json': '{"name":"@swipeline/react"}',
  'packages/vue/package.json': '{"name":"@swipeline/vue"}',
  'packages/react-native/package.json': '{"name":"@swipeline/react-native"}',
  'packages/react/test/conformance.test.tsx': 'assertBindingConformance(...)',
  'packages/vue/test/conformance.test.ts': 'assertBindingConformance(...)',
  'packages/react-native/test/swipe-deck.test.tsx': '// mocked surface',
}

test('binding status: accepts a table that matches the fixtures and checks', () => {
  assert.deepEqual(check(bindingStatusProblems, bindingBase), [])
})

test('binding status: flags a passing binding the suite does not drive', () => {
  const problems = check(
    bindingStatusProblems,
    changed(bindingBase, 'e2e/binding-conformance.spec.ts', "['react', 'vue']", "['react']"),
  )
  assert.match(problems[0], /Vue 3 is passing, but .* does not drive the vue fixture/)
})

test('binding status: flags a fixture with no passing row', () => {
  const problems = check(
    bindingStatusProblems,
    changed(
      bindingBase,
      'e2e/binding-conformance.spec.ts',
      "['react', 'vue']",
      "['react', 'vue', 'solid']",
    ),
  )
  assert.match(problems[0], /drives the solid fixture, but .* has no passing row/)
})

test('binding status: flags a jsdom suite link that points nowhere', () => {
  const problems = check(
    bindingStatusProblems,
    changed(
      bindingBase,
      'docs/reference/binding-status.md',
      'packages/react/test/conformance.test.tsx)',
      'packages/react/test/missing.test.tsx)',
    ),
  )
  assert.match(problems[0], /React links packages\/react\/test\/missing\.test\.tsx/)
})

test('binding status: flags a conformance count that moved', () => {
  const problems = check(
    bindingStatusProblems,
    changed(bindingBase, 'e2e/binding-conformance.spec.ts', 'checks: 7', 'checks: 8'),
  )
  assert.ok(problems.some((problem) => /reports 8 checks per binding; .* makes 7/.test(problem)))
})

test('binding status: flags a behaviour list that promises pointer gestures', () => {
  const problems = check(
    bindingStatusProblems,
    changed(
      bindingBase,
      'docs/reference/binding-status.md',
      'the root is an `HTMLElement`',
      'the root receives pointer gestures',
    ),
  )
  assert.match(problems[0], /without the `HTMLElement` root the suite checks/)
})

test('binding status: flags a fixture-page list that names a page the suite skips', () => {
  const problems = check(
    bindingStatusProblems,
    changed(
      bindingBase,
      'docs/reference/binding-status.md',
      '(`/react.html`, `/vue.html`)',
      '(`/react.html`, `/solid.html`)',
    ),
  )
  assert.match(problems[0], /lists fixture pages react\.html, solid\.html/)
})

test('binding status: flags a planned binding that names a package', () => {
  const problems = check(
    bindingStatusProblems,
    changed(
      bindingBase,
      'docs/reference/binding-status.md',
      '| Solid, Angular | — | Planned |',
      '| Solid | `@swipeline/solid` | Planned |',
    ),
  )
  assert.ok(problems.some((problem) => /Solid is planned but names the package/.test(problem)))
})

const SCHEMAS_DOC = [
  '# Schemas',
  '',
  'Every payload carries `schemaVersion: 1`.',
  '',
  '## Card',
  '',
  '```json',
  '{',
  '  "schemaVersion": 1,',
  '  "id": "openlibrary:OL123W",',
  '  "sourceId": "openlibrary",',
  '  "title": "Project Hail Mary",',
  '  "fetchedAt": "2026-11-24T10:00:00.000Z"',
  '}',
  '```',
  '',
  '## SwipeEvent',
  '',
  '```json',
  '{',
  '  "schemaVersion": 1,',
  '  "id": "01JC0B5V6Q9F3ZK2M4N7P8RSTV",',
  '  "deckId": "books",',
  '  "cardId": "openlibrary:OL123W",',
  '  "actor": "local-8f2c",',
  '  "action": "like",',
  '  "position": 3,',
  '  "dwellMs": 2400,',
  '  "ts": "2026-11-24T10:00:04.000Z",',
  '  "context": { "query": "science fiction" }',
  '}',
  '```',
  '',
  '- `id` is a ULID: 26 characters of Crockford base32, time-sortable.',
  '- `action` accepts the six known actions plus any non-empty string.',
  '',
  '## Profile',
  '',
  '```json',
  '{',
  '  "actor": "local-8f2c",',
  '  "deckId": "books",',
  '  "tagStats": {},',
  '  "counts": { "seen": 12, "liked": 5, "disliked": 2 },',
  '  "updatedAt": "2026-11-24T10:05:00.000Z"',
  '}',
  '```',
].join('\n')

const EVENTS_DOC = [
  '# Events, profiles and history',
  '',
  '## The event',
  '',
  '```ts',
  'interface SwipeEvent {',
  '  schemaVersion: 1',
  '  id: string',
  '  deckId: string',
  '  cardId: string',
  '  actor: string',
  '  action: SwipeAction // like | dislike | superlike | skip | later | undo | custom',
  '  position: number',
  '  dwellMs?: number',
  '  ts: string',
  '  context?: Record<string, unknown>',
  '}',
  '```',
  '',
  '## Actions and weights',
  '',
  '| Action | Default weight | Meaning |',
  '|---|---|---|',
  '| `superlike` | +2.0 | strong positive |',
  '| `like` | +1.0 | positive |',
  '| `later` | +0.5 | soft interest |',
  '| `skip` | -0.1 | weak negative |',
  '| `dislike` | -0.6 | negative |',
  '| `undo` | reverses the last event | keeps the profile honest |',
  '| custom (`buy`, `report`) | 0.0 | no ranking signal |',
  '',
  '## Deriving a profile',
].join('\n')

const EVENT_SOURCE = `
export const KNOWN_ACTIONS = ['like', 'dislike', 'superlike', 'skip', 'later', 'undo'] as const
`

const PROFILE_SOURCE = `
export const DEFAULT_ACTION_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
  superlike: 2,
  like: 1,
  later: 0.5,
  skip: -0.1,
  dislike: -0.6,
})

const weight = weights[event.action] ?? 0
`

const SCHEMA_SOURCE = `
export const SCHEMA_VERSION = 1
export const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/
`

const CARD_JSON = JSON.stringify({
  properties: {
    schemaVersion: {},
    id: {},
    sourceId: {},
    title: {},
    subtitle: {},
    body: {},
    tags: {},
    media: {},
    facts: {},
    url: {},
    attribution: {},
    fetchedAt: {},
  },
  required: ['schemaVersion', 'id', 'sourceId', 'title', 'fetchedAt'],
})

const EVENT_JSON = JSON.stringify({
  properties: {
    schemaVersion: { const: 1 },
    id: { pattern: '^[0-9A-HJKMNP-TV-Z]{26}$' },
    deckId: {},
    cardId: {},
    actor: {},
    action: {},
    position: {},
    dwellMs: {},
    ts: {},
    context: {},
  },
  required: ['schemaVersion', 'id', 'deckId', 'cardId', 'actor', 'action', 'position', 'ts'],
})

const PROFILE_JSON = JSON.stringify({
  properties: {
    actor: {},
    deckId: {},
    prefVector: {},
    tagStats: {},
    counts: {},
    updatedAt: {},
  },
  required: ['actor', 'deckId', 'tagStats', 'counts', 'updatedAt'],
})

const eventBase = {
  'docs/reference/schemas.md': SCHEMAS_DOC,
  'docs/concepts/events-and-profiles.md': EVENTS_DOC,
  'packages/core/src/event.ts': EVENT_SOURCE,
  'packages/core/src/profile.ts': PROFILE_SOURCE,
  'packages/core/src/schema.ts': SCHEMA_SOURCE,
  'docs/public/schemas/card.schema.json': CARD_JSON,
  'docs/public/schemas/swipe-event.schema.json': EVENT_JSON,
  'docs/public/schemas/profile.schema.json': PROFILE_JSON,
}

test('event docs: accepts examples that validate and weights that match the code', () => {
  assert.deepEqual(check(eventDocsProblems, eventBase), [])
})

test('event docs: flags an example field the schema does not define', () => {
  const problems = check(
    eventDocsProblems,
    changed(
      eventBase,
      'docs/reference/schemas.md',
      '  "position": 3,',
      '  "position": 3,\n  "score": 1,',
    ),
  )
  assert.match(problems[0], /SwipeEvent example uses `score`/)
})

test('event docs: flags a missing required field in an example', () => {
  const problems = check(
    eventDocsProblems,
    changed(eventBase, 'docs/reference/schemas.md', '  "actor": "local-8f2c",\n', ''),
  )
  assert.match(problems[0], /SwipeEvent example omits required `actor`/)
})

test('event docs: flags a renamed field in the events interface', () => {
  const problems = check(
    eventDocsProblems,
    changed(
      eventBase,
      'docs/concepts/events-and-profiles.md',
      '  dwellMs?: number',
      '  dwell?: number',
    ),
  )
  assert.ok(
    problems.some((problem) => /omits SwipeEvent keys the code defines: `dwellMs`/.test(problem)),
  )
})

test('event docs: flags an action list that drops a known action', () => {
  const problems = check(
    eventDocsProblems,
    changed(
      eventBase,
      'docs/concepts/events-and-profiles.md',
      'skip | later | undo | custom',
      'skip | undo | custom',
    ),
  )
  assert.match(problems[0], /lists actions .*; .* defines .*later/)
})

test('event docs: flags a weight that moved in the profile code', () => {
  const problems = check(
    eventDocsProblems,
    changed(eventBase, 'docs/concepts/events-and-profiles.md', '| +1.0 |', '| +1.5 |'),
  )
  assert.match(problems[0], /gives like weight 1.5; .* uses 1/)
})

test('event docs: flags a known-action count that disagrees with the code', () => {
  const problems = check(
    eventDocsProblems,
    changed(
      eventBase,
      'docs/reference/schemas.md',
      'the six known actions',
      'the five known actions',
    ),
  )
  assert.match(problems[0], /lists 5 known actions; .* defines 6/)
})

test('event docs: flags a schemaVersion claim the code contradicts', () => {
  const problems = check(
    eventDocsProblems,
    changed(eventBase, 'docs/reference/schemas.md', '`schemaVersion: 1`', '`schemaVersion: 2`'),
  )
  assert.match(problems[0], /says schemaVersion 2; .* defines 1/)
})

test('event docs: flags a ULID length the pattern contradicts', () => {
  const problems = check(
    eventDocsProblems,
    changed(eventBase, 'docs/reference/schemas.md', '26 characters', '24 characters'),
  )
  assert.match(problems[0], /says a ULID has 24 characters; .* matches 26/)
})

const CLI_PAGE = [
  '# CLI',
  '',
  '`doctor` reports the runtime against the `>=24` requirement.',
  '',
  '## Implemented',
  '',
  '| Command | What it does |',
  '|---|---|',
  '| `swipeline init [dir] [--template <name>] [--id <deckId>] [--force]` | Writes a manifest |',
  '| `swipeline source add <url> [--config <file>] [--deck <deckId>]` | Maps a source |',
  '| `swipeline dev [--port <port>]` | Previews |',
  '| `swipeline serve [--port <port>] [--cards <adapter>] [--cards-cache <seconds>]` | Serves the API |',
  '| `swipeline validate <history.jsonl>` | Validates |',
  '| `swipeline export <swipes.db> [--actor] [--out]` | Writes JSONL |',
  '| `swipeline import <swipes.db> <history.jsonl>` | Imports |',
  '| `swipeline doctor [--db <file>]` | Reports |',
  '| `swipeline bench [--seed] [--gate]` | Runs the benchmark |',
  '| `swipeline help` | Prints usage |',
  '',
  '```bash',
  'swipeline init . --template books',
  '```',
  '',
  '## Exit codes',
  '',
  '| Code | Meaning |',
  '|---|---|',
  '| `0` | Success |',
  '| `1` | Validation failed |',
  '| `2` | Bad usage |',
  '| `3` | Benchmark regression (`bench --gate`) |',
].join('\n')

const CLI_SOURCE = [
  'export const USAGE = `swipeline - decks from any source',
  '',
  'Usage:',
  '  swipeline init [dir] [--template <name>] [--id <deckId>] [--force]',
  '  swipeline source add <url> [--config <file>] [--deck <deckId>]',
  '  swipeline dev [--port <port>]',
  '  swipeline serve [--port <port>] [--cards <adapter|module>] [--cards-cache <seconds>]',
  '  swipeline validate <history.jsonl>',
  '  swipeline export <swipes.db> [--actor <id>] [--out <file>]',
  '  swipeline import <swipes.db> <history.jsonl>',
  '  swipeline doctor [--db <file>]',
  '  swipeline bench [--seed <n>] [--gate]',
  '  swipeline help',
  '',
  'init      Write a deck manifest into a project.',
  '',
  'Exit codes: 0 success, 1 failure, 2 bad usage, 3 benchmark regression.',
  '`',
  '',
  'const MINIMUM_NODE_MAJOR = 24',
  '',
  'async function init(args, io) {',
  "  const parsed = parseFlags(args, { template: 'string', id: 'string', force: 'boolean' })",
  '}',
  '',
  'async function sourceAdd(args, io, deps) {',
  '  const parsed = parseFlags(args, {',
  "    config: 'string',",
  "    deck: 'string',",
  '  })',
  '}',
  '',
  'async function dev(args, io, deps) {',
  "  const parsed = parseFlags(args, { port: 'integer' })",
  '}',
  '',
  'export function parseServeOptions(args) {',
  '  const parsed = parseFlags(args, {',
  "    port: 'integer',",
  "    cards: 'strings',",
  "    'cards-cache': 'strings',",
  '  })',
  '}',
  '',
  'async function exportHistory(args, io) {',
  '  const parsed = parseFlags(args, {',
  "    actor: 'string',",
  "    out: 'string',",
  '  })',
  '}',
  '',
  'async function doctor(args, io) {',
  "  const parsed = parseFlags(args, { db: 'string' })",
  '}',
  '',
  'async function bench(args, io, runner) {',
  "  const parsed = parseFlags(args, { seed: 'integer', gate: 'boolean' })",
  '}',
  '',
  'export async function run(argv, io, deps) {',
  "  if (command === 'init') return init(rest, io)",
  "  if (command === 'source') return sourceAdd(rest, io, deps)",
  "  if (command === 'dev') return dev(rest, io, deps)",
  "  if (command === 'serve') return serve(rest, io)",
  "  if (command === 'validate') return validate(rest, io)",
  "  if (command === 'export') return exportHistory(rest, io)",
  "  if (command === 'import') return importHistory(rest, io)",
  "  if (command === 'doctor') return doctor(rest, io)",
  "  if (command === 'bench') return bench(rest, io, deps.benchmark)",
  "  if (command === 'help') io.stdout(USAGE)",
  '}',
].join('\n')

const cliBase = {
  'docs/reference/cli.md': CLI_PAGE,
  'packages/cli/src/index.ts': CLI_SOURCE,
}

test('cli: accepts a page that matches USAGE and every command parser', () => {
  assert.deepEqual(check(cliProblems, cliBase), [])
})

test('cli: flags a documented flag the command does not parse', () => {
  const problems = check(
    cliProblems,
    changed(cliBase, 'docs/reference/cli.md', '[--force]', '[--dry-run]'),
  )
  assert.match(problems[0], /documents `--dry-run`, which the command does not parse/)
})

test('cli: flags a command the page describes and the help text does not list', () => {
  const problems = check(
    cliProblems,
    changed(cliBase, 'packages/cli/src/index.ts', '  swipeline help\n', ''),
  )
  assert.match(problems[0], /documents `swipeline help`, which USAGE does not list/)
})

test('cli: flags a USAGE flag the parser dropped', () => {
  const problems = check(
    cliProblems,
    changed(cliBase, 'packages/cli/src/index.ts', "    'cards-cache': 'strings',\n", ''),
  )
  assert.ok(
    problems.some((problem) => /USAGE gives `swipeline serve` `--cards-cache`/.test(problem)),
  )
})

test('cli: flags a documented command the CLI never dispatches', () => {
  const problems = check(
    cliProblems,
    changed(cliBase, 'packages/cli/src/index.ts', "command === 'doctor'", "command === 'status'"),
  )
  assert.ok(
    problems.some((problem) =>
      /documents `swipeline doctor`, but .* never dispatches it/.test(problem),
    ),
  )
})

test('cli: flags a node requirement that moved', () => {
  const problems = check(
    cliProblems,
    changed(
      cliBase,
      'packages/cli/src/index.ts',
      'MINIMUM_NODE_MAJOR = 24',
      'MINIMUM_NODE_MAJOR = 22',
    ),
  )
  assert.match(problems[0], /says node >=24; .* requires >=22/)
})

test('cli: flags an exit code the page omits', () => {
  const problems = check(
    cliProblems,
    changed(
      cliBase,
      'docs/reference/cli.md',
      '\n| `3` | Benchmark regression (`bench --gate`) |',
      '',
    ),
  )
  assert.match(problems[0], /lists exit codes 0, 1, 2; USAGE lists 0, 1, 2, 3/)
})

const THEMING_PAGE = [
  '# Theming',
  '',
  '## Tokens',
  '',
  '| Token | Purpose | Light | Dark |',
  '|---|---|---|---|',
  '| `--swl-color-bg` | Card surface | `#ffffff` | `#141625` |',
  '| `--swl-color-accent` | Accent | `#1e40af` | `#60a5fa` |',
  '| `--swl-space-1` | Tightest spacing | `4px` | `4px` |',
  '',
  '`tokenValue(name, theme)` — `var(--swl-color-bg, #ffffff)`, which is the fallback.',
  '',
  '## Worked example',
].join('\n')

const THEME_SOURCE = [
  'export const TOKEN_NAMES = [',
  "  'color-bg',",
  "  'color-accent',",
  "  'space-1',",
  '] as const',
  '',
  'export const lightTheme: Theme = Object.freeze({',
  "  'color-bg': '#ffffff',",
  "  'color-accent': '#1e40af',",
  "  'space-1': '4px',",
  '})',
  '',
  'export const darkTheme: Theme = Object.freeze({',
  "  'color-bg': '#141625',",
  "  'color-accent': '#60a5fa',",
  "  'space-1': '4px',",
  '})',
  '',
  'export function cssVar(name: TokenName): string {',
  `  return \`--swl-\${name}\``,
  '}',
  '',
  'export function tokenValue(name: TokenName, theme: Theme = lightTheme): string {',
  `  return \`var(\${cssVar(name)}, \${theme[name]})\``,
  '}',
].join('\n')

const themingBase = {
  'docs/reference/theming.md': THEMING_PAGE,
  'packages/theme/src/index.ts': THEME_SOURCE,
}

test('theming: accepts a token table that matches the vocabulary and both palettes', () => {
  assert.deepEqual(check(themingProblems, themingBase), [])
})

test('theming: flags a light value that moved in the palette', () => {
  const problems = check(
    themingProblems,
    changed(
      themingBase,
      'docs/reference/theming.md',
      '| Card surface | `#ffffff` |',
      '| Card surface | `#fefefe` |',
    ),
  )
  assert.match(problems[0], /gives --swl-color-bg the light value #fefefe; .* uses #ffffff/)
})

test('theming: flags a token the page omits', () => {
  const problems = check(
    themingProblems,
    changed(
      themingBase,
      'docs/reference/theming.md',
      '\n| `--swl-space-1` | Tightest spacing | `4px` | `4px` |',
      '',
    ),
  )
  assert.match(problems[0], /omits tokens the code defines: `--swl-space-1`/)
})

test('theming: flags a renamed token', () => {
  const problems = check(
    themingProblems,
    changed(themingBase, 'packages/theme/src/index.ts', "  'space-1',", "  'space-2',"),
  )
  assert.ok(
    problems.some((problem) =>
      /lists tokens the code does not define: `--swl-space-1`/.test(problem),
    ),
  )
})

test('theming: flags a tokenValue example the code would not produce', () => {
  const problems = check(
    themingProblems,
    changed(
      themingBase,
      'docs/reference/theming.md',
      'var(--swl-color-bg, #ffffff)',
      'var(--swl-color-bg, #eeeeee)',
    ),
  )
  assert.match(
    problems[0],
    /shows `var\(--swl-color-bg, #eeeeee\)`; .* produces `var\(--swl-color-bg, #ffffff\)`/,
  )
})

const SERVER_PAGE = [
  '# Self-host the server',
  '',
  '## API surface',
  '',
  '| Method | Path | Status |',
  '|---|---|---|',
  '| `POST` | `/events` | Implemented — validated, idempotent by event id |',
  '| `GET` | `/health` | Implemented |',
  '| `GET` | `/deck/:id/next?limit=…` | Implemented — ranked cards |',
  '| `GET` | `/collections/:id?actor=…` | Implemented — `later` today |',
  '| `GET` | `/cards?query=…` | Implemented when `cards` names an adapter |',
  '| `GET` | `/openapi.json` | Implemented — OpenAPI 3.1 |',
  '',
  '`POST /events` accepts an array or `{ "events": [...] }`.',
].join('\n')

const COLLECTIONS_BLOCK = [
  "  if (parts.length === 2 && parts[0] === 'collections') {",
  "    if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)",
  '    return',
  '  }',
  '',
  '',
].join('\n')

const SERVER_SOURCE = [
  "const COLLECTIONS = new Set(['later'])",
  '',
  'function handler(request, response) {',
  "  if (request.method === 'OPTIONS') return",
  "  const isHealthCheck = parts.length === 1 && parts[0] === 'health'",
  '',
  "  if (parts.length === 1 && parts[0] === 'health') {",
  "    if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)",
  '    return',
  '  }',
  '',
  "  if (parts.length === 1 && parts[0] === 'events') {",
  "    if (request.method !== 'POST') return methodNotAllowed(response, 'POST', cors)",
  '    return',
  '  }',
  '',
  "  if (parts.length === 3 && parts[0] === 'deck' && parts[2] === 'next') {",
  "    if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)",
  '    return',
  '  }',
  '',
  COLLECTIONS_BLOCK,
  "  if (parts.length === 1 && parts[0] === 'openapi.json') {",
  "    if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)",
  '    return',
  '  }',
  '',
  '  const cardsBinding = cardsRoutes?.get(normalizeCardsPath(url.pathname))',
  '  if (cardsBinding !== undefined) {',
  "    if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)",
  '    return',
  '  }',
  '',
  "  sendJson(response, 404, { error: 'not found' }, cors)",
  '}',
  '',
  'const cardsRoutes = options.cards === undefined ? undefined : cardsBindings(options.cards)',
].join('\n')

const serverBase = {
  'docs/guides/self-host-the-server.md': SERVER_PAGE,
  'packages/server/src/index.ts': SERVER_SOURCE,
}

test('server routes: accepts a route table that matches the handler', () => {
  assert.deepEqual(check(serverRouteProblems, serverBase), [])
})

test('server routes: flags a documented route the server does not serve', () => {
  const problems = check(
    serverRouteProblems,
    changed(serverBase, 'docs/guides/self-host-the-server.md', '`/openapi.json`', '`/metrics`'),
  )
  assert.ok(
    problems.some((problem) => /lists GET \/metrics, which .* does not serve/.test(problem)),
  )
})

test('server routes: flags a served route the table omits', () => {
  const problems = check(
    serverRouteProblems,
    changed(
      serverBase,
      'docs/guides/self-host-the-server.md',
      '\n| `GET` | `/collections/:id?actor=…` | Implemented — `later` today |',
      '',
    ),
  )
  assert.match(problems[0], /no row for GET \/collections\/\*, which .* serves/)
})

test('server routes: flags a page row for a route the handler dropped', () => {
  const problems = check(
    serverRouteProblems,
    changed(serverBase, 'packages/server/src/index.ts', COLLECTIONS_BLOCK, ''),
  )
  assert.match(problems[0], /lists GET \/collections\/\*, which .* does not serve/)
})

test('server routes: flags a collection list the code does not serve', () => {
  const problems = check(
    serverRouteProblems,
    changed(
      serverBase,
      'docs/guides/self-host-the-server.md',
      'Implemented — `later` today',
      'Implemented — `saved` today',
    ),
  )
  assert.match(problems[0], /lists collections saved; .* serves later/)
})

test('server routes: flags a conditional cards route the page calls unconditional', () => {
  const problems = check(
    serverRouteProblems,
    changed(
      serverBase,
      'docs/guides/self-host-the-server.md',
      'Implemented when `cards` names an adapter',
      'Implemented',
    ),
  )
  assert.match(problems[0], /lists `GET \/cards` as implemented unconditionally/)
})
