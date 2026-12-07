import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/**
 * The browser suite in WebKit — Safari's engine.
 *
 * This is its own config rather than a project of the default one: Playwright's
 * bundled WebKit requires a newer macOS than some development machines have, and a
 * project there would fail the ordinary `pnpm e2e` run on those machines for a
 * reason that has nothing to do with the change being tested. `scripts/e2e.mjs`
 * runs this file after the Chromium run when WebKit's browser is installed, and on
 * CI it always is.
 *
 * Everything the Chromium run covers runs here, except the one spec that drives
 * Chromium's DevTools protocol: `e2e/touch-gestures.spec.ts` injects a multi-move
 * finger sequence, and Playwright exposes no such input for WebKit. What is left is
 * the conformance suite, axe and the WCAG checks, the server-rendered page, and
 * Safari's own tap input in `e2e/safari-touch.spec.ts`.
 */
export default defineConfig({
  ...base,
  // The default config ignores the Safari spec; here it runs with the rest. Only
  // the CDP spec is out, because only Chromium can be handed those events.
  testIgnore: ['examples/**', 'docs/**', '**/touch-gestures.spec.ts'],
  // Playwright empties its output directory before a run, and the fixture suite's
  // JSON report for `pnpm audit:docs` lives in the default one. This run writes
  // to its own directory so it cannot delete the report another step reads.
  outputDir: 'test-results/webkit',
  projects: [
    {
      // Safari's desktop surface. The touch spec turns `hasTouch` on itself, so the
      // keyboard, reflow and axe checks run with the input a desktop has.
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  reporter: process.env.CI
    ? [
        ['github'],
        ['html', { open: 'never', outputFolder: 'playwright-report/webkit' }],
        // `pnpm audit:docs --webkit` compares the audit page with this summary.
        ['json', { outputFile: 'test-results/audit-webkit.json' }],
      ]
    : 'list',
})
