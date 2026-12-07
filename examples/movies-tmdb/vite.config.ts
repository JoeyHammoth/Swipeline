import { createTmdbAdapter } from '@swipeline/adapter-tmdb'
import { MemoryEventStore } from '@swipeline/core'
import { createServer } from '@swipeline/server'
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import { workspaceAliases } from '../vite.shared'

const GENRES: Readonly<Record<number, string>> = {
  18: 'Drama',
  28: 'Action',
  35: 'Comedy',
  878: 'Science Fiction',
}

/**
 * TMDB's key belongs on a server, so the route is `@swipeline/server`'s `cards`
 * option: dev, preview and a deployment run the same handler. Without a key the
 * route says so, rather than passing TMDB's 401 through as an empty deck.
 */
const CARDS_PATH = '/cards'

function cardsRoute(server: ViteDevServer | PreviewServer): void {
  const key = process.env.TMDB_API_KEY
  const api =
    key === undefined
      ? undefined
      : createServer({
          events: new MemoryEventStore(),
          cards: { adapter: createTmdbAdapter({ apiKey: key, genres: GENRES }) },
        })

  server.middlewares.use((request, response, next) => {
    if ((request.url ?? '/').split('?')[0] !== CARDS_PATH) {
      next()
      return
    }
    if (api === undefined) {
      response.statusCode = 501
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ error: 'Set TMDB_API_KEY before starting this example.' }))
      return
    }
    void api.handler(request, response)
  })
}

function tmdbCards(): Plugin {
  return {
    name: 'swipeline-tmdb-cards',
    configureServer: cardsRoute,
    configurePreviewServer: cardsRoute,
  }
}

export default defineConfig({
  plugins: [tmdbCards()],
  resolve: { alias: workspaceAliases },
})
