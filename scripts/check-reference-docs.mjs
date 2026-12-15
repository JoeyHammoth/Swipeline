/**
 * Keeps the reference pages that restate code in step with the code.
 *
 * Six pages describe shapes the repository owns elsewhere:
 * `docs/reference/config.md` mirrors the deck manifest and `EngineConfig`,
 * `docs/reference/binding-status.md` mirrors the bindings the conformance suite
 * drives, the schema pages copy the event shape and action weights,
 * `docs/reference/cli.md` mirrors `USAGE` and the flags each command parses,
 * `docs/reference/theming.md` copies the token vocabulary, and
 * `docs/guides/self-host-the-server.md` mirrors the routes `createServer`
 * registers. Each was written by hand and none is regenerated, so a renamed key,
 * a new default, a changed weight or a route added to the handler leaves the page
 * describing a toolkit that no longer exists.
 *
 * Usage: `pnpm docs:reference`
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const CONFIG = 'docs/reference/config.md'
const CORE_CONFIG = 'packages/core/src/config.ts'
const CORE_ENGINE = 'packages/core/src/engine.ts'
const HTTP_JSON = 'packages/adapter-http-json/src/index.ts'
const BINDING_STATUS = 'docs/reference/binding-status.md'
const BINDING_GUIDE = 'docs/guides/write-a-binding.md'
const BINDING_SPEC = 'e2e/binding-conformance.spec.ts'
const BINDING_TESTKIT = 'packages/binding-testkit/src/index.ts'
const SCHEMAS_DOC = 'docs/reference/schemas.md'
const EVENTS_DOC = 'docs/concepts/events-and-profiles.md'
const CORE_EVENT = 'packages/core/src/event.ts'
const CORE_PROFILE = 'packages/core/src/profile.ts'
const CORE_SCHEMA = 'packages/core/src/schema.ts'
const SCHEMA_DIR = 'docs/public/schemas'
const CLI_DOC = 'docs/reference/cli.md'
const CLI_SOURCE = 'packages/cli/src/index.ts'
const THEMING_DOC = 'docs/reference/theming.md'
const THEME_SOURCE = 'packages/theme/src/index.ts'
const SERVER_GUIDE = 'docs/guides/self-host-the-server.md'
const SERVER_SOURCE = 'packages/server/src/index.ts'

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
  ['eleven', 11],
  ['twelve', 12],
])

const read = (root, path) => readFileSync(join(root, path), 'utf8')

/** The text between `start` and `end`, or `undefined` when either is missing. */
function section(source, start, end) {
  const from = source.indexOf(start)
  if (from === -1) return undefined
  const to = source.indexOf(end, from + start.length)
  if (to === -1) return undefined
  return source.slice(from + start.length, to)
}

/** Markdown table rows as cell arrays, with the header and separator dropped. */
function rows(markdown) {
  return markdown
    .split('\n')
    .filter((line) => /^\|.*\|$/.test(line))
    .slice(2)
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    )
}

/** Every backticked token on one line or cell. */
function backticked(text) {
  return [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1])
}

/** A count the page states in words (`seven`) or digits (`7`). */
function countOf(word) {
  const value = NUMBER_WORDS.get(word.toLowerCase()) ?? Number(word)
  return Number.isInteger(value) ? value : undefined
}

/**
 * The keys at one indentation level of a `z.object({ … })` declaration. Nested
 * objects are indented further, so only the outer shape is read.
 */
function topLevelKeys(source, name, indent = 4) {
  const start = source.indexOf(`${name} = z`)
  if (start === -1) return undefined
  const open = source.indexOf('.object({', start)
  if (open === -1) return undefined
  const close = source.indexOf('\n  })', open)
  if (close === -1) return undefined
  const pattern = new RegExp(`^ {${indent}}(\\w+):`, 'gm')
  return [...source.slice(open, close).matchAll(pattern)].map((match) => match[1])
}

/** The optional and required keys of an `interface Name { … }` block. */
function interfaceKeys(source, name) {
  const start = source.indexOf(`interface ${name}`)
  if (start === -1) return undefined
  const close = source.indexOf('\n}', start)
  if (close === -1) return undefined
  const pattern = /^ {2}(\w+)\??:/gm
  return [...source.slice(start, close).matchAll(pattern)].map((match) => match[1])
}

