/**
 * Starts the built CLI and checks what an operator actually sees and gets.
 *
 * The unit tests import source, so they cannot catch a build that emits an
 * unresolvable specifier (tsup once rewrote `node:sqlite` to bare `sqlite`), and
 * they cannot show that the request budget answers 429 in a real process. This
 * boots `swipeline serve` twice and asserts:
 *
 *   1. the listening line, with a real port;
 *   2. the request-budget line on stdout;
 *   3. the unauthenticated-bind warning on stderr, not stdout;
 *   4. a live 429 with a positive `Retry-After` once the budget is spent;
 *   5. `GET /health` still answering 200 after that;
 *   6. SIGTERM stopping the process cleanly;
 *   7. `--cards <module>` loading a source file and answering `GET /cards`, with
 *      the startup line naming it and no bind warning on loopback;
 *   8. a repeated `--cards` mounting both sources at `/cards/<adapter id>`.
 *
 * It needs `pnpm build` first, because that is the artifact being tested, and
 * the cards sources are fixtures with no network, so CI never reaches arXiv.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../packages/cli/dist/cli.js', import.meta.url))
const CARDS_SOURCE = fileURLToPath(new URL('./fixtures/cards-source.mjs', import.meta.url))
const MEALS_SOURCE = fileURLToPath(new URL('./fixtures/meals-source.mjs', import.meta.url))
const TIMEOUT_MS = 20_000
const LISTENING = /swipeline server listening on http:\/\/[^:]+:(\d+)/
const BUDGET_LINE =
  /Request budget: 120 requests at once, then 2\/s per client address; \/health is exempt\./
const BIND_WARNING =
  /warning: serving without an authenticate hook on 0\.0\.0\.0; anyone who can reach this port can read and erase any actor/

let running

function boot(args) {
  const child = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  const output = { stdout: '', stderr: '' }
  child.stdout.on('data', (chunk) => {
    output.stdout += chunk
  })
  child.stderr.on('data', (chunk) => {
    output.stderr += chunk
  })
  // `close`, not `exit`: it waits for stdout and stderr to flush, so a line the
  // process wrote just before stopping is in the buffer when the check reads it.
  const exited = new Promise((resolve) =>
    child.once('close', (code, signal) => resolve({ code, signal })),
  )
  running = { child, output, exited }
  return running
}

function fail(message) {
  console.error(`cli-smoke: ${message}`)
  console.error(`--- stdout ---\n${running?.output.stdout || '(empty)'}`)
  console.error(`--- stderr ---\n${running?.output.stderr || '(empty)'}`)
  if (running && running.child.exitCode === null) running.child.kill('SIGTERM')
  process.exit(1)
}

function expect(condition, message) {
  if (!condition) fail(message)
}

async function waitForListening(server) {
  const started = Date.now()
  while (!LISTENING.test(server.output.stdout)) {
    if (server.child.exitCode !== null) {
      fail(`the CLI exited with ${server.child.exitCode} before listening`)
    }
    if (Date.now() - started > TIMEOUT_MS) fail('timed out waiting for the listening line')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return Number(LISTENING.exec(server.output.stdout)[1])
}

/**
 * The startup lines are written after the listening line, so a chunk can still
 * be in flight when the first one is seen; asserting at once is a race CI lost.
 */
