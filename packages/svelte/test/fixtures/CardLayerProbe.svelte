<script lang="ts">
  import { SwipeDeck, type SwipeDeckProps } from '../../src/index.js'

  let { store, ...rest }: SwipeDeckProps = $props()

  function layer(card: { title: string }, context: { depth: number }) {
    return `${card.title} at ${context.depth}`
  }
</script>

<SwipeDeck {store} {...rest}>
  {#snippet card(card, context)}
    <p class="probe">{layer(card, { depth: context?.depth ?? 0 })}</p>
  {/snippet}
</SwipeDeck>
