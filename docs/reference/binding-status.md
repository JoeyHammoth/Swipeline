# Binding status

Which UI bindings pass the shared conformance suite, and where. The table records
test results in this repository, not intentions.

| Binding | Package | Status | jsdom suite | Browser suite |
|---|---|---|---|---|
| React | `@swipeline/react` | Official — passing | [`packages/react/test/conformance.test.tsx`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/react/test/conformance.test.tsx) | Chromium and WebKit |
| Web Component | `@swipeline/element` | Official — passing | [`packages/element/test/element.test.ts`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/element/test/element.test.ts) | Chromium and WebKit |
| Vue 3 | `@swipeline/vue` | Official — passing | [`packages/vue/test/conformance.test.ts`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/vue/test/conformance.test.ts) | Chromium and WebKit |
| Svelte 5 | `@swipeline/svelte` | Official — passing | [`packages/svelte/test/conformance.test.ts`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/svelte/test/conformance.test.ts) | Chromium and WebKit |
| React Native / Expo | `@swipeline/react-native` | Official — both platforms on a device runtime | [`packages/react-native/test/swipe-deck.test.tsx`](https://github.com/JoeyHammoth/Swipeline/blob/main/packages/react-native/test/swipe-deck.test.tsx) (mocked React Native surface) | Android emulator and iOS simulator, weekly |
| Solid, Angular | — | Planned | — | — |

Every binding passes the same eight behaviours through `assertBindingConformance`:
the first card renders from the snapshot, at least one control per action, a
polite live region, a layer behind the card that is decoration only, the root is
an `HTMLElement`, ArrowRight advances, `u` undoes, and `destroy` detaches the
root. A failing binding reports every failure in one `BindingConformanceError`.

## How the browser run works

`e2e.yml` starts the fixture app in `examples/conformance`, which has one page per
binding (`/react.html`, `/element.html`, `/vue.html`, `/svelte.html`). Each page mounts its
binding and exposes
`window.__swipelineConformance`, and `e2e/binding-conformance.spec.ts` calls it in
Chromium and in WebKit, asserting `{ binding, checks: 8 }` and that the page threw
nothing.
Before the suite tears its deck down the same test reads the computed
`touch-action` of the element a finger lands on, which jsdom cannot compute: a
card at `auto` lets the browser take a horizontal drag as a pan and never reach
the gesture controller. `playwright.webkit.config.ts` runs the same spec in WebKit,
with the rest of the suite except the DevTools-protocol swipe.

A fifth page, `/ssr.html`, covers server rendering: a Vite plugin renders the
React deck with `renderToString` in Node, the page hydrates that markup with the
real `hydrateRoot`, and `e2e/ssr-smoke.spec.ts` fails on a hydration mismatch, a
page error or an axe violation.

It runs on pull requests that touch the bindings, the testkit, the fixtures or the
lockfile, plus nightly and on demand. The jsdom suites run in `ci.yml` on every PR.

## What is still not covered

- **Full WCAG coverage.** axe runs with the `wcag2a` and `wcag2aa` tags on every
  fixture page, and the five example decks are scanned nightly. AAA rules and
  real assistive-technology passes are not covered.
- **How a stacked layer looks.** The suite checks that a layer behind the card
  is decoration — out of the accessibility tree and out of the tab order — and a
  fixture that draws one says how many with `backingLayers`, so a binding that
  stops rendering the stack fails. It does not check the drawing itself: offset
  and scale are CSS (React and the Web Component ship a default, Vue and Svelte
  leave styling to the app's stylesheet), and React Native positions layers with
  its own transform styles. A stack can pass while looking wrong.
- **Hydration equality beyond React.** `/ssr.html` hydrates server markup in
  Chromium and fails on a React mismatch report or page error. That is React's
  own comparison, not a node-by-node diff, and no other binding has a
  server-rendered page to hydrate.
- **Touch input and assistive technology.** `e2e/touch-gestures.spec.ts` injects
  finger touches through Chromium's DevTools protocol with touch emulation on, so
  the four fixture pages advance on a browser-generated touch pointer event and
  stay put on a short, slow drag. Playwright exposes no multi-move touch injection
  for WebKit, so `e2e/safari-touch.spec.ts` covers taps there instead: Safari
  reports a finger tap as `pointerType: 'touch'`, the card's `touch-action`
  resolves to `pan-y`, a tap on the card is not a commit, and a tap on Like
  advances. A committed swipe in Safari is not automated. No physical device is involved, and the native
  jobs drive the engine rather than a finger. Both native jobs assert that at
  least three controls carry labels in the platform's accessibility tree; how a
  screen reader speaks them is still a manual pass.
- **React Native.** The binding has no jsdom or browser suite: React Native is
  Flow source that Node cannot load, so its render tests run against a mocked
  `react-native` module, and the drag itself is covered only through
  `intentFromGesture` unit tests. `examples/books-expo` runs on an Android
  emulator (`android.yml`) and an iOS simulator (`ios.yml`), weekly and on
  demand: the release build installs, launches and reports the scripted swipe's
  like — on screen for Android, in a file for iOS — and both jobs fail if it does
  not. Both green as of 2026-11-28, and both now read the platform's accessibility
  tree for labels. **No screen reader has been attached**, and no person has
  looked at the layout; the
  [screen-reader script](/reference/a11y-manual-script) is the pass that would.

## Adding a row

1. Implement the binding and a fixture that mounts it: `mount()` returns
   `{ root, settle, destroy }`.
2. Add the jsdom test and a page in `examples/conformance` that runs the same
   suite, then reference both in `e2e/binding-conformance.spec.ts`.
3. Open the PR with the runs attached. The table is updated from passing runs, not
   from the intent to add a binding.

See [Write a UI binding](/guides/write-a-binding) for the nine behaviours every
binding needs and the packaging rules.