async function waitFor(server, pattern, message, stream = 'stdout') {
  const started = Date.now()
  while (!pattern.test(server.output[stream])) {
    if (server.child.exitCode !== null) fail(message)
    if (Date.now() - started > TIMEOUT_MS) fail(message)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

// Phase 1: a server on a public interface, whose budget and warning are visible.
const first = boot(['serve', '--host', '0.0.0.0', '--port', '0'])
const firstPort = await waitForListening(first)
const base = `http://127.0.0.1:${firstPort}`

await waitFor(first, BUDGET_LINE, 'stdout is missing the request-budget line')
await waitFor(first, BIND_WARNING, 'stderr is missing the unauthenticated-bind warning', 'stderr')

// The default budget is 120 at once with a slow refill, so this lands on 429
// well inside the loop even if a token or two is restored while it runs.
let refused
for (let attempt = 0; attempt < 200 && refused === undefined; attempt += 1) {
  const response = await fetch(`${base}/export/reader`)
  const body = await response.text()
  if (response.status === 429) refused = { response, body }
}
expect(refused !== undefined, 'the request budget never answered 429')

const retryAfter = Number(refused.response.headers.get('retry-after'))
expect(
  Number.isInteger(retryAfter) && retryAfter >= 1,
  `Retry-After was ${JSON.stringify(refused.response.headers.get('retry-after'))}`,
)
expect(
  JSON.parse(refused.body).error === 'too many requests',
  'the 429 body did not say "too many requests"',
)

const health = await fetch(`${base}/health`)
expect(health.status === 200, `GET /health answered ${health.status} after the budget was spent`)

first.child.kill('SIGTERM')
const firstResult = await first.exited
expect(firstResult.code === 0, `the CLI exited with code ${firstResult.code} after SIGTERM`)
expect(/Server stopped\./.test(first.output.stdout), 'stdout is missing the stop line')

// Phase 2: the cards route, loaded from a module in a real process.
const second = boot(['serve', '--port', '0', '--cards', CARDS_SOURCE])
const secondPort = await waitForListening(second)

await waitFor(
  second,
  /Serving cards from .+cards-source\.mjs at \/cards\./,
  'stdout is missing the cards line',
)
expect(
  !/warning: serving without/.test(second.output.stderr),
  'a loopback bind warned about serving without an authenticate hook',
)

const cardsResponse = await fetch(`http://127.0.0.1:${secondPort}/cards`)
expect(cardsResponse.status === 200, `GET /cards answered ${cardsResponse.status}`)
const page = await cardsResponse.json()
expect(
  JSON.stringify(page.cards?.map((card) => card.id)) === '["fixture:one","fixture:two"]',
  `GET /cards returned ${JSON.stringify(page.cards?.map((card) => card.id))}`,
)

const document = await (await fetch(`http://127.0.0.1:${secondPort}/openapi.json`)).json()
expect(
  Object.hasOwn(document.paths, '/cards'),
  '/openapi.json does not list the cards path it serves',
)

second.child.kill('SIGTERM')
const secondResult = await second.exited
expect(secondResult.code === 0, `the cards process exited with code ${secondResult.code}`)

// Phase 3: two sources in one process, each on its own path, with a cache window
// for only one of them.
const third = boot([
  'serve',
  '--port',
  '0',
  '--cards',
  CARDS_SOURCE,
  '--cards',
  MEALS_SOURCE,
  '--cards-cache',
  'fixture=7',
])
const thirdPort = await waitForListening(third)
const thirdBase = `http://127.0.0.1:${thirdPort}`

await waitFor(
  third,
  /Serving cards at \/cards\/fixture from .+cards-source\.mjs, \/cards\/meals from .+meals-source\.mjs\./,
  'stdout is missing the line naming both cards paths',
)

await waitFor(
  third,
  /Cards cache: fixture 7s per page\./,
  'stdout is missing the per-adapter cache line',
)

const fixtureResponse = await fetch(`${thirdBase}/cards/fixture`)
const fixturePage = await fixtureResponse.json()
expect(
  JSON.stringify(fixturePage.cards?.map((card) => card.id)) === '["fixture:one","fixture:two"]',
  `GET /cards/fixture returned ${JSON.stringify(fixturePage.cards?.map((card) => card.id))}`,
)
expect(
  fixtureResponse.headers.get('cache-control') === 'public, max-age=7',
  `GET /cards/fixture answered Cache-Control ${JSON.stringify(fixtureResponse.headers.get('cache-control'))}`,
)
const mealsResponse = await fetch(`${thirdBase}/cards/meals`)
const mealsPage = await mealsResponse.json()
expect(
  JSON.stringify(mealsPage.cards?.map((card) => card.id)) === '["meals:one"]',
  `GET /cards/meals returned ${JSON.stringify(mealsPage.cards?.map((card) => card.id))}`,
)
expect(
  mealsResponse.headers.get('cache-control') === null,
  `GET /cards/meals answered Cache-Control ${JSON.stringify(mealsResponse.headers.get('cache-control'))} without a window`,
)

third.child.kill('SIGTERM')
const thirdResult = await third.exited
expect(thirdResult.code === 0, `the two-source process exited with code ${thirdResult.code}`)

console.log(
  `cli-smoke: listening on ${firstPort}, budget line present, bind warning on stderr, 429 with Retry-After ${retryAfter}s, /health exempt, clean stop; --cards served 2 cards at /cards; two --cards flags served /cards/fixture and /cards/meals, with a 7s cache only on /cards/fixture.`,
)