/** The entries of an `Object.freeze({ key: 'value' })` declaration. */
function frozenPairs(source, name) {
  const match = source.match(new RegExp(`${name}[^=]*=\\s*Object\\.freeze\\(\\{([\\s\\S]*?)\\}\\)`))
  if (!match) return undefined
  return new Map([...match[1].matchAll(/(\w+):\s*'([^']+)'/g)].map((entry) => [entry[1], entry[2]]))
}

/** A numeric constant, or `undefined` when it is not declared. */
function codedNumber(source, name) {
  const match = source.match(new RegExp(`${name}\\s*=\\s*(\\d+(?:\\.\\d+)?)`))
  return match ? Number(match[1]) : undefined
}

function compareKeys(problems, label, documented, coded, pagePath, codePath) {
  if (!coded) {
    problems.push(`${codePath}: cannot read ${label} keys to compare with the page`)
    return
  }
  const missing = coded.filter((key) => !documented.includes(key))
  const extra = documented.filter((key) => !coded.includes(key))
  if (missing.length > 0) {
    problems.push(
      `${pagePath} omits ${label} keys the code defines: ${missing.map((key) => `\`${key}\``).join(', ')}`,
    )
  }
  if (extra.length > 0) {
    problems.push(
      `${pagePath} lists ${label} keys the code does not define: ${extra.map((key) => `\`${key}\``).join(', ')}`,
    )
  }
}

/**
 * `docs/reference/config.md` against `deckManifestSchema`, `EngineConfig` and the
 * HTTP/JSON adapter's pagination defaults.
 */
export function configProblems(root) {
  const problems = []
  const page = read(root, CONFIG)
  const config = read(root, CORE_CONFIG)
  const engine = read(root, CORE_ENGINE)
  const httpJson = read(root, HTTP_JSON)

  const manifestSection = section(page, '## Manifest', '## `source`')
  if (!manifestSection) {
    problems.push(`${CONFIG}: no "## Manifest" table to compare the manifest schema against`)
  } else {
    const documented = [
      ...new Set(rows(manifestSection).map((cells) => backticked(cells[0] ?? '')[0])),
    ].filter(Boolean)
    compareKeys(
      problems,
      'manifest',
      documented,
      topLevelKeys(config, 'deckManifestSchema'),
      CONFIG,
      CORE_CONFIG,
    )

    const notes = new Map(
      rows(manifestSection).map((cells) => [backticked(cells[0] ?? '')[0], cells[2] ?? '']),
    )

    const bound = notes.get('undoDepth')?.match(/(\d+)\s*[–-]\s*(\d+)/)
    const codedBound = config.match(/undoDepth: z\.number\(\)\.int\(\)\.min\((\d+)\)\.max\((\d+)\)/)
    if (!bound) {
      problems.push(`${CONFIG}: no "0–50" undoDepth bound to compare the manifest schema against`)
    } else if (!codedBound) {
      problems.push(`${CORE_CONFIG}: no undoDepth min/max bound to compare the page against`)
    } else if (bound[1] !== codedBound[1] || bound[2] !== codedBound[2]) {
      problems.push(
        `${CONFIG} bounds undoDepth to ${bound[1]}–${bound[2]}; ${CORE_CONFIG} uses ${codedBound[1]}–${codedBound[2]}`,
      )
    }

    const templates = backticked(notes.get('template') ?? '')
    const codedTemplates = config.match(/template: z\.enum\(\[([^\]]*)\]\)/)
    if (templates.length === 0) {
      problems.push(`${CONFIG}: no template names to compare the manifest enum against`)
    } else if (!codedTemplates) {
      problems.push(`${CORE_CONFIG}: no template enum to compare the page against`)
    } else {
      const names = [...codedTemplates[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
      const missing = names.filter((name) => !templates.includes(name))
      const extra = templates.filter((name) => !names.includes(name))
      if (missing.length > 0 || extra.length > 0) {
        problems.push(
          `${CONFIG} names templates ${templates.join(', ')}; ${CORE_CONFIG} allows ${names.join(', ')}`,
        )
      }
    }
  }

  const paginationSection = section(page, '### Pagination', '## Code config')
  if (!paginationSection) {
    problems.push(`${CONFIG}: no "### Pagination" table to compare the adapter against`)
  } else {
    const paginationRows = rows(paginationSection)
    const documented = paginationRows.map((cells) => backticked(cells[0] ?? '')[0]).filter(Boolean)
    const coded = config.match(/type: z\.enum\(\[([^\]]*)\]\)/)
    if (!coded) {
      problems.push(`${CORE_CONFIG}: no pagination enum to compare the page against`)
    } else {
      const modes = [...coded[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
      if (documented.join(',') !== modes.join(',')) {
        problems.push(
          `${CONFIG} documents pagination modes ${documented.join(', ')}; ${CORE_CONFIG} allows ${modes.join(', ')}`,
        )
      }
    }

    for (const cells of paginationRows) {
      const fallback = (cells[1] ?? '').match(/default `([^`]+)`/)
      if (fallback && !httpJson.includes(`?? '${fallback[1]}'`)) {
        problems.push(
          `${CONFIG} says the ${backticked(cells[0] ?? '')[0] ?? 'pagination'} option defaults to \`${fallback[1]}\`; ${HTTP_JSON} does not`,
        )
      }
    }

    if (
      page.includes('`type` is accepted as an alias for `mode`') &&
      !httpJson.includes('pagination.type ?? pagination.mode')
    ) {
      problems.push(`${HTTP_JSON}: no "pagination.type ?? pagination.mode" alias for the manifest`)
    }
  }

  const engineSection = section(page, '## Code config', '## Stores')
  if (!engineSection) {
    problems.push(`${CONFIG}: no "## Code config" table to compare \`EngineConfig\` against`)
    return problems
  }

  const engineRows = rows(engineSection)
  const coded = interfaceKeys(engine, 'EngineConfig')
  // A row may name a nested option (`prefetch.buffer` / `refillAt`); only the
  // token that is a top-level field counts toward the key set.
  const documented = [
    ...new Set(
      engineRows.flatMap((cells) => {
        const tokens = backticked(cells[0] ?? '')
        const primary = tokens[0]?.split('.')[0]
        const others = tokens.slice(1).filter((token) => coded?.includes(token))
        return [primary, ...others]
      }),
    ),
  ].filter(Boolean)
  compareKeys(problems, 'EngineConfig', documented, coded, CONFIG, CORE_ENGINE)

  const defaults = new Map(
    engineRows.map((cells) => [backticked(cells[0] ?? '')[0]?.split('.')[0], cells[1] ?? '']),
  )

  const eventsDefault = defaults.get('events')
  if (eventsDefault !== undefined && !eventsDefault.includes('MemoryEventStore')) {
    problems.push(`${CONFIG}: the events default is "${eventsDefault}", not \`MemoryEventStore\``)
  } else if (!engine.includes('new MemoryEventStore()')) {
    problems.push(`${CORE_ENGINE}: no "new MemoryEventStore()" default for the events field`)
  }

  const documentedActions = new Map(
    [...(defaults.get('actions') ?? '').matchAll(/(\w+)\/(\w+)/g)].map((match) => [
      match[1],
      match[2],
    ]),
  )
  const codedActions = frozenPairs(engine, 'DEFAULT_ACTIONS')
  if (!codedActions) {
    problems.push(`${CORE_ENGINE}: no DEFAULT_ACTIONS map to compare the page against`)
  } else {
    for (const [direction, action] of codedActions) {
      if (documentedActions.get(direction) !== action) {
        problems.push(
          `${CONFIG} maps ${direction} to ${documentedActions.get(direction) ?? 'nothing'}; ${CORE_ENGINE} maps it to ${action}`,
        )
      }
    }
  }

  const prefetch = [...(defaults.get('prefetch') ?? '').matchAll(/\d+/g)].map((match) =>
    Number(match[0]),
  )
  const buffer = codedNumber(engine, 'DEFAULT_BUFFER')
  const refillAt = codedNumber(engine, 'DEFAULT_REFILL_AT')
  if (prefetch.length !== 2) {
    problems.push(`${CONFIG}: no "N / N" prefetch default to compare the engine against`)
  } else if (buffer === undefined || refillAt === undefined) {
    problems.push(
      `${CORE_ENGINE}: no DEFAULT_BUFFER and DEFAULT_REFILL_AT to compare the page against`,
    )
  } else if (prefetch[0] !== buffer || prefetch[1] !== refillAt) {
    problems.push(
      `${CONFIG} states prefetch defaults ${prefetch[0]} / ${prefetch[1]}; ${CORE_ENGINE} uses ${buffer} / ${refillAt}`,
    )
  }

  const undoDefault = Number(defaults.get('undoDepth'))
  const codedUndo = codedNumber(engine, 'DEFAULT_UNDO_DEPTH')
  if (!Number.isInteger(undoDefault)) {
    problems.push(`${CONFIG}: no undoDepth default to compare the engine against`)
  } else if (codedUndo === undefined) {
    problems.push(`${CORE_ENGINE}: no DEFAULT_UNDO_DEPTH to compare the page against`)
  } else if (undoDefault !== codedUndo) {
    problems.push(
      `${CONFIG} states an undoDepth default of ${undoDefault}; ${CORE_ENGINE} uses ${codedUndo}`,
    )
  }

  return problems
}

