import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import LiveDeck from './LiveDeck.vue'
import Playground from './Playground.vue'
import './tokens.css'
import './custom.css'

/**
 * VitePress 1.6's theme markup fails five of the rules the site is held to, and
 * every instance is an attribute rather than a missing feature, so
 * `patches/vitepress@1.6.4.patch` corrects the components themselves:
 *
 * - the collapsible sidebar's caret is an indicator, not a second button
 *   (`nested-interactive`), so it loses `role="button"`, `tabindex` and its
 *   label, and the header keeps the keyboard path it already had;
 * - the search dialog root is a named modal dialog instead of a `role="button"`
 *   wrapping the input and every result (`nested-interactive`,
 *   `label-content-name-mismatch`);
 * - the results are a list of links rather than `listbox` / `option` wrapped
 *   around one link per option (`nested-interactive`), and each link names
 *   itself from its own text;
 * - the footer glyphs carry hidden text instead of `aria-label`, which is
 *   prohibited on a generic element;
 * - the shortcut keycaps are decoration drawn by CSS, so the search button's
 *   accessible name contains the label a reader sees (WCAG 2.5.3) at every
 *   width.
 *
 * `e2e/docs/docs-accessibility.spec.ts` fails if any of them regresses, and the
 * patch is installed with the package, so a release that stops matching it
 * fails `pnpm install` rather than passing quietly.
 */
export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('LiveDeck', LiveDeck)
    app.component('Playground', Playground)
  },
} satisfies Theme
