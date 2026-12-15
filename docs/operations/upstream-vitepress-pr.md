# Upstream: the search markup patch

The docs site is held to WCAG A/AA, and five of the rules fail on VitePress 1.6's
own theme markup. This site corrects them in `patches/vitepress@1.6.4.patch`, which
is a patch of the *published* files; the same edits belong in the theme's sources.
This page is the pull request that carries them, ready to open against
[`vuejs/vitepress`](https://github.com/vuejs/vitepress).

**Status:** drafted, not opened. This repository's token can push here and open
issues here, but it is refused on `vuejs/vitepress` (`createIssue` returns
`Resource not accessible by personal access token`; retried 2026-12-15 with the
same answer); the report lives in
[issue #98](https://github.com/JoeyHammoth/Swipeline/issues/98) until someone with
access publishes it.

## Related upstream reports

- [#3517](https://github.com/vuejs/vitepress/issues/3517) — open, "accessibility:
  interactive controls should not be nested". Its thread carries axe measurements
  of the sidebar group header and proposes the same caret correction this patch
  applies (`aria-hidden`, no focusable caret); it does not cover the local search
  dialog.
- [#2232](https://github.com/vuejs/vitepress/issues/2232) — closed, "Local search:
  review html markup, should be semantic". It asked for this markup to be
  semantic; the dialog this patch corrects still fails the same rules.

## Title

```
fix(theme): make the local search dialog and button accessible
```

## Body

```markdown
The local search markup fails four axe rules under the WCAG A/AA tags:

- The dialog root is `role="button"` with `aria-owns`, `aria-expanded`,
  `aria-haspopup` and `aria-labelledby`. The form, the input and every result are
  therefore inside a button, and the button's accessible name is built from its
  contents (`nested-interactive`, `label-content-name-mismatch`). The root has no
  handler of its own — the backdrop and Escape close the dialog — so it is a
  dialog, not a button.
- Results are `listbox` / `option`, and each option wraps a link that is
  focusable: an option may not contain one (`nested-interactive`). Readers tab to
  the links and open them with Enter, so the listbox roles add nothing.
- Each result link carries `aria-label="A > B > C"`, which replaces its visible
  breadcrumb text and drops the separators (`label-content-name-mismatch`).
- The footer's `<kbd>` glyphs are named with `aria-label`, which is prohibited on
  a generic element.
- The nav search button shows `Search K` while its accessible name is `Search`;
  the shortcut hint is decoration, so it can be drawn with `::after` instead of
  written in the DOM, which keeps the name matching the visible label (WCAG 2.5.3)
  and keeps a name on narrow screens, where the placeholder is hidden.

Escape, Enter, the arrow keys, the mouse hover and the click handlers are
unchanged; only roles, names and one decorative character move.

Verified with axe (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) on the
dialog in light, dark and forced colours, and with the keyboard path: arrow keys
move the selection, Enter opens the selected page.
```

## The change

`src/client/theme-default/components/VPLocalSearchBox.vue` — the root:

```vue
<!-- before -->
<div
  ref="el"
  role="button"
  :aria-owns="results?.length ? 'localsearch-list' : undefined"
  aria-expanded="true"
  aria-haspopup="listbox"
  aria-labelledby="localsearch-label"
  class="VPLocalSearchBox"
>

<!-- after -->
<div
  ref="el"
  role="dialog"
  aria-modal="true"
  :aria-label="buttonText"
  class="VPLocalSearchBox"
>
```

The results list and each result:

```vue
<!-- before -->
<ul ref="resultsEl" :id="…" :role="results?.length ? 'listbox' : undefined"
    :aria-labelledby="results?.length ? 'localsearch-label' : undefined" class="results">
  <li v-for="(p, index) in results" :id="…"
      :aria-selected="selectedIndex === index ? 'true' : 'false'" role="option">
    <a :href="p.id" :aria-label="[...p.titles, p.title].join(' > ')">…</a>

<!-- after -->
<ul ref="resultsEl" :id="…" class="results">
  <li v-for="(p, index) in results" :id="…">
    <a :href="p.id">…</a>
```

The footer glyphs, four of them, carry their names as text instead:

```vue
<!-- before -->
<kbd :aria-label="translate('modal.footer.navigateUpKeyAriaLabel')">
  <span class="vpi-arrow-up navigate-icon" />
</kbd>

<!-- after -->
<kbd>
  <span class="visually-hidden">up arrow</span>
  <span class="vpi-arrow-up navigate-icon" />
</kbd>
```

`.visually-hidden` already exists in `styles/utils.css`, so no stylesheet changes.
The other three read `down arrow`, `enter` and `esc`; the strings are the values the
existing `modal.footer.*KeyAriaLabel` translations already hold, so the labels stay
translatable through `translate()`.

`src/client/theme-default/components/VPNavBarSearchButton.vue` — the keycap:

```vue
<!-- before -->
<kbd class="DocSearch-Button-Key">K</kbd>

<!-- after -->
<kbd class="DocSearch-Button-Key" />
```

```css
/* the first key already draws its label this way */
.DocSearch-Button .DocSearch-Button-Key:last-child::after {
  content: 'K';
  font-size: 12px;
}
```

`src/client/theme-default/components/VPSidebarItem.vue` — the caret, which renders
`role="button"` and `tabindex="0"` inside the group's own button:

```vue
<!-- before -->
<div class="caret" role="button" aria-label="toggle section"
     @click="onCaretClick" @keydown.enter="onCaretClick" tabindex="0">

<!-- after -->
<div class="caret" aria-hidden="true" @click="onCaretClick">
```

The group header already toggles on Enter and Space, so the caret only needs to
stay clickable.

## When it lands

`patches/vitepress@1.6.4.patch` goes away, `docs/.vitepress/theme/index.ts` was
already reduced to the default theme, and `pnpm patch:check` — which asserts the
corrections are in the installed components — passes without a patch.

The weekly `VitePress upstream` workflow builds the latest release into a
throwaway site and scans the dialog, the button and a sidebar group with the same
axe rule set this site uses. A release with no violations there means the patch
can go: the run files one issue in this repository and fails, so this page is not
the only thing that remembers. A manual run of that workflow takes a `version`
input and probes that release instead of the latest, which is how a candidate can be
checked before the schedule reaches it.

The same run counts how many stable releases have shipped since the pin and says so
once there are three, because a patched copy of three components is only as good as
the version it was rebased on: at that distance the next bump rebases it by
accident, in a change that was not about accessibility.