/** The bindings `e2e/binding-conformance.spec.ts` drives. */
function codedFixtures(source) {
  const match = source.match(/const FIXTURES\s*=\s*\[([^\]]*)\]/)
  if (!match) return undefined
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1])
}

/** The package name a workspace directory declares. */
function packageAt(root, dir) {
  const path = join(root, 'packages', dir, 'package.json')
  if (!existsSync(path)) return undefined
  try {
    return JSON.parse(readFileSync(path, 'utf8')).name
  } catch {
    return undefined
  }
}

/**
 * `docs/reference/binding-status.md` (and the guide that repeats its conformance
 * list) against the bindings the suite drives and the checks it makes.
 */
export function bindingStatusProblems(root) {
  const problems = []
  const page = read(root, BINDING_STATUS)
  const guide = read(root, BINDING_GUIDE)
  const spec = read(root, BINDING_SPEC)
  const testkit = read(root, BINDING_TESTKIT)

  const fixtures = codedFixtures(spec)
  if (!fixtures) {
    return [`${BINDING_SPEC}: no FIXTURES list to compare the binding table against`]
  }

  const header = '| Binding | Package | Status | jsdom suite | Browser suite |'
  const start = page.indexOf(header)
  if (start === -1) {
    return [`${BINDING_STATUS}: no binding table to compare with ${BINDING_SPEC}`]
  }
  const end = page.indexOf('\n\n', start)
  const tableRows = rows(end === -1 ? page.slice(start) : page.slice(start, end))

  const covered = new Set()
  const passingRows = []
  for (const cells of tableRows) {
    const binding = cells[0] ?? ''
    const packageName = backticked(cells[1] ?? '')[0]
    const status = cells[2] ?? ''
    const jsdom = cells[3] ?? ''
    const browser = cells[4] ?? ''

    if (packageName) {
      const dir = packageName.split('/').pop()
      const actual = packageAt(root, dir)
      if (actual !== packageName) {
        problems.push(
          `${BINDING_STATUS}: ${binding} names ${packageName}, but packages/${dir} is ${actual ?? 'missing'}`,
        )
      }
    }

    const link = jsdom.match(/blob\/main\/([^)\s]+)/)
    if (link) {
      if (!existsSync(join(root, link[1]))) {
        problems.push(`${BINDING_STATUS}: ${binding} links ${link[1]}, which does not exist`)
      }
    }

    if (status.includes('Official — passing')) {
      passingRows.push({ binding, packageName, jsdom, browser })
      const fixture = packageName?.split('/').pop()
      if (!fixture) {
        problems.push(`${BINDING_STATUS}: ${binding} passes but names no package`)
        continue
      }
      if (!fixtures.includes(fixture)) {
        problems.push(
          `${BINDING_STATUS}: ${binding} is passing, but ${BINDING_SPEC} does not drive the ${fixture} fixture`,
        )
      } else {
        covered.add(fixture)
      }
      if (link && existsSync(join(root, link[1]))) {
        if (!read(root, link[1]).includes('assertBindingConformance')) {
          problems.push(
            `${link[1]}: ${binding}'s jsdom suite does not call assertBindingConformance`,
          )
        }
      }
    }

    if (status.startsWith('Planned') && packageName) {
      problems.push(`${BINDING_STATUS}: ${binding} is planned but names the package ${packageName}`)
    }
  }

  for (const fixture of fixtures) {
    if (!covered.has(fixture)) {
      problems.push(
        `${BINDING_SPEC}: drives the ${fixture} fixture, but ${BINDING_STATUS} has no passing row for it`,
      )
    }
  }

  if (passingRows.some((row) => row.browser.includes('WebKit'))) {
    if (!existsSync(join(root, 'playwright.webkit.config.ts'))) {
      problems.push(
        `${BINDING_STATUS}: claims a WebKit run, but playwright.webkit.config.ts does not exist`,
      )
    }
  }

  const checksMatch = spec.match(/checks:\s*(\d+)/)
  const checks = checksMatch ? Number(checksMatch[1]) : undefined
  const increments = (testkit.match(/checks \+= 1/g) ?? []).length
  if (checks === undefined) {
    problems.push(`${BINDING_SPEC}: no "checks: N" report to compare the table with`)
  } else if (increments !== checks) {
    problems.push(
      `${BINDING_SPEC} reports ${checks} checks per binding; ${BINDING_TESTKIT} makes ${increments}`,
    )
  }

  const claim = page
    .replace(/\s+/g, ' ')
    .match(
      /Every binding passes the same (\w+) behaviours through `assertBindingConformance`: (.+?)\. A failing binding/,
    )
  let claimItems
  if (!claim) {
    problems.push(`${BINDING_STATUS}: no "same N behaviours" list to compare the suite with`)
  } else {
    const stated = countOf(claim[1])
    claimItems = claim[2].split(/,\s*/).filter(Boolean)
    if (stated === undefined) {
      problems.push(`${BINDING_STATUS}: cannot read the behaviour count "${claim[1]}"`)
    } else if (checks !== undefined && stated !== checks) {
      problems.push(
        `${BINDING_STATUS} states ${stated} conformance behaviours; the suite makes ${checks} checks`,
      )
    }
    if (checks !== undefined && claimItems.length !== checks) {
      problems.push(
        `${BINDING_STATUS} lists ${claimItems.length} conformance behaviours; the suite makes ${checks} checks`,
      )
    }
  }

  const pageList = page.replace(/\s+/g, ' ').match(/one page per binding \(([^)]*)\)/)
  if (!pageList) {
    problems.push(`${BINDING_STATUS}: no "one page per binding" list to compare with the suite`)
  } else {
    const named = [...pageList[1].matchAll(/`\/([^`]+\.html)`/g)].map((match) => match[1])
    const expected = fixtures.map((fixture) => `${fixture}.html`)
    const missing = expected.filter((name) => !named.includes(name))
    const extra = named.filter((name) => !expected.includes(name))
    if (missing.length > 0 || extra.length > 0) {
      problems.push(
        `${BINDING_STATUS} lists fixture pages ${named.join(', ')}; ${BINDING_SPEC} drives ${expected.join(', ')}`,
      )
    }
  }

  const guideMatch = guide.replace(/\s+/g, ' ').match(/Covered: (.+?)\. Failures/)
  const guideItems = guideMatch ? guideMatch[1].split(/,\s*/).filter(Boolean) : undefined
  if (!guideItems) {
    problems.push(`${BINDING_GUIDE}: no "Covered:" list to compare with the conformance suite`)
  } else if (checks !== undefined && guideItems.length !== checks) {
    problems.push(
      `${BINDING_GUIDE} lists ${guideItems.length} conformance behaviours; the suite makes ${checks} checks`,
    )
  }

  // The suite asserts the root is an HTMLElement, not that it receives pointer
  // gestures; the browser run checks touch-action separately. Both pages used to
  // promise the latter under the conformance name.
  for (const [path, list] of [
    [BINDING_STATUS, claimItems],
    [BINDING_GUIDE, guideItems],
  ]) {
    if (list && !list.join(' ').includes('HTMLElement')) {
      problems.push(
        `${path} lists the conformance behaviours without the \`HTMLElement\` root the suite checks`,
      )
    }
  }

  return problems
}

