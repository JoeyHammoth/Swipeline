# Live deck

The `@swipeline/element` binding itself, mounted on this page: one
`<swipe-deck>` element, a fixed source of six books, and `stack="3"` so three
cards sit behind the current one. Nothing below is a mock-up of the component.

<LiveDeck />

<img class="swl-shot swl-shot-light" src="/brand/screenshots/live-deck-light.png" alt="The live deck: a book card with three layers stacked behind it, the four action buttons below, and a light panel around them">
<img class="swl-shot swl-shot-dark" src="/brand/screenshots/live-deck-dark.png" alt="The same live deck on the dark page background">

The picture and the deck above are the same element: `pnpm docs:shots` renders
this page, waits for the component to mount, and commits the result.

## What to try

- Swipe a card with the pointer, or press `←`, `→`, `↑` and `↓` for dislike,
  like, superlike and later. `U` undoes the last swipe.
- Swipe a few cards and watch the stack: the layers behind the current card move
  up by one each time, and the fourth card is drawn for the first time.
- Tab into the deck. The card and each action are reachable; the layers behind
  the card are `aria-hidden` and `inert`, so neither the keyboard nor a screen
  reader ever lands on them — they are decoration, not a second card to read.
- Swipe until the source runs out to see the exhausted state, then press the
  `U` button to bring the deck back.

## What this page is

```html
<swipe-deck label="Demo deck" stack="3"></swipe-deck>
```

The element is created in the browser rather than in the Markdown, because it
needs a store: `createEngine` from `@swipeline/core` with a source that returns
the six cards, dispatched with `refill`. That is the whole wiring — the element
takes the store as a property and renders the stack, the actions, the live region
and the states itself.

Two things are deliberately smaller than a real deck:

- **The source is a constant.** No network, no pagination, no ranking: `refill`
  hands the engine the same six cards in the same order every time.
- **Nothing is stored.** Events live in memory, so a reload starts over. The
  React, Vue and Svelte examples under
  [`examples/`](https://github.com/JoeyHammoth/Swipeline/tree/main/examples) wire
  a real source and a store; [/playground](/playground) shows the ranking maths
  this page leaves out.

For the styles the element ships, the tokens it reads, and what each `part` is
for, see [Theming](/reference/theming) and the
[Web Component README](https://github.com/JoeyHammoth/Swipeline/tree/main/packages/element).
To stack cards in the other bindings, see
[Custom card templates](/guides/custom-card-template).
