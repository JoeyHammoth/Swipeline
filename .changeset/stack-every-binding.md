---
"@swipeline/vue": minor
"@swipeline/svelte": minor
"@swipeline/react-native": minor
---

`stack` reaches the remaining bindings, matching React and the Web Component.
Vue and Svelte take it as a prop and pass `{ card, depth, isCurrent }` to the
`card` slot and snippet; React Native takes it as a prop and draws each layer
with `transform` (10 points down, 0.04 smaller per layer). Preview layers are
`aria-hidden`/`inert` on the web, hidden from the platform accessibility tree on
native, and pointer-transparent everywhere.