/** The first fenced JSON block after a heading. */
function jsonBlock(markdown, heading) {
  const start = markdown.indexOf(heading)
  if (start === -1) return undefined
  const end = markdown.indexOf('\n## ', start + heading.length)
  const region = end === -1 ? markdown.slice(start) : markdown.slice(start, end)
  const match = region.match(/```json\n([\s\S]*?)\n```/)
  if (!match) return undefined
  try {
    return JSON.parse(match[1])
  } catch {
    return undefined
  }
}

/** A documented example checked against the JSON Schema generated from the code. */
function exampleProblems(problems, name, example, schema) {
  if (!example) {
    problems.push(`${SCHEMAS_DOC}: no ${name} example to compare with the JSON Schema`)
    return
  }
  if (!schema) {
    problems.push(`${SCHEMA_DIR}: no ${name} JSON Schema to compare the example against`)
    return
  }
  const properties = Object.keys(schema.properties ?? {})
  const keys = Object.keys(example)
  const extra = keys.filter((key) => !properties.includes(key))
  const missing = (schema.required ?? []).filter((key) => !keys.includes(key))
  if (extra.length > 0) {
    problems.push(
      `${SCHEMAS_DOC}'s ${name} example uses ${extra.map((key) => `\`${key}\``).join(', ')}, which the schema does not define`,
    )
  }
  if (missing.length > 0) {
    problems.push(
      `${SCHEMAS_DOC}'s ${name} example omits required ${missing.map((key) => `\`${key}\``).join(', ')}`,
    )
  }
}

/**
 * The SwipeEvent shape in `docs/reference/schemas.md` and the weights in
 * `docs/concepts/events-and-profiles.md` against `@swipeline/core` and the
 * generated JSON Schema.
 */
