import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Playground from './Playground.vue'
import './custom.css'

/**
 * VitePress 1.6's theme markup fails several of the rules the site is held to,
 * and every instance is an attribute or a piece of text rather than a missing
 * feature, so they are corrected rather than reimplemented.
 *
 * The search corrections live in `patches/vitepress@1.6.4.patch`, applied at
 * install time, because they are properties of the components' own markup:
 *
 * - The local search dialog marked its whole root as `role="button"`, which put
 *   the input, the buttons and every result inside a button
 *   (`nested-interactive`) and gave that button an accessible name built from
 *   its contents (`label-content-name-mismatch`). The root has no handler of its
 *   own — the backdrop and Escape close the dialog — so it becomes a named modal
 *   dialog.
 * - The dialog listed results as `listbox` / `option` wrapped around one link
 *   per option, which is `nested-interactive` again: an `option` may not contain
 *   a focusable element. The results are a list of links a reader tabs through
 *   and opens with Enter, so the listbox roles go and each link names itself
 *   from its own text. The `aria-label` they carried dropped the visible
 *   breadcrumb separators, which axe reports as
 *   `label-content-name-mismatch`.
 * - The dialog footer's key glyphs named themselves with `aria-label`, which is
 *   prohibited on a generic element; the name moves into VitePress's own
 *   `.visually-hidden` utility.
 * - The search button showed the shortcut it answers to beside its label, so its
 *   accessible name did not contain its visible text (WCAG 2.5.3). Dropping the
 *   label instead left the button nameless on a phone, where the placeholder is
 *   hidden. The key glyphs are decoration: their text is drawn by the patch's
 *   CSS and dropped from the DOM, so the name stays the label a reader sees at
 *   any width.
 *
 * One correction is still applied here, because it depends on the rendered
 * sidebar rather than on the component's markup alone:
 *
 * - A collapsible sidebar group renders `role="button"` on its header and a
 *   second `role="button"` on the caret inside it (`nested-interactive`). The
 *   header already toggles on Enter and Space, so the caret is an indicator:
 *   dropping its role and tabindex leaves one button and keeps the keyboard
 *   path.
 *
 * `e2e/docs/docs-accessibility.spec.ts` fails if any of them regresses.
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
