import { fileURLToPath } from 'node:url'
import { createArxivAdapter } from '@swipeline/adapter-arxiv'
import { MemoryEventStore } from '@swipeline/core'
import { createServer } from '@swipeline/server'
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import { workspaceAliases } from '../vite.shared'

/**
 * arXiv sends no `Access-Control-Allow-Origin`, so the browser cannot read its
 * feed. The route itself is `@swipeline/server`'s `cards` option: it runs the
 * adapter in Node and answers `/cards` with normalized cards, so dev, preview and
 * a deployment serve the same handler rather than three copies of it.
 */
const CARDS_PATH = '/cards'

function cardsRoute(server: ViteDevServer | PreviewServer): void {
  const api = createServer({
    events: new MemoryEventStore(),
    // arXiv is a public feed that changes slowly: half a minute of reuse keeps a
    // reload from spending another call, and the header says so to the browser.
    cards: { adapter: createArxivAdapter({ limit: 30 }), cache: { ttlSeconds: 30 } },
  })

  server.middlewares.use((request, response, next) => {
    const path = (request.url ?? '/').split('?')[0] ?? ''
    // Both the cards route and the ranked deck it feeds are the same handler.
    if (path !== CARDS_PATH && !path.startsWith('/deck/')) {
      next()
      return
    }
    void api.handler(request, response)
  })
}

function arxivCards(): Plugin {
  return {
    name: 'swipeline-arxiv-cards',
    configureServer: cardsRoute,
    configurePreviewServer: cardsRoute,
  }
}

export default defineConfig({
  plugins: [arxivCards()],
  resolve: { alias: workspaceAliases },
  // Three pages: the swipe deck at `/`, a search that pages through `/cards` at
  // `/search.html`, and the same list ranked by `/deck/arxiv/next` at
  // `/ranked.html`. All three are served by the route above.
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        search: fileURLToPath(new URL('./search.html', import.meta.url)),
        ranked: fileURLToPath(new URL('./ranked.html', import.meta.url)),
      },
    },
  },
})