export function eventDocsProblems(root) {
  const problems = []
  const schemas = read(root, SCHEMAS_DOC)
  const events = read(root, EVENTS_DOC)
  const eventSource = read(root, CORE_EVENT)
  const profileSource = read(root, CORE_PROFILE)
  const schemaSource = read(root, CORE_SCHEMA)
  const eventJson = JSON.parse(read(root, join(SCHEMA_DIR, 'swipe-event.schema.json')))
  const cardJson = JSON.parse(read(root, join(SCHEMA_DIR, 'card.schema.json')))
  const profileJson = JSON.parse(read(root, join(SCHEMA_DIR, 'profile.schema.json')))

  exampleProblems(problems, 'Card', jsonBlock(schemas, '## Card'), cardJson)
  exampleProblems(problems, 'SwipeEvent', jsonBlock(schemas, '## SwipeEvent'), eventJson)
  exampleProblems(problems, 'Profile', jsonBlock(schemas, '## Profile'), profileJson)

  const knownMatch = eventSource.match(/KNOWN_ACTIONS = \[([^\]]*)\]/)
  const known = knownMatch
    ? [...knownMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
    : undefined
  if (!known) {
    problems.push(`${CORE_EVENT}: no KNOWN_ACTIONS list to compare the event docs against`)
  }

  const example = jsonBlock(schemas, '## SwipeEvent')
  if (example) {
    if (known && !known.includes(example.action)) {
      problems.push(
        `${SCHEMAS_DOC}'s SwipeEvent example uses action "${example.action}", which is not a known action`,
      )
    }
    const pattern = eventJson.properties?.id?.pattern
    if (pattern && !new RegExp(pattern).test(example.id)) {
      problems.push(
        `${SCHEMAS_DOC}'s SwipeEvent example id "${example.id}" does not match the ULID pattern`,
      )
    }
    const version = codedNumber(schemaSource, 'SCHEMA_VERSION')
    if (version !== undefined && example.schemaVersion !== version) {
      problems.push(
        `${SCHEMAS_DOC}'s SwipeEvent example is schemaVersion ${example.schemaVersion}; the code is ${version}`,
      )
    }
  }

  const flat = schemas.replace(/\s+/g, ' ')
  if (known) {
    const claim = flat.match(/`action` accepts the (\w+) known actions/)
    const stated = claim ? countOf(claim[1]) : undefined
    if (stated === undefined) {
      problems.push(`${SCHEMAS_DOC}: no "N known actions" claim to compare KNOWN_ACTIONS against`)
    } else if (stated !== known.length) {
      problems.push(
        `${SCHEMAS_DOC} lists ${stated} known actions; ${CORE_EVENT} defines ${known.length}`,
      )
    }
  }

  const ulidClaim = flat.match(/`id` is a ULID: (\d+) characters/)
  const ulidPattern = schemaSource.match(/ULID_PATTERN = \/\^\[[^\]]+\]\{(\d+)\}\$\//)
  if (!ulidClaim) {
    problems.push(`${SCHEMAS_DOC}: no "N characters" ULID claim to compare the pattern against`)
  } else if (!ulidPattern) {
    problems.push(`${CORE_SCHEMA}: no ULID_PATTERN length to compare the page against`)
  } else if (ulidClaim[1] !== ulidPattern[1]) {
    problems.push(
      `${SCHEMAS_DOC} says a ULID has ${ulidClaim[1]} characters; ${CORE_SCHEMA} matches ${ulidPattern[1]}`,
    )
  }

  const versionClaim = flat.match(/Every payload carries `schemaVersion: (\d+)`/)
  const version = codedNumber(schemaSource, 'SCHEMA_VERSION')
  if (!versionClaim) {
    problems.push(`${SCHEMAS_DOC}: no "schemaVersion: N" claim to compare SCHEMA_VERSION against`)
  } else if (version !== undefined && Number(versionClaim[1]) !== version) {
    problems.push(
      `${SCHEMAS_DOC} says schemaVersion ${versionClaim[1]}; ${CORE_SCHEMA} defines ${version}`,
    )
  }

  const block = events.match(/interface SwipeEvent \{([\s\S]*?)\n\}/)
  if (!block) {
    problems.push(`${EVENTS_DOC}: no SwipeEvent interface to compare with the schema`)
  } else {
    const documented = [...block[1].matchAll(/^ {2}(\w+)\??:/gm)].map((match) => match[1])
    compareKeys(
      problems,
      'SwipeEvent',
      documented,
      Object.keys(eventJson.properties ?? {}),
      EVENTS_DOC,
      join(SCHEMA_DIR, 'swipe-event.schema.json'),
    )

    const comment = block[1].match(/action: SwipeAction \/\/ ([^\n]+)/)
    if (!comment) {
      problems.push(`${EVENTS_DOC}: no action comment listing the known actions`)
    } else {
      const listed = comment[1]
        .split('|')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== 'custom')
      if (known && listed.join(',') !== known.join(',')) {
        problems.push(
          `${EVENTS_DOC} lists actions ${listed.join(', ')}; ${CORE_EVENT} defines ${known.join(', ')}`,
        )
      }
    }
  }

  const weightSection = section(events, '## Actions and weights', '## Deriving a profile')
  const codedWeights = profileSource.match(
    /DEFAULT_ACTION_WEIGHTS[^=]*=\s*Object\.freeze\(\{([\s\S]*?)\n\}\)/,
  )
  if (!weightSection) {
    problems.push(`${EVENTS_DOC}: no "Actions and weights" table to compare the profile code with`)
  } else if (!codedWeights) {
    problems.push(`${CORE_PROFILE}: no DEFAULT_ACTION_WEIGHTS map to compare the page against`)
  } else {
    const weights = new Map(
      [...codedWeights[1].matchAll(/(\w+):\s*(-?\d+(?:\.\d+)?)/g)].map((match) => [
        match[1],
        Number(match[2]),
      ]),
    )
    const documented = new Map()
    let customWeight
    for (const cells of rows(weightSection)) {
      const action = backticked(cells[0] ?? '')[0]
      const value = cells[1]?.match(/([+-]?\d+(?:\.\d+)?)/)
      if ((cells[0] ?? '').startsWith('custom')) {
        customWeight = value ? Number(value[1]) : undefined
        continue
      }
      if (!action || action === 'undo' || !value) continue
      documented.set(action, Number(value[1]))
    }
    for (const [action, value] of weights) {
      if (documented.get(action) !== value) {
        problems.push(
          `${EVENTS_DOC} gives ${action} weight ${documented.get(action) ?? 'nothing'}; ${CORE_PROFILE} uses ${value}`,
        )
      }
    }
    for (const action of documented.keys()) {
      if (!weights.has(action)) {
        problems.push(
          `${EVENTS_DOC} lists the ${action} weight, but ${CORE_PROFILE} has no DEFAULT_ACTION_WEIGHTS entry for it`,
        )
      }
    }
    if (customWeight !== undefined) {
      if (customWeight !== 0) {
        problems.push(`${EVENTS_DOC} gives custom actions weight ${customWeight}, not 0`)
      } else if (!profileSource.includes('?? 0')) {
        problems.push(`${CORE_PROFILE}: no "?? 0" fallback for custom actions`)
      }
    }
  }

  return problems
}

