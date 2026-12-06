import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Playground from './Playground.vue'
import './custom.css'

/**
 * Two pieces of VitePress 1.6 markup fail the axe rules the site is held to, and
 * both are attributes rather than structure, so they are corrected here instead of
 * reimplementing the components:
 *
 * - A collapsible sidebar group renders `role="button"` on its header and a second
 *   `role="button"` on the caret inside it (`nested-interactive`). The header
 *   already toggles on Enter and Space, so the caret is an indicator: dropping its
 *   role and tabindex leaves one button and keeps the keyboard path.
 * - The search button labels itself "Search" while it also shows the shortcut it
 *   answers to, so its accessible name does not contain its visible label (WCAG
 *   2.5.3, `label-content-name-mismatch`). Removing the override lets the name come
 *   from the button's own text, which is the same label a reader sees.
 *
 * `e2e/docs/docs-accessibility.spec.ts` fails if either regresses.
 */
function markVendorMarkup(): void {
  // The route hook also runs during the server-side render, which has no DOM.
  if (typeof document === 'undefined') return

  for (const caret of document.querySelectorAll(
    '.VPSidebarItem.collapsible > .item > .caret[role="button"]',
  )) {
    caret.removeAttribute('role')
    caret.removeAttribute('tabindex')
    caret.setAttribute('aria-hidden', 'true')
  }

  const search = document.querySelector('.DocSearch-Button[aria-label]')
  search?.removeAttribute('aria-label')
}

export default {
  extends: DefaultTheme,
  enhanceApp({ app, router }) {
    app.component('Playground', Playground)
    // The sidebar is rendered per page, so the patch runs again after every route
    // and once when each component (including the layout) mounts.
    router.onAfterRouteChanged = markVendorMarkup
    app.mixin({ mounted: markVendorMarkup })
  },
} satisfies Theme
