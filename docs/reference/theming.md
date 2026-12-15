# Theming

Bindings share one token vocabulary. Override the tokens on the deck element or
on `:root`; React and the Web Component consume the same names.

## The theme package

```ts
import { darkTheme, lightTheme, mergeTheme, themeCss } from '@swipeline/theme'

const style = document.createElement('style')
style.textContent = themeCss() // light, dark via media query, data-theme overrides
document.head.append(style)

const brand = mergeTheme(lightTheme, { 'color-accent': '#db2777' })
```

- `TOKEN_NAMES`, `lightTheme`, `darkTheme` — one vocabulary, two palettes.
- `mergeTheme(base, overrides)` — validated overrides. An unknown token name or a
  value that could close the declaration (`;`, `{`, `}`, `<`) throws instead of
  rendering something wrong, because a theme can come from stored user settings.
- `themeCss()` — the full stylesheet; explicit `data-theme` blocks come last, so
  they beat the media query in both directions.
- `tokenValue(name, theme)` — `var(--swl-color-bg, #ffffff)`, which is how the
  element still renders with no stylesheet loaded.

The package is inert: importing it touches no DOM and no globals.

## Tokens

| Token | Purpose | Light | Dark |
|---|---|---|---|
| `--swl-color-bg` | Card surface | `#ffffff` | `#141625` |
| `--swl-color-fg` | Primary text | `#111827` | `#f8fafc` |
| `--swl-color-muted` | Secondary text | `#4b5563` | `#cbd5e1` |
| `--swl-color-border` | Card and control borders | `#8a8f9b` | `#64748b` |
| `--swl-color-accent` | Focus and the primary action | `#1e40af` | `#60a5fa` |
| `--swl-radius-card` | Card corners | `16px` | `16px` |
| `--swl-radius-control` | Buttons and pills | `999px` | `999px` |
| `--swl-stack-offset` | How far each card behind the current one drops | `10px` | `10px` |
| `--swl-stack-scale` | How much narrower each card behind is | `0.04` | `0.04` |
| `--swl-space-1` | Tightest spacing | `4px` | `4px` |
| `--swl-space-2` | Tag padding | `8px` | `8px` |
| `--swl-space-3` | Control padding | `12px` | `12px` |
| `--swl-space-4` | Card padding | `16px` | `16px` |
| `--swl-space-5` | Section gap | `24px` | `24px` |
| `--swl-space-6` | Page sections | `32px` | `32px` |
| `--swl-motion-fast` | Press and hover | `120ms` | `120ms` |
| `--swl-motion-slow` | Card exit | `220ms` | `220ms` |

There is no separate dark palette: `prefers-color-scheme: dark` applies the dark
column, and `data-theme="light"` or `data-theme="dark"` on an ancestor forces one.

## Stacked cards

The deck draws the cards behind the current one with two tokens. Each layer also
carries its own `--swl-depth` (`0` for the current card, `1` for the one behind
it) and the stage carries `--swl-behind`, so a stylesheet can go past the tokens:

```css
/* A deeper stack that fans out instead of shrinking. */
swipe-deck::part(stage) {
  --swl-stack-offset: 14px;
  --swl-stack-scale: 0.03;
}

swipe-deck::part(preview) {
  transform: translateY(calc(var(--swl-depth) * var(--swl-stack-offset)))
    rotate(calc(var(--swl-depth) * -1.5deg));
}
```

The previews are decoration: they are `aria-hidden`, `inert` and
pointer-transparent, so the depth is a depth cue, not a second interactive card.

## Production example: a stacked container

This is a complete theme for a deck with three cards behind the current one.
The `.deck-frame` token block is shared: pass it as the Web Component's class or
as React's `className`, and the tokens inherit into either tree. The dark
overrides follow the site's `data-theme` toggle, and reduced motion switches the
transitions off.

```css
.deck-frame {
  --swl-color-bg: #ffffff;
  --swl-color-fg: #111827;
  --swl-color-muted: #4b5563;
  --swl-color-border: #8a8f9b;
  --swl-color-accent: #5b46e5;
  --swl-radius-card: 20px;
  --swl-radius-control: 999px;
  --swl-stack-offset: 12px;
  --swl-stack-scale: 0.045;
  --swl-space-4: 20px;
  --swl-motion-fast: 160ms;
  --swl-motion-slow: 280ms;
  max-width: 36rem;
  margin-inline: auto;
}

[data-theme='dark'] .deck-frame {
  --swl-color-bg: #141625;
  --swl-color-fg: #f8fafc;
  --swl-color-muted: #cbd5e1;
  --swl-color-border: #64748b;
  --swl-color-accent: #a99dff;
}

@media (prefers-reduced-motion: reduce) {
  .deck-frame {
    --swl-motion-fast: 0ms;
    --swl-motion-slow: 0ms;
  }
}
```

For the Web Component, style the exposed parts. The stage part carries the
stack's shadow; the card and preview parts separate the top card from the
layers behind it without adding anything to the accessibility tree.