/** `--flag` names on a usage line or table row, without their values. */
function flagNames(text) {
  return [...text.matchAll(/(?<![\w-])--([a-z][a-z0-9-]*)/g)].map((match) => match[1])
}

const quoteFlags = (flags) => flags.map((flag) => `\`--${flag}\``).join(', ')

/** The `swipeline …` lines of the CLI's `USAGE` help text. */
function usageCommands(source) {
  const block = section(source, 'Usage:', '\n\ninit')
  if (!block) return undefined
  return block
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('swipeline '))
    .map((line) => {
      const text = line.slice('swipeline '.length)
      return { command: text.split(/\s+/)[0], flags: flagNames(text) }
    })
}

/** The commands in `docs/reference/cli.md`'s "Implemented" table. */
function documentedCommands(page) {
  const block = section(page, '## Implemented', '```')
  if (!block) return undefined
  return [...block.matchAll(/^\| `swipeline ([^`]+)`/gm)].map((match) => ({
    command: match[1].split(/\s+/)[0],
    flags: flagNames(match[1]),
  }))
}

/** The flag names a command's `parseFlags(args, { … })` spec accepts. */
function specFlags(source, declaration) {
  const start = source.indexOf(declaration)
  if (start === -1) return undefined
  const open = source.indexOf('parseFlags(args, {', start)
  if (open === -1) return undefined
  // A spec is one line (`{ template: 'string' }`) or several, but always closes
  // with `})`; a flag value is a quoted kind, so nothing else can.
  const close = source.indexOf('})', open)
  if (close === -1) return undefined
  return [
    ...source
      .slice(open, close)
      .matchAll(/(?:^|[{,]\s*)'?([a-z][a-z0-9-]*)'?: '(?:string|integer|strings|boolean)'/gm),
  ].map((match) => match[1])
}

/** Commands that read flags, and the declaration whose spec holds them. */
const CLI_FLAG_SPECS = new Map([
  ['init', 'async function init('],
  ['source', 'async function sourceAdd('],
  ['dev', 'async function dev('],
  ['serve', 'export function parseServeOptions('],
  ['export', 'async function exportHistory('],
  ['doctor', 'async function doctor('],
  ['bench', 'async function bench('],
])

/**
 * `docs/reference/cli.md` against `USAGE` and the flags each command parses. The
 * page, the help text and the parser are three copies of one command list, and a
 * flag added to one of them only is the drift this catches.
 */
export function cliProblems(root) {
  const problems = []
  const page = read(root, CLI_DOC)
  const source = read(root, CLI_SOURCE)

  const usage = usageCommands(source)
  const documented = documentedCommands(page)
  if (!usage) {
    problems.push(`${CLI_SOURCE}: no "Usage:" block in USAGE to compare with ${CLI_DOC}`)
    return problems
  }
  if (!documented) {
    problems.push(
      `${CLI_DOC}: no "## Implemented" table of \`swipeline …\` rows to compare with USAGE`,
    )
    return problems
  }

  const usageByCommand = new Map(usage.map((entry) => [entry.command, entry]))
  const documentedByCommand = new Map(documented.map((entry) => [entry.command, entry]))

  for (const command of usageByCommand.keys()) {
    if (!documentedByCommand.has(command)) {
      problems.push(`${CLI_DOC}: no row for \`swipeline ${command}\`, which USAGE lists`)
    }
  }
  for (const command of documentedByCommand.keys()) {
    if (!usageByCommand.has(command)) {
      problems.push(`${CLI_DOC}: documents \`swipeline ${command}\`, which USAGE does not list`)
    }
    if (!source.includes(`command === '${command}'`)) {
      problems.push(
        `${CLI_DOC}: documents \`swipeline ${command}\`, but ${CLI_SOURCE} never dispatches it`,
      )
    }
  }

  for (const [command, declaration] of CLI_FLAG_SPECS) {
    const entry = documentedByCommand.get(command)
    if (!entry) continue
    const spec = specFlags(source, declaration)
    if (!spec) {
      problems.push(
        `${CLI_SOURCE}: cannot read the flags \`swipeline ${command}\` parses to compare with ${CLI_DOC}`,
      )
      continue
    }

    const documentedExtra = entry.flags.filter((flag) => !spec.includes(flag))
    const documentedMissing = spec.filter((flag) => !entry.flags.includes(flag))
    if (documentedExtra.length > 0) {
      problems.push(
        `${CLI_DOC}: \`swipeline ${command}\` documents ${quoteFlags(documentedExtra)}, which the command does not parse`,
      )
    }
    if (documentedMissing.length > 0) {
      problems.push(
        `${CLI_DOC}: \`swipeline ${command}\` omits ${quoteFlags(documentedMissing)}, which the command parses`,
      )
    }

    const usageFlags = usageByCommand.get(command)?.flags ?? []
    const usageExtra = usageFlags.filter((flag) => !spec.includes(flag))
    const usageMissing = spec.filter((flag) => !usageFlags.includes(flag))
    if (usageExtra.length > 0) {
      problems.push(
        `${CLI_SOURCE}: USAGE gives \`swipeline ${command}\` ${quoteFlags(usageExtra)}, which the command does not parse`,
      )
    }
    if (usageMissing.length > 0) {
      problems.push(
        `${CLI_SOURCE}: USAGE omits ${quoteFlags(usageMissing)} from \`swipeline ${command}\``,
      )
    }
  }

  // These take positionals only, so a documented flag is a promise nothing keeps.
  for (const command of ['validate', 'import']) {
    const entry = documentedByCommand.get(command)
    if (entry && entry.flags.length > 0) {
      problems.push(
        `${CLI_DOC}: \`swipeline ${command}\` documents ${quoteFlags(entry.flags)}, but the command parses no flags`,
      )
    }
  }

  const flat = page.replace(/\s+/g, ' ')
  const nodeClaim = flat.match(/runtime against the `>=(\d+)` requirement/)
  const codedNode = codedNumber(source, 'MINIMUM_NODE_MAJOR')
  if (!nodeClaim) {
    problems.push(
      `${CLI_DOC}: no "runtime against the \`>=N\` requirement" claim to compare MINIMUM_NODE_MAJOR against`,
    )
  } else if (codedNode === undefined) {
    problems.push(`${CLI_SOURCE}: no MINIMUM_NODE_MAJOR to compare the page against`)
  } else if (Number(nodeClaim[1]) !== codedNode) {
    problems.push(`${CLI_DOC} says node >=${nodeClaim[1]}; ${CLI_SOURCE} requires >=${codedNode}`)
  }

  const exitStart = page.indexOf('## Exit codes')
  if (exitStart === -1) {
    problems.push(`${CLI_DOC}: no "## Exit codes" table to compare USAGE against`)
  } else {
    const codes = rows(page.slice(exitStart))
      .map((cells) => Number(backticked(cells[0] ?? '')[0]))
      .filter((code) => Number.isInteger(code))
    const stated = source.match(/Exit codes: ([^\n`]+)/)
    const usageCodes = stated
      ? [...stated[1].matchAll(/(\d+)\s+[a-z]/g)].map((match) => Number(match[1]))
      : undefined
    if (!stated || !usageCodes) {
      problems.push(`${CLI_SOURCE}: no "Exit codes:" line in USAGE to compare the page against`)
    } else if (codes.join(',') !== usageCodes.join(',')) {
      problems.push(
        `${CLI_DOC} lists exit codes ${codes.join(', ')}; USAGE lists ${usageCodes.join(', ')}`,
      )
    }
  }

  return problems
}

/** The entries of a `const NAME = ['a', 'b']` string array. */
function stringArray(source, name) {
  const match = source.match(new RegExp(`${name} = \\[([\\s\\S]*?)\\]`))
  if (!match) return undefined
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1])
}

/** The `'token': 'value'` entries of an `Object.freeze({ … })` palette. */
function frozenStrings(source, name) {
  const match = source.match(
    new RegExp(`${name}[^=]*=\\s*Object\\.freeze\\(\\{([\\s\\S]*?)\\n\\}\\)`),
  )
  if (!match) return undefined
  return new Map(
    [...match[1].matchAll(/'([\w-]+)':\s*'([^']*)'/g)].map((entry) => [entry[1], entry[2]]),
  )
}

/**
 * `docs/reference/theming.md`'s token table against `TOKEN_NAMES`, `cssVar` and the
 * two palettes. A token renamed or recoloured in the package used to leave the
 * table advertising a custom property the bindings no longer read.
 */
export function themingProblems(root) {
  const problems = []
  const page = read(root, THEMING_DOC)
  const source = read(root, THEME_SOURCE)

  const tokens = stringArray(source, 'TOKEN_NAMES')
  const light = frozenStrings(source, 'lightTheme')
  const dark = frozenStrings(source, 'darkTheme')
  if (!tokens || !light || !dark) {
    return [
      `${THEME_SOURCE}: cannot read TOKEN_NAMES, lightTheme and darkTheme to compare with ${THEMING_DOC}`,
    ]
  }

  const prefix = source.match(/`(--[a-z][a-z0-9-]*?)-\$\{name\}`/)?.[1]
  if (!prefix) {
    problems.push(`${THEME_SOURCE}: no cssVar template to derive the token prefix from`)
    return problems
  }

  for (const [label, palette] of [
    ['lightTheme', light],
    ['darkTheme', dark],
  ]) {
    const missing = tokens.filter((token) => !palette.has(token))
    const extra = [...palette.keys()].filter((token) => !tokens.includes(token))
    if (missing.length > 0) {
      problems.push(
        `${THEME_SOURCE}: ${label} has no value for ${missing.map((token) => `\`${token}\``).join(', ')}, which TOKEN_NAMES lists`,
      )
    }
    if (extra.length > 0) {
      problems.push(
        `${THEME_SOURCE}: ${label} defines ${extra.map((token) => `\`${token}\``).join(', ')}, which TOKEN_NAMES does not list`,
      )
    }
  }

  const tokenStart = page.indexOf('## Tokens')
  const tokenRest = tokenStart === -1 ? undefined : page.slice(tokenStart + '## Tokens'.length)
  const tokenEnd = tokenRest?.search(/\n## /) ?? -1
  const table =
    tokenRest === undefined ? undefined : tokenRest.slice(0, tokenEnd === -1 ? undefined : tokenEnd)
  if (!table) {
    problems.push(`${THEMING_DOC}: no "## Tokens" table to compare TOKEN_NAMES against`)
    return problems
  }

  const documented = new Map()
  for (const cells of rows(table)) {
    const name = backticked(cells[0] ?? '')[0]
    if (!name) continue
    documented.set(name, {
      light: backticked(cells[2] ?? '')[0],
      dark: backticked(cells[3] ?? '')[0],
    })
  }

  const expected = new Map(tokens.map((token) => [`${prefix}-${token}`, token]))
  const missing = [...expected.keys()].filter((name) => !documented.has(name))
  const extra = [...documented.keys()].filter((name) => !expected.has(name))
  if (missing.length > 0) {
    problems.push(
      `${THEMING_DOC} omits tokens the code defines: ${missing.map((name) => `\`${name}\``).join(', ')}`,
    )
  }
  if (extra.length > 0) {
    problems.push(
      `${THEMING_DOC} lists tokens the code does not define: ${extra.map((name) => `\`${name}\``).join(', ')}`,
    )
  }

  for (const [name, token] of expected) {
    const row = documented.get(name)
    if (!row) continue
    for (const [column, palette] of [
      ['light', light],
      ['dark', dark],
    ]) {
      const coded = palette.get(token)
      if (coded === undefined) continue
      if (row[column] !== coded) {
        problems.push(
          `${THEMING_DOC} gives ${name} the ${column} value ${row[column] ?? 'nothing'}; ${THEME_SOURCE} uses ${coded}`,
        )
      }
    }
  }

  const lightBg = light.get('color-bg')
  if (page.includes('tokenValue(name, theme)')) {
    const example = page.replace(/\s+/g, ' ').match(/`tokenValue\(name, theme\)`[^`]*`([^`]+)`/)
    const generated = lightBg === undefined ? undefined : `var(${prefix}-color-bg, ${lightBg})`
    if (!example) {
      problems.push(`${THEMING_DOC}: no tokenValue example to compare with cssVar and lightTheme`)
    } else if (generated !== undefined && example[1] !== generated) {
      problems.push(
        `${THEMING_DOC} shows \`${example[1]}\`; ${THEME_SOURCE} produces \`${generated}\``,
      )
    }
  }

  return problems
}

