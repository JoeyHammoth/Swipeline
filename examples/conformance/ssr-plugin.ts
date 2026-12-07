import { createEngine } from '@swipeline/core'
import { SwipeDeck } from '@swipeline/react'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import type { Plugin } from 'vite'
import { createFixtureSource } from './src/fixture-source'

/**
 * Renders the React deck in Node and injects the markup into `ssr.html`.
 *
 * The package suite proves `renderToString` works under Node and that a jsdom
 * hydration matches. Neither runs in a browser, so neither would catch a
 * mismatch caused by the bundler, a stylesheet import or the real
 * `hydrateRoot`. This hook is what makes `/ssr.html` server-rendered markup on
 * the wire, which `e2e/ssr-smoke.spec.ts` then hydrates in Chromium.
 *
 * The packages are imported by name rather than through `workspaceAliases`:
 * this hook runs in the Vite config's Node process, where the built `dist` is
 * what resolves, and the browser page below is the part Vite compiles.
 */
export function ssrFixture(): Plugin {
  return {
    name: 'swipeline-ssr-fixture',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        if (!context.filename.endsWith('ssr.html')) return html
        if (!html.includes('<!--ssr-root-->')) return html

        const store = createEngine({
          deckId: 'ssr',
          actor: 'reader',
          source: createFixtureSource(),
        })
        const markup = renderToString(
          createElement(SwipeDeck, { store, label: 'Server-rendered deck' }),
        )
        return html.replace('<!--ssr-root-->', markup)
      },
    },
  }
}
