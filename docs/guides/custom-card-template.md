# Custom card templates

The default card renders every field of a [`Card`](/concepts/cards-and-adapters) in
a fixed order. Real products usually want their own markup.

## Built-in templates

| Template | Best for | Renders |
|---|---|---|
| `text` | papers, news, docs | title, subtitle, tags, clamped body |
| `media` | food, fashion, galleries | hero media, title, tags |
| `facts` | products, rentals | media, title, `facts` strip, price/rating |
| `compare` | side-by-side comparisons (later) | two cards |

```tsx
<SwipeDeck store={books} template="facts" />
```

```html
<swipe-deck template="facts"></swipe-deck>
```

The template decides *which fields* render, not how they look; both bindings read
the same selection from `cardView(card, template)` in `@swipeline/cards`, so a deck
looks the same in React and the Web Component. An unknown template is an error: it
throws in `cardView`, and the element emits an `error` event and keeps the previous
template.

## React: render prop

```tsx
<SwipeDeck
  deck={books}
  renderCard={(card) => (
    <article className="my-card">
      {card.media?.[0] && (
        <img src={card.media[0].url} alt={card.media[0].alt ?? ''} loading="lazy" />
      )}
      <h2>{card.title}</h2>
      {card.subtitle && <p>{card.subtitle}</p>}
      <ul>{card.tags?.slice(0, 4).map((tag) => <li key={tag}>{tag}</li>)}</ul>
      {card.facts && (
        <dl>
          {card.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}{fact.unit ? ` ${fact.unit}` : ''}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.attribution && <Attribution {...card.attribution} />}
    </article>
  )}
/>
```

## Web Component: renderer or slot

The element takes a renderer when the markup needs card data:

```ts
const deck = document.querySelector('swipe-deck')
deck.renderCard = (card) => {
  const article = document.createElement('article')
  article.className = 'my-card'
  const heading = document.createElement('h2')
  heading.textContent = card.title
  article.append(heading)
  return article
}
```

A light-DOM child with `slot="card"` replaces the default template with static
markup, as a slot normally does — it is not filled in per card. Use `renderCard`
when the content depends on the card.

Styling goes through CSS custom properties and the `stage`, `card`, `preview`,
`actions` and `button` parts; see the [theming reference](/reference/theming).

## Stacked decks

React and the Web Component can draw the cards behind the current one, which is
what makes a deck read as a pile rather than a single panel:

```tsx
<SwipeDeck store={books} stack={2} />
```

```html
<swipe-deck stack="2"></swipe-deck>
```

`stack` is how many cards sit behind the current one. `0` draws the current card
alone; the default of `1` draws the next card. It is clamped to the cards the deck
has and to four layers, so passing a large number cannot render an unbounded deck.

Preview layers are `aria-hidden`, `inert` and pointer-transparent: they never take
focus, never accept a drag, and their content is not announced. They are also
absolutely positioned, so a long card behind cannot push the buttons below it.

A custom renderer is told which layer it is drawing:

```tsx
<SwipeDeck
  store={books}
  stack={2}
  renderCard={(card, { depth, isCurrent }) => (
    <article className={isCurrent ? 'card card--top' : 'card card--behind'}>
      <h2>{card.title}</h2>
      {!isCurrent && <p className="card__depth">{depth}</p>}
    </article>
  )}
/>
```

```ts
const deck = document.querySelector('swipe-deck')
deck.renderCard = (card, { depth, isCurrent }) => {
  const article = document.createElement('article')
  article.dataset.depth = String(depth)
  article.textContent = isCurrent ? card.title : ''
  return article
}
```

`depth` is `0` for the current card and counts up behind it; `isCurrent` is the
same question spelled out. The two stack tokens
(`--swl-stack-offset`, `--swl-stack-scale`) set the look, and each layer carries
`--swl-depth` if a stylesheet wants a fan, a rotation or a different shadow per
layer. The drag variables (`--swl-drag-x`, `--swl-drag-y`, `--swl-drag-rotate`,
`--swl-drag-progress`) are written on the current card in both bindings, which is
where a like/nope stamp overlay reads them.

Vue, Svelte and React Native take the same `stack` prop. Their custom slot,
snippet and renderer receive `{ card, depth, isCurrent }` too; only React and the
Web Component ship a default look, so the other three style the layers in the
app.

## Rules that keep templates portable

1. **Render from the card, not from side state.** If a template needs data the
   card does not carry, it belongs in `extra`.
2. **Always render attribution when present.** Some sources require it; hiding it
   breaks the terms of the source.
3. **Handle missing media.** Text-only cards are normal, not an error case.
4. **Keep the actions reachable.** A custom card must not swallow the buttons or
   keyboard handlers.
5. **Alt text matters.** If a source has no alt text, describe the item, do not
   repeat the title.

## Theming tokens

The full table, dark-mode values and a worked override live in the
[theming reference](/reference/theming). The short version:

| Token | Purpose |
|---|---|
| `--swl-color-bg`, `--swl-color-fg`, `--swl-color-accent` | Surfaces and text |
| `--swl-radius-card`, `--swl-radius-control` | Shape |
| `--swl-space-1…6` | Spacing scale |
| `--swl-motion-fast`, `--swl-motion-slow` | Durations; set to `0ms` for reduced motion |
| `--swl-stack-offset`, `--swl-stack-scale` | Depth of the cards behind the current one |

Dark mode follows `prefers-color-scheme`; a `data-theme="dark"` or `"light"`
attribute overrides it. React Native uses the same token names in a theme object,
so a brand can share one palette.
