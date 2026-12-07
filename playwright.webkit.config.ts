import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/**
 * Safari's input pipeline, in its own config rather than a project of the default
 * one. Playwright's bundled WebKit requires a newer macOS than some development
 * machines have, and a project here would then fail the ordinary `pnpm e2e` run
 * on those machines for a reason that has nothing to do with the change being
 * tested. CI installs WebKit and runs this file as its own step.
 *
 * The spec is the one claim only WebKit can make: a real finger tap arrives as
 * `pointerType: 'touch'`, the card's `touch-action` resolves to `pan-y` instead of
 * `auto`, and a tap is not a commit. A committed swipe needs a multi-move touch
 * sequence, which Playwright cannot inject into WebKit, so that stays in
 * `e2e/touch-gestures.spec.ts` against Chromium.
 */
export default defineConfig({
  ...base,
  // The default config ignores this spec; here it is the whole suite. Only the
  // spec that needs WebKit's input runs — the rest are Chromium's, whatever
  // engine they happen to start on.
  testMatch: ['**/safari-touch.spec.ts'],
  testIgnore: ['examples/**', 'docs/**'],
  // Playwright empties its output directory before a run, and the fixture suite's
  // JSON report for `pnpm audit:docs` lives in the default one. This run writes
  // to its own directory so it cannot delete the report another step reads.
  outputDir: 'test-results/webkit',
  projects: [
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], hasTouch: true },
    },
  ],
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report/webkit' }]]
    : 'list',
})
