import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

const source = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

// Tests import workspace packages by name. Resolve them to source so a test run
// does not depend on a prior build, and so coverage is measured there.
const workspaceAliases: Record<string, string> = {
  '@swipeline/store-memory/conformance': source('./packages/store-memory/src/conformance.ts'),
  '@swipeline/adapter-testkit': source('./packages/adapter-testkit/src/index.ts'),
  '@swipeline/adapter-http-json': source('./packages/adapter-http-json/src/index.ts'),
  '@swipeline/store-indexeddb': source('./packages/store-indexeddb/src/index.ts'),
  '@swipeline/store-postgres': source('./packages/store-postgres/src/index.ts'),
  '@swipeline/store-remote': source('./packages/store-remote/src/index.ts'),
  '@swipeline/store-sqlite': source('./packages/store-sqlite/src/index.ts'),
  '@swipeline/sinks': source('./packages/sinks/src/index.ts'),
  '@swipeline/store-memory': source('./packages/store-memory/src/index.ts'),
  '@swipeline/gestures': source('./packages/gestures/src/index.ts'),
  '@swipeline/cards': source('./packages/cards/src/index.ts'),
  '@swipeline/theme': source('./packages/theme/src/index.ts'),
  '@swipeline/i18n': source('./packages/i18n/src/index.ts'),
  '@swipeline/vue': source('./packages/vue/src/index.ts'),
  '@swipeline/svelte': source('./packages/svelte/src/index.ts'),
  '@swipeline/core': source('./packages/core/src/index.ts'),
  '@swipeline/server': source('./packages/server/src/index.ts'),
  '@swipeline/cli': source('./packages/cli/src/index.ts'),
  '@swipeline/bench': source('./packages/bench/src/index.ts'),
  '@swipeline/rank': source('./packages/rank/src/index.ts'),
  '@swipeline/react': source('./packages/react/src/index.ts'),
  '@swipeline/react-native': source('./packages/react-native/src/index.tsx'),
  '@swipeline/embed': source('./packages/embed/src/index.ts'),
  '@swipeline/vector': source('./packages/vector/src/index.ts'),
  '@swipeline/adapter-openlibrary': source('./packages/adapter-openlibrary/src/index.ts'),
  '@swipeline/adapter-themealdb': source('./packages/adapter-themealdb/src/index.ts'),
  '@swipeline/adapter-arxiv': source('./packages/adapter-arxiv/src/index.ts'),
  '@swipeline/adapter-tmdb': source('./packages/adapter-tmdb/src/index.ts'),
  '@swipeline/element': source('./packages/element/src/index.ts'),
  '@swipeline/binding-testkit': source('./packages/binding-testkit/src/index.ts'),
}

export default defineConfig({
  // The Svelte binding's test imports a `.svelte` component, so the suite needs
  // the framework compiler. The plugin only transforms `.svelte` files.
  plugins: [svelte()],
  resolve: {
    // Array form because one entry is a regex.
    alias: [
      ...Object.entries(workspaceAliases).map(([find, replacement]) => ({ find, replacement })),
    ],
    // Svelte 5.60 compiles a side-effect-only `import 'svelte/internal/init-operations'`
    // into every component, and that subpath has a `browser` entry (the real DOM
    // operations) and a `default` one (a server no-op). Resolving with node
    // conditions took the no-op while `mount` came from the client entry, so every
    // render threw `invalid_bundler_config` and then `node.remove is not a
    // function`. Resolving the tree with the browser condition keeps both halves
    // on the client build, which is also what a browser test should get.
    conditions: ['browser', 'module', 'import', 'default'],
  },
  test: {
    // The Expo example keeps its scripted-swipe smoke test with the app, because
    // it imports the app's own deck; it runs in Node without React Native.
    include: ['packages/*/test/**/*.test.{ts,tsx}', 'examples/*/test/**/*.test.{ts,tsx}'],
    environment: 'node',
    // One file per worker puts 30+ processes on a two-core runner, and the
    // Postgres conformance suite runs a WASM Postgres inside one of them. The
    // default 5s is a CPU-contention limit rather than a real hang, so it is
    // raised instead of splitting the suite into a second job.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/index.ts'],
    },
  },
})
