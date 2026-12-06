import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Playground from './Playground.vue'
import './custom.css'

/**
 * VitePress 1.6's theme markup fails several of the rules the site is held to,
 * and every instance is an attribute or a piece of text rather than a missing
 * feature, so they are corrected here instead of reimplementing the components.
 * `e2e/docs/docs-accessibility.spec.ts` fails if any of them regresses.
 *
 * - A collapsible sidebar group renders `role="button"` on its header and a second
 *   `role="button"` on the caret inside it (`nested-interactive`). The header
 *   already toggles on Enter and Space, so the caret is an indicator: dropping its
 *   role and tabindex leaves one button and keeps the keyboard path.
 * - The local search dialog marks its whole root as `role="button"`, which puts
 *   the input, the buttons and every result inside a button
 *   (`nested-interactive`) and gives that button an accessible name built from
 *   its contents (`label-content-name-mismatch`). The root has no handler of its
 *   own — the backdrop and Escape close the dialog — so it becomes a named modal
 *   dialog instead.
 * - The dialog lists results as `listbox` / `option` wrapped around one link per
 *   option, which is `nested-interactive` again: an `option` may not contain a
 *   focusable element. The results are a list of links a reader tabs through and
 *   opens with Enter, so the listbox roles go and each link names itself from its
 *   own text. The `aria-label` they carried dropped the visible breadcrumb
 *   separators, which axe reports as `label-content-name-mismatch`.
 * - The dialog footer's key glyphs name themselves with `aria-label`, which is
 *   prohibited on a generic element; the name moves into visually hidden text.
 * - The search button shows the shortcut it answers to beside its label, so its
 *   accessible name did not contain its visible text (WCAG 2.5.3). Dropping the
 *   label instead left the button nameless on a phone, where the placeholder is
 *   hidden. The key glyphs are decoration: their text is drawn by `custom.css`
 *   and dropped from the DOM, so the name stays the label a reader sees at any
 *   width.
 *
 * The results are re-rendered on every keystroke and Vue rewrites `aria-selected`
 * whenever the selection moves, so the dialog is patched from a MutationObserver
 * as well as when it mounts.
 */
const SEARCH_DIALOG_NAME = 'Search the docs'
const DIALOG_ROOT_ATTRIBUTES = ['aria-expanded', 'aria-haspopup', 'aria-owns', 'aria-labelledby']
const patchedDialogs = new WeakSet<Element>()

/** Applies the dialog patch; safe to run repeatedly, which the observer relies on. */
function patchSearchDialog(box: Element): void {
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-modal', 'true')
  box.setAttribute('aria-label', SEARCH_DIALOG_NAME)
  for (const name of DIALOG_ROOT_ATTRIBUTES) box.removeAttribute(name)

  const list = box.querySelector('.results')
  list?.removeAttribute('role')
  list?.removeAttribute('aria-labelledby')
  for (const item of box.querySelectorAll('li')) {
    item.removeAttribute('role')
    item.removeAttribute('aria-selected')
  }
  for (const link of box.querySelectorAll('a.result[aria-label]'))
    link.removeAttribute('aria-label')

  for (const key of box.querySelectorAll('.search-keyboard-shortcuts kbd[aria-label]')) {
    const label = key.getAttribute('aria-label') ?? ''
    key.removeAttribute('aria-label')
    if (key.textContent?.trim()) continue
    const text = document.createElement('span')
    text.className = 'swl-visually-hidden'
    text.textContent = label
    key.append(text)
  }
}

function watchSearchDialog(): void {
  const box = document.querySelector('.VPLocalSearchBox')
  if (!box || patchedDialogs.has(box)) return
  patchedDialogs.add(box)
  patchSearchDialog(box)

  const options: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['role', 'aria-selected', 'aria-label'],
  }
  const observer = new MutationObserver(() => {
    if (!box.isConnected) {
      observer.disconnect()
      return
    }
    // The patch writes the very attributes this observer watches, and one
    // callback per write starves the results' own timers. Detach while patching
    // and reattach afterwards.
    observer.disconnect()
    patchSearchDialog(box)
    observer.observe(box, options)
  })
  observer.observe(box, options)
}

function patchSearchButton(): void {
  for (const button of document.querySelectorAll('.DocSearch-Button')) {
    const keys = button.querySelectorAll('.DocSearch-Button-Key')
    // Keep the label VitePress puts on the button and drop only the glyphs'
    // text, which `custom.css` draws instead.
    keys[keys.length - 1]?.replaceChildren()
  }
}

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

  patchSearchButton()
  watchSearchDialog()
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
