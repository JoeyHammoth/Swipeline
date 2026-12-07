import { createArxivAdapter } from '@swipeline/adapter-arxiv'
import type { Card } from '@swipeline/core'
import { defineConfig, type Plugin } from 'vite'
import { workspaceAliases } from '../vite.shared'

/**
 * arXiv sends no `Access-Control-Allow-Origin`, so the browser cannot read its
 * feed. This dev-only route runs the adapter in Node and returns normalized
 * cards. In production the same route is your own server (or `@swipeline/server`),
 * not Vite's dev middleware.
 */
function arxivProxy(): Plugin {
  return {
    name: 'swipeline-arxiv-proxy',
    configureServer(server) {
      server.middlewares.use('/api/arxiv/cards', async (req, res) => {
        res.setHeader('content-type', 'application/json')
        const url = new URL(req.url ?? '/', 'http://localhost')
        const query = url.searchParams.get('query')?.trim()
        const cursor = url.searchParams.get('cursor') ?? undefined
        const adapter = createArxivAdapter({ limit: 30 })

        try {
          const page = await adapter.fetch({
            ...(cursor === undefined ? {} : { cursor }),
            ...(query ? { query } : {}),
          })
          const cards = page.items
            .map((row) => adapter.normalize(row))
            .filter((card): card is Card => card !== null)
          const body =
            page.nextCursor === undefined ? { cards } : { cards, nextCursor: page.nextCursor }
          res.end(JSON.stringify(body))
        } catch (cause) {
          res.statusCode = 502
          const message = cause instanceof Error ? cause.message : 'arXiv request failed'
          res.end(JSON.stringify({ error: message }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [arxivProxy()],
  resolve: { alias: workspaceAliases },
})
