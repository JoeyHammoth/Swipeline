/**
 * Starts the built CLI and checks what an operator actually sees and gets.
 *
 * The unit tests import source, so they cannot catch a build that emits an
 * unresolvable specifier (tsup once rewrote `node:sqlite` to bare `sqlite`), and
 * they cannot show that the request budget answers 429 in a real process. This
 * boots `swipeline serve` on a non-loopback host and asserts:
 *
 *   1. the listening line, with a real port;
 *   2. the request-budget line on stdout;
 *   3. the unauthenticated-bind warning on stderr, not stdout;
 *   4. a live 429 with a positive `Retry-After` once the budget is spent;
 *   5. `GET /health` still answering 200 after that;
 *   6. SIGTERM stopping the process cleanly.
 *
 * It needs `pnpm build` first, because that is the artifact being tested.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../packages/cli/dist/cli.js', import.meta.url))
const TIMEOUT_MS = 20_000
const LISTENING = /swipeline server listening on http:\/\/0\.0\.0\.0:(\d+)/
const BUDGET_LINE =
  /Request budget: 120 requests at once, then 2\/s per client address; \/health is exempt\./
const BIND_WARNING =
  /warning: serving without an authenticate hook on 0\.0\.0\.0; anyone who can reach this port can read and erase any actor/

const child = spawn(process.execPath, [CLI, 'serve', '--host', '0.0.0.0', '--port', '0'], {
  stdio: ['ignore', 'pipe', 'pipe'],
})
let stdout = ''
let stderr = ''
child.stdout.on('data', (chunk) => {
  stdout += chunk
})
child.stderr.on('data', (chunk) => {
  stderr += chunk
})
const exited = new Promise((resolve) =>
  child.once('exit', (code, signal) => resolve({ code, signal })),
)

function fail(message) {
  console.error(`cli-smoke: ${message}`)
  console.error(`--- stdout ---\n${stdout || '(empty)'}`)
  console.error(`--- stderr ---\n${stderr || '(empty)'}`)
  if (child.exitCode === null) child.kill('SIGTERM')
  process.exit(1)
}

function expect(condition, message) {
  if (!condition) fail(message)
}

async function waitForListening() {
  const started = Date.now()
  while (!LISTENING.test(stdout)) {
    if (child.exitCode !== null) fail(`the CLI exited with ${child.exitCode} before listening`)
    if (Date.now() - started > TIMEOUT_MS) fail('timed out waiting for the listening line')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return Number(LISTENING.exec(stdout)[1])
}

const port = await waitForListening()
const base = `http://127.0.0.1:${port}`

expect(BUDGET_LINE.test(stdout), 'stdout is missing the request-budget line')
expect(BIND_WARNING.test(stderr), 'stderr is missing the unauthenticated-bind warning')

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

child.kill('SIGTERM')
const result = await exited
expect(result.code === 0, `the CLI exited with code ${result.code} after SIGTERM`)
expect(/Server stopped\./.test(stdout), 'stdout is missing the stop line')

console.log(
  `cli-smoke: listening on ${port}, budget line present, bind warning on stderr, 429 with Retry-After ${retryAfter}s, /health exempt, clean stop.`,
)