/**
 * The routes `createServer`'s handler serves, from its `parts` guards. Each guard
 * names the segment literals and the method it refuses, which is the same list the
 * `/openapi.json` document and the guide's table restate.
 */
function registeredRoutes(source) {
  const start = source.indexOf('function handler(')
  if (start === -1) return undefined
  const stop = source.indexOf('sendJson(response, 404', start)
  if (stop === -1) return undefined
  const region = source.slice(start, stop)

  const routes = []
  for (const match of region.matchAll(/if \(parts\.length === (\d+)([^{]*)\{/g)) {
    const count = Number(match[1])
    const segments = new Array(count).fill('*')
    for (const part of match[2].matchAll(/parts\[(\d+)\] === '([^']+)'/g)) {
      segments[Number(part[1])] = part[2]
    }
    const body = region.slice(match.index + match[0].length)
    const method = body.match(/request\.method !== '([A-Z]+)'/)
    if (method) routes.push({ method: method[1], path: `/${segments.join('/')}` })
  }

  if (region.includes('cardsRoutes?.get(normalizeCardsPath(')) {
    routes.push({ method: 'GET', path: '/cards', cards: true })
  }
  return routes
}

/** `POST /events` and `/events` compare equal; a `:param` and a `*` too. */
function routeKey(route) {
  return `${route.method} ${route.path}`
}

/**
 * `docs/guides/self-host-the-server.md`'s route table against the routes the
 * handler registers, and the `later` collection against `COLLECTIONS`.
 */
export function serverRouteProblems(root) {
  const problems = []
  const page = read(root, SERVER_GUIDE)
  const source = read(root, SERVER_SOURCE)

  const routes = registeredRoutes(source)
  if (!routes) {
    return [
      `${SERVER_SOURCE}: cannot read the handler's route guards to compare with ${SERVER_GUIDE}`,
    ]
  }

  const surface = section(page, '## API surface', '`POST /events` accepts')
  if (!surface) {
    problems.push(`${SERVER_GUIDE}: no "## API surface" table to compare with ${SERVER_SOURCE}`)
    return problems
  }

  const documented = []
  for (const cells of rows(surface)) {
    const method = backticked(cells[0] ?? '')[0]
    const path = backticked(cells[1] ?? '')[0]
    if (!method || !path) continue
    const segments = path
      .split('?')[0]
      .replace(/^\/+/, '')
      .split('/')
      .map((segment) => (segment.startsWith(':') ? '*' : segment))
    documented.push({ method, path: `/${segments.join('/')}`, status: cells[2] ?? '' })
  }

  const documentedKeys = new Set(documented.map(routeKey))
  const codedKeys = new Set(routes.map(routeKey))
  for (const route of routes) {
    if (!documentedKeys.has(routeKey(route))) {
      problems.push(`${SERVER_GUIDE}: no row for ${routeKey(route)}, which ${SERVER_SOURCE} serves`)
    }
  }
  for (const route of documented) {
    if (!codedKeys.has(routeKey(route))) {
      problems.push(
        `${SERVER_GUIDE}: lists ${routeKey(route)}, which ${SERVER_SOURCE} does not serve`,
      )
    } else if (!route.status.startsWith('Implemented')) {
      problems.push(
        `${SERVER_GUIDE} lists ${routeKey(route)} as "${route.status}", but ${SERVER_SOURCE} serves it`,
      )
    }
  }

  const cardsRow = documented.find((route) => route.path === '/cards')
  const conditional = source.includes('options.cards === undefined ? undefined : cardsBindings(')
  if (cardsRow) {
    const statesCondition = /when `cards`/.test(cardsRow.status)
    if (conditional && !statesCondition) {
      problems.push(
        `${SERVER_GUIDE} lists \`GET /cards\` as implemented unconditionally, but ${SERVER_SOURCE} mounts it only when \`cards\` is set`,
      )
    } else if (!conditional && statesCondition) {
      problems.push(
        `${SERVER_GUIDE} says \`GET /cards\` needs \`cards\`, but ${SERVER_SOURCE} always mounts it`,
      )
    }
  }

  const collections = source.match(/COLLECTIONS = new Set\(\[([^\]]*)\]\)/)
  const collectionsRow = documented.find((route) => route.path === '/collections/*')
  if (!collections) {
    problems.push(`${SERVER_SOURCE}: no COLLECTIONS set to compare the page against`)
  } else if (collectionsRow) {
    const coded = [...collections[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
    const stated = backticked(collectionsRow.status)
    const missing = coded.filter((name) => !stated.includes(name))
    const extra = stated.filter((name) => !coded.includes(name))
    if (missing.length > 0 || extra.length > 0) {
      problems.push(
        `${SERVER_GUIDE} lists collections ${stated.join(', ') || 'nothing'}; ${SERVER_SOURCE} serves ${coded.join(', ')}`,
      )
    }
  }

  return problems
}

export function referenceProblems(root) {
  return [
    ...configProblems(root),
    ...bindingStatusProblems(root),
    ...eventDocsProblems(root),
    ...cliProblems(root),
    ...themingProblems(root),
    ...serverRouteProblems(root),
  ]
}

function main() {
  const problems = referenceProblems(process.cwd())
  if (problems.length === 0) {
    console.log(
      'Reference docs OK (config, binding status, event schemas, CLI, theming and server routes match the code).',
    )
    return
  }
  for (const problem of problems) console.error(`- ${problem}`)
  process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
