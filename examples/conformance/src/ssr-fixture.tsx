import { createEngine } from '@swipeline/core'
import { SwipeDeck } from '@swipeline/react'
import '@swipeline/react/styles.css'
import { hydrateRoot } from 'react-dom/client'
import { createFixtureSource } from './fixture-source'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('The fixture markup is missing #root')

const store = createEngine({ deckId: 'ssr', actor: 'reader', source: createFixtureSource() })
window.__swipelineSsr = { hydrated: false, settled: false }

// Hydrate the markup the plugin rendered in Node, then let the deck load. Doing
// the refill first would give the client a different snapshot from the server
// one and turn this into a mismatch test of the test.
hydrateRoot(rootElement, <SwipeDeck store={store} label="Server-rendered deck" />)
window.__swipelineSsr.hydrated = true

setTimeout(() => {
  store.dispatch({ type: 'refill' })
  void store.whenSettled().then(() => {
    window.__swipelineSsr = { hydrated: true, settled: true }
  })
}, 0)
