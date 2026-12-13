<script setup lang="ts">
import { createEngine, type Card, type SourceAdapter } from '@swipeline/core'
import { SwipeDeckElement } from '@swipeline/element'
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * The real `<swipe-deck>` on the docs site.
 *
 * `/playground` reimplements a deck to show the ranking maths; this is the
 * opposite — the Web Component the package publishes, mounted against a small
 * in-memory source. The stack is set to three, which is what a screenshot cannot
 * show: swipe the top card and the layers behind it move up.
 *
 * Everything is built in `onMounted`. VitePress renders this page in Node, where
 * `customElements` does not exist and there is no document to append to, so the
 * element is created only in the browser. Nothing is persisted: the engine keeps
 * its events in memory, and the page says so.
 */
function card(id: string, title: string, subtitle: string, body: string, tags: string[]): Card {
  return {
    schemaVersion: 1,
    id: `demo:${id}`,
    sourceId: 'demo',
    title,
    subtitle,
    body,
    tags,
    fetchedAt: '2026-12-14T00:00:00.000Z',
  }
}

const cards: Card[] = [
  card(
    'dune',
    'Dune',
    'Frank Herbert · 1965',
    'A desert planet, a spice worth more than a fleet, and a family that loses everything before it wins.',
    ['science fiction', 'desert', 'empire'],
  ),
  card(
    'left-hand',
    'The Left Hand of Darkness',
    'Ursula K. Le Guin · 1969',
    'An envoy on a frozen world where people have no fixed sex, learning that his own assumptions are the thing that needs translating.',
    ['science fiction', 'anthropology', 'winter'],
  ),
  card(
    'piranesi',
    'Piranesi',
    'Susanna Clarke · 2020',
    'A man lives in an endless house of halls and tides, keeping careful notes on a world he has no reason to question.',
    ['fantasy', 'mystery', 'small cast'],
  ),
  card(
    'dispossessed',
    'The Dispossessed',
    'Ursula K. Le Guin · 1974',
    'Two neighbouring worlds, one with property and one without, told through a physicist who leaves each for the other.',
    ['science fiction', 'politics', 'slow burn'],
  ),
  card(
    'gideon',
    'Gideon the Ninth',
    'Tamsyn Muir · 2019',
    'Necromancers in a haunted palace, a duelist who would rather be anywhere else, and jokes in a register the setting should not allow.',
    ['fantasy', 'horror', 'ensemble'],
  ),
  card(
    'seveneves',
    'Seveneves',
    'Neal Stephenson · 2015',
    'The Moon breaks apart in the first sentence, and the next five thousand years are what people do about it.',
    ['science fiction', 'orbital mechanics', 'long'],
  ),
]

function createSource(): SourceAdapter<Card> {
  return {
    id: 'demo',
    capabilities: { pagination: 'none' },
    async fetch() {
      return { items: cards }
    },
    normalize(raw) {
      return raw
    },
  }
}

const host = ref<HTMLElement | null>(null)
let store: ReturnType<typeof createEngine> | undefined

onMounted(() => {
  if (!host.value) return
  store = createEngine({ deckId: 'docs-live-deck', actor: 'docs-reader', source: createSource() })
  const deck = new SwipeDeckElement()
  deck.store = store
  deck.setAttribute('label', 'Demo deck')
  // `text` is the template that renders the body; `media` keeps only the tags.
  deck.setAttribute('template', 'text')
  // Three layers behind the current card, the most the element draws.
  deck.setAttribute('stack', '3')
  host.value.append(deck)
  store.dispatch({ type: 'refill' })
})

onBeforeUnmount(() => {
  host.value?.replaceChildren()
  store?.close()
  store = undefined
})
</script>

<template>
  <div ref="host" class="live-deck" />
</template>

<style scoped>
.live-deck {
  margin: 1.5rem 0;
  padding: 1.25rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: var(--swl-radius-lg);
  background: var(--vp-c-bg-soft);
}

/* The element is created in script, so a scoped rule has to reach past the
   template to size the host. */
.live-deck :deep(swipe-deck) {
  display: block;
  max-width: 32rem;
  margin: 0 auto;
}

/* The element's own defaults are the light palette. Left alone on this site it
   would draw a white slab on the dark page, so the host takes the dark palette's
   token values; everything inside the shadow root reads them. */
html.dark .live-deck :deep(swipe-deck) {
  --swl-color-bg: #141625;
  --swl-color-fg: #f8fafc;
  --swl-color-muted: #cbd5e1;
  --swl-color-border: #64748b;
  /* The element prefers `--swl-accent`, which this site defines for its own
     brand, and the light palette's accent is a dark blue: either fails contrast
     on this surface. axe catches it in the dark scan. */
  --swl-accent: #60a5fa;
  --swl-color-accent: #60a5fa;
}
</style>
