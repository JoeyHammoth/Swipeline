import { defineConfig, devices } from '@playwright/test'

const PORT = 4174
const HOST = '127.0.0.1'
/**
 * VitePress is served at its deploy base, so every `page.goto` here is relative
 * to a URL that already ends in `/Swipeline/`.
 */
const BASE = '/Swipeline/'

/**
 * The docs site needs its own config rather than a folder inside `./e2e`: the
 * conformance config starts the example app on 4173, and `pnpm audit:docs`
 * compares the fixture run's test count with the numbers on the audit page, so a
 * docs spec living there would change what that page has to claim.
 */
export default defineConfig({
  testDir: './e2e/docs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [
        ['github'],
        ['html', { open: 'never', outputFolder: 'playwright-report/docs' }],
        // `pnpm audit:docs --docs` compares the audit page with this summary.
        ['json', { outputFile: 'test-results/audit-docs-site.json' }],
      ]
    : 'list',
  use: {
    baseURL: `http://${HOST}:${PORT}${BASE}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // Same escape hatch as the conformance config: a machine whose OS the
      // bundled Chromium no longer supports runs its installed Chrome instead.
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
      },
    },
  ],
  webServer: {
    // Build then serve, so the suite always tests what `docs:build` produces
    // rather than a stale `dist` left in the working tree. `docs:archive` copies
    // a `/v0/` build beside it: the newest `v0.*` tag, or the last commit while
    // there is no tag, which is what lets `docs-archive.spec.ts` check the
    // archived pages on every run instead of skipping until a release.
    //
    // The static archive check runs in this chain rather than in the tests or in
    // CI alone: it reads the copy the build just made, so a local run covers it
    // too, and a broken archive stops the server instead of being served.
    command: `pnpm docs:build && pnpm docs:archive --fallback-head && pnpm docs:archive:check && pnpm docs:preview --host ${HOST} --port ${PORT}`,
    // A deploy sets this when a tag exists, and the fallback archive means `/v0/`
    // exists on every run here, so the current site advertises it on every run too
    // rather than the nav link being tested only after a release.
    env: { DOCS_ARCHIVE_LINK: 'v0' },
    url: `http://${HOST}:${PORT}${BASE}`,
    reuseExistingServer: !process.env.CI,
    // Enough for the site build plus the worktree install and build behind it.
    timeout: 480_000,
  },
})
