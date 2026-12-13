// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { assertBindingConformance, BindingConformanceError } from '../src/index.js'

/**
 * A deck with no framework behind it: the smallest markup the suite accepts, so
 * the assertions can be exercised for what they reject as well as what they
 * accept. `decoration` is how the layer behind the card is hidden — `inert` is
 * what the bindings do, `aria-hidden` alone leaves a link in the tab order, and
 * `none` leaves the layer readable as a second card.
 */
function fakeDeck(decoration: 'inert' | 'aria-hidden' | 'none'): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = `
    <article class="swl-card"><h2>First card</h2></article>
    <div class="swl-preview"><a href="/somewhere">Up next</a></div>
    <div class="swl-actions">
      <button data-action="dislike">Dislike</button>
      <button data-action="like">Like</button>
      <button data-action="superlike">Superlike</button>
      <button data-action="later">Later</button>
    </div>
    <p aria-live="polite"></p>
  `
  const layer = root.querySelector('.swl-preview')
  if (!(layer instanceof HTMLElement)) throw new Error('the fake deck lost its layer')
  if (decoration === 'inert') layer.setAttribute('inert', '')
  if (decoration !== 'none') layer.setAttribute('aria-hidden', 'true')

  let position = 0
  root.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') position = 1
    if (event.key === 'u') position = 0
    const title = root.querySelector('h2')
    if (title) title.textContent = position === 0 ? 'First card' : 'Second card'
  })
  document.body.append(root)
  return root
}

function run(decoration: 'inert' | 'aria-hidden' | 'none') {
  return assertBindingConformance(
    {
      name: 'fake',
      async mount() {
        const root = fakeDeck(decoration)
        return { root, settle: async () => {}, destroy: () => root.remove() }
      },
    },
    { firstTitle: 'First card', secondTitle: 'Second card', backingLayers: 1 },
  )
}

describe('stacked-layer conformance', () => {
  it('accepts a layer that is inert, and counts the check', async () => {
    await expect(run('inert')).resolves.toEqual({ binding: 'fake', checks: 8 })
  })

  it('rejects a layer that is still readable as a second card', async () => {
    const error = await run('none').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(BindingConformanceError)
    expect((error as BindingConformanceError).failures).toContain(
      'a layer behind the card is still in the accessibility tree',
    )
  })

  it('rejects aria-hidden alone, because the layer keeps a tab stop', async () => {
    const error = await run('aria-hidden').catch((cause: unknown) => cause)
    expect((error as BindingConformanceError).failures).toContain(
      'a layer behind the card can still take focus',
    )
  })
})
