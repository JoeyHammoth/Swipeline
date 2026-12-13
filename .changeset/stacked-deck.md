---
"@swipeline/cards": minor
"@swipeline/theme": minor
"@swipeline/react": minor
"@swipeline/element": minor
---

The deck can now draw the cards behind the current one. `stack` (default `1`)
takes a number of cards to render under the top card, `renderCard` receives
`{ depth, isCurrent }` so one renderer can style every layer, and two new tokens
(`--swl-stack-offset`, `--swl-stack-scale`) plus a per-layer `--swl-depth` set
the look. Previews are `aria-hidden`, `inert` and pointer-transparent, and they
are absolutely positioned, which replaces the 4.5rem faded peek: a long card
behind no longer pushes the action buttons down. The React binding attaches the
gesture controller to the card instead of the deck, so a drag never starts on a
button and the `--swl-drag-*` variables land on `.swl-card`, where a stamp
overlay can read them.
