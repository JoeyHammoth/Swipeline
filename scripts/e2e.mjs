/**
 * `pnpm e2e` and `pnpm e2e:docs`: one suite in Chromium, then the same suite in
 * WebKit when its browser is installed.
 *
 * The two engines stay in separate Playwright configs rather than projects of one:
 * Playwright's bundled WebKit needs a newer macOS than some development machines
 * have, and a WebKit project in the default config would fail the ordinary local
 * run there for a reason that has nothing to do with the change being tested. This
 * runs each suite's Chromium config first and then its WebKit one, and when
 * WebKit's browser is missing it says so and stops instead of failing on a browser
 * the machine cannot install.
 *
 * With the reporters each config defines in CI, the two runs write separate JSON
 * reports, so the Chromium one — the report `pnpm audit:docs` compares the audit
 * page with — survives the WebKit run. A reporter passed on the command line
 * applies to both runs, and its one output file is the second run's.
 *
 * `--docs` selects the docs site suite (`playwright.docs.config.ts`, then its WebKit
 * config) instead of the binding conformance one; the flag itself is not passed on
 * to Playwright. Other arguments reach both runs, so `pnpm e2e --grep …` filters
 * each engine. A `--project` name would be config-specific and is not meant to be
 * passed here.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { webkit } from '@playwright/test'

const args = process.argv.slice(2)
const docs = args.includes('--docs')
const passed = args.filter((arg) => arg !== '--docs')
const configs = docs
  ? ['playwright.docs.config.ts', 'playwright.docs.webkit.config.ts']
  : [undefined, 'playwright.webkit.config.ts']
const run = (config) =>
  execFileSync('playwright', ['test', ...(config ? ['--config', config] : []), ...passed], {
    stdio: 'inherit',
  })

run(configs[0])

const executable = webkit.executablePath()
if (existsSync(executable)) {
  run(configs[1])
} else {
  // A missing browser is not a broken change, and neither WebKit config can
  // download one on a machine its build does not support.
  console.log(
    `\nWebKit is not installed (${executable} is missing), so this run covered Chromium only. Install it with \`pnpm exec playwright install webkit\` to run the same suite in Safari's engine.`,
  )
}
