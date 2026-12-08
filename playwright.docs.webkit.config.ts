import { defineConfig, devices } from '@playwright/test'
import base from './playwright.docs.config'

/**
 * The docs site in WebKit — Safari's engine.
 *
 * Its own config for the same reason `playwright.webkit.config.ts` is: Playwright's
 * bundled WebKit needs a newer macOS than some development machines have, so a
 * WebKit project in `playwright.docs.config.ts` would fail the ordinary
 * `pnpm e2e:docs` run there for a reason that has nothing to do with the site.
 * `scripts/e2e.mjs` runs this file after the Chromium run when WebKit's browser is
 * installed, and on CI it always is.
 *
 * The test directory, the server and its build chain come from the Chromium config,
 * so this runs the same specs against the same site, including the archive it
 * builds and checks before serving. The report goes to its own file and its own
 * output directory: `pnpm audit:docs --docs` reads the Chromium run's report, and a
 * WebKit run must not empty the directory it lives in.
 */
export default defineConfig({
  ...base,
  outputDir: 'test-results/docs-webkit',
  projects: [
    {
      // Safari's desktop surface. Forced colours, reduced motion and the phone
      // viewport are set per test, so the rest runs with a desktop's input.
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  reporter: process.env.CI
    ? [
        ['github'],
        ['html', { open: 'never', outputFolder: 'playwright-report/docs-webkit' }],
        // Beside the Chromium report rather than over it: nothing reads this one,
        // and `pnpm audit:docs --docs` keeps comparing the run the page records.
        ['json', { outputFile: 'test-results/audit-docs-site-webkit.json' }],
      ]
    : 'list',
})
