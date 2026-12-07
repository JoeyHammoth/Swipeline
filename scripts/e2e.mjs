/**
 * `pnpm e2e`: the browser suite in Chromium, then in WebKit when its browser is
 * installed.
 *
 * The two engines stay in separate Playwright configs rather than projects of one:
 * Playwright's bundled WebKit needs a newer macOS than some development machines
 * have, and a WebKit project in the default config would fail the ordinary local
 * run there for a reason that has nothing to do with the change being tested. This
 * runs the default config first and then the WebKit one, and when WebKit's browser
 * is missing it says so and stops instead of failing on a browser the machine
 * cannot install.
 *
 * With the reporters each config defines in CI, the two runs write separate JSON
 * reports, so the Chromium one — the report `pnpm audit:docs` compares the audit
 * page with — survives the WebKit run. A reporter passed on the command line
 * applies to both runs, and its one output file is the second run's.
 *
 * Arguments reach both runs, so `pnpm e2e --grep …` filters each engine. A
 * `--project` name would be config-specific and is not meant to be passed here.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { webkit } from '@playwright/test'

const args = process.argv.slice(2)
const run = (config) =>
  execFileSync('playwright', ['test', ...(config ? ['--config', config] : []), ...args], {
    stdio: 'inherit',
  })

run()

const executable = webkit.executablePath()
if (existsSync(executable)) {
  run('playwright.webkit.config.ts')
} else {
  // A missing browser is not a broken change, and `playwright.webkit.config.ts`
  // cannot download one on a machine its build does not support.
  console.log(
    `\nWebKit is not installed (${executable} is missing), so this run covered Chromium only. Install it with \`pnpm exec playwright install webkit\` to run the same suite in Safari's engine.`,
  )
}