```css
swipe-deck.deck-frame {
  display: block;
}

swipe-deck.deck-frame::part(stage) {
  filter: drop-shadow(0 24px 34px rgb(37 23 108 / 18%));
}

swipe-deck.deck-frame::part(card) {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--swl-color-bg) 94%, var(--swl-color-accent) 6%),
    var(--swl-color-bg)
  );
  border-color: color-mix(in srgb, var(--swl-color-border) 55%, var(--swl-color-accent));
  box-shadow:
    0 24px 48px -30px color-mix(in srgb, var(--swl-color-accent) 65%, transparent),
    0 2px 0 color-mix(in srgb, var(--swl-color-accent) 30%, transparent);
}

swipe-deck.deck-frame::part(preview) {
  background: color-mix(in srgb, var(--swl-color-bg) 92%, var(--swl-color-accent) 8%);
  border-color: color-mix(in srgb, var(--swl-color-border) 70%, var(--swl-color-accent));
  box-shadow: 0 16px 32px -26px color-mix(in srgb, var(--swl-color-accent) 55%, transparent);
}

swipe-deck.deck-frame::part(actions) {
  justify-content: center;
}

swipe-deck.deck-frame::part(button) {
  border-color: color-mix(in srgb, var(--swl-color-border) 55%, var(--swl-color-accent) 45%);
  box-shadow: 0 8px 18px -14px color-mix(in srgb, var(--swl-color-accent) 70%, transparent);
}
```

```html
<script type="module">
  import { defineSwipeDeck } from '@swipeline/element'
  defineSwipeDeck()
</script>

<swipe-deck class="deck-frame" stack="3" label="Recommended for you"></swipe-deck>
```

React uses its shipped stylesheet plus the `.swl-*` class counterparts. The
`className` goes on the deck's root, so the same token block reaches the stage,
card and previews.

```css
.deck-frame .swl-stage {
  filter: drop-shadow(0 24px 34px rgb(37 23 108 / 18%));
}

.deck-frame .swl-card {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--swl-color-bg) 94%, var(--swl-color-accent) 6%),
    var(--swl-color-bg)
  );
  border-color: color-mix(in srgb, var(--swl-color-border) 55%, var(--swl-color-accent));
  box-shadow:
    0 24px 48px -30px color-mix(in srgb, var(--swl-color-accent) 65%, transparent),
    0 2px 0 color-mix(in srgb, var(--swl-color-accent) 30%, transparent);
}

.deck-frame .swl-preview {
  background: color-mix(in srgb, var(--swl-color-bg) 92%, var(--swl-color-accent) 8%);
  border-color: color-mix(in srgb, var(--swl-color-border) 70%, var(--swl-color-accent));
  box-shadow: 0 16px 32px -26px color-mix(in srgb, var(--swl-color-accent) 55%, transparent);
}

.deck-frame .swl-actions {
  justify-content: center;
}

.deck-frame .swl-actions button {
  border-color: color-mix(in srgb, var(--swl-color-border) 55%, var(--swl-color-accent) 45%);
  box-shadow: 0 8px 18px -14px color-mix(in srgb, var(--swl-color-accent) 70%, transparent);
}
```

```tsx
import '@swipeline/react/styles.css'
import './deck-theme.css'
import { SwipeDeck } from '@swipeline/react'

<SwipeDeck className="deck-frame" store={store} stack={3} label="Recommended for you" />
```

The previews stay `aria-hidden`, `inert` and pointer-transparent in both
bindings; only their surface and shadow change. `renderCard` receives
`{ depth, isCurrent }` if the layers need different markup. `::part(card)`,
`::part(preview)`, `::part(actions)` and `::part(button)` expose the element's
internals for changes tokens cannot express; React exposes the same hooks as
`.swl-card`, `.swl-preview`, `.swl-actions` and `.swl-actions button`.

Keep accent text on the bare card background rather than tinting the button
surface: the Like control draws its label in `--swl-color-accent`, so a tinted
background eats the contrast the light palette was chosen to keep at AA. Border,
shadow and elevation carry the button state without changing that contrast.

## Motion

```css
@media (prefers-reduced-motion: reduce) {
  .my-deck {
    --swl-motion-fast: 0ms;
    --swl-motion-slow: 0ms;
  }
}
```

Bindings also stop writing transforms when `prefers-reduced-motion` matches, so
setting durations to zero is a fallback, not the only mechanism.

## How the element uses tokens

`<swipe-deck>` writes every rule as `var(--swl-…, <light value>)`, so a stylesheet
is optional and an override always wins. The 0.1-era variables (`--swl-accent`,
`--swl-radius`, `--swl-gap`, `--swl-duration`) stay first in the fallback chain:

```css
.my-deck {
  --swl-accent: #db2777; /* still works */
  --swl-color-accent: #db2777; /* preferred */
}
```

## RTL

Tokens are direction-neutral. Use logical properties (`margin-inline`,
`padding-inline`) in custom cards; the default templates already do. Test with
`dir="rtl"` on the deck's container.
