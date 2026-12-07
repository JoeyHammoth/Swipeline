import { createArxivAdapter } from '@swipeline/adapter-arxiv'
import type { Card } from '@swipeline/core'
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import { workspaceAliases } from '../vite.shared'

/**
 * arXiv sends no `Access-Control-Allow-Origin`, so the browser cannot read its
 * feed. This route runs the adapter in Node and returns normalized cards. Dev and
 * preview register the same handler, so `pnpm build && pnpm preview` works too; a
 * deployment runs it in your own server (or `@swipeline/server`), not in Vite.
 */
function arxivCards(server: ViteDevServer | PreviewServer): void {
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
}

function arxivProxy(): Plugin {
  return {
    name: 'swipeline-arxiv-proxy',
    configureServer: arxivCards,
    configurePreviewServer: arxivCards,
  }
}

export default defineConfig({
  plugins: [arxivProxy()],
  resolve: { alias: workspaceAliases },
})
