# Accessibility audit

What has actually been checked, on which surface, and what still needs a person.
This page records results from a run, not intentions.

## Scope

| Surface | In scope | Automated check | Manual pass |
|---|---|---|---|
| Binding fixture pages (`/react.html`, `/element.html`, `/vue.html`, `/svelte.html`, `/ssr.html`) | Yes | axe + the audit suite + binding conformance; `/ssr.html` also hydrates server-rendered markup | Not done |
| Card templates (`text`, `media`, `facts`) as rendered by the bindings | Yes, through the fixtures | axe + conformance | Not done |
| Example apps (`books-react`, `recipes-react`, `movies-tmdb`, `papers-html`, `breweries-html`) | Yes, nightly | axe via `pnpm e2e:examples` | Not done |
| Docs site (`pnpm e2e:docs`) | Yes, on every push that touches it | axe + the docs suite in Chromium and WebKit: pages, the live deck, the search dialog with results, the playground after a swipe, the phone menu, forced colours and reduced motion | Not done |
| React Native (`examples/books-expo`) | Android and iOS, weekly | launches, reports its like, and labelled controls in the accessibility tree on both platforms (`android.yml`, `ios.yml`); no axe | Not done |

## Automated results

Run on 2026-12-07, Chromium, `PLAYWRIGHT_CHANNEL=chrome pnpm e2e` — 33 tests, all
passing in the Chromium project. (The bundled Chromium cannot install on this
machine; CI uses Playwright's pinned build.) `pnpm e2e` adds the WebKit run
recorded under Touch when its browser is installed. `e2e.yml` runs the same specs
on pull requests that touch the bindings, nightly and on demand.

The counts below are not transcribed by hand and left to rot: `pnpm audit:docs`
compares this page with the specs — the axe tag set, the conformance check
count, the number of example apps — and with the JSON report Playwright writes
during the run. `e2e.yml` runs it after each suite, and `pnpm audit:docs --webkit`
compares the WebKit pass count below with that run's own report. A new test, a
dropped tag or a skipped test fails the job until this page is updated.

**axe**, with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`:

- 0 violations on all five fixture pages in the default theme.
- 0 violations again with forced colours active.
- The 2.1 and 2.2 rule sets add focus-not-obscured, a non-drag way to operate the
  deck, and target size, which the 2.0 tags miss.

**Behavioural checks**, on each of the four bindings:

- **Keyboard only.** `Tab` reaches the deck, `ArrowRight` advances it, focus stays
  on the deck instead of falling back to `<body>`, `Tab` reaches an action button
  and `Enter` activates it.
- **Reflow.** The page does not scroll horizontally at 320 CSS px.
- **Target size.** Every `[data-action]` control is at least 24×24 px (WCAG 2.2,
  2.5.8). React's published stylesheet renders 34 px tall controls; the
  consumer-side stylesheet used for the other bindings sets 44 px.
- **Reduced motion.** A key press still advances the deck with
  `prefers-reduced-motion: reduce` emulated.
- **Binding conformance.** 8/8 checks per binding in the same run.
- **Touch.** `e2e/touch-gestures.spec.ts` injects finger touches through
  Chromium's DevTools protocol with touch emulation on, so the browser generates
  touch `pointerdown`/`pointermove` events rather than a mouse standing in for a
  finger. A 140 px horizontal swipe advances each of the four fixture pages, and
  a 40 px drag over roughly 400 ms — under both the 96 px distance and the
  0.6 px/ms flick threshold — leaves the deck where it was. The card's
  `touch-action: pan-y` is what leaves a vertical pan to the page. The same run
  reads that computed value on every fixture card and fails one left at `auto`,
  and `playwright.webkit.config.ts` runs the whole browser suite in Safari's
  engine from the same `e2e.yml` step, minus the DevTools-protocol swipe WebKit
  cannot be handed: conformance, axe, keyboard, reflow, target size, reduced
  motion, hydration and eight tap checks. A real finger tap there reports
  `pointerType: 'touch'`, a tap on the card is not a commit, and a tap on Like
  advances the deck. 33/33 passed on 2026-12-07, and `pnpm audit:docs --webkit`
  compares that count with the run's report; the bundled WebKit needs a newer
  macOS than this machine has, so CI is where that run happens.
- **Announcements.** After an advance the React live region holds the new card's
  title and position, and a state change that leaves the card in place leaves it
  unchanged. The React Native binding calls the platform announcement API once
  per card change and not again when it re-renders with the same card. That is
  the call the binding makes, not what a screen reader says — the spoken result
  is in the manual checklist below.

## Example apps (nightly)

`pnpm e2e:examples` boots the five example decks on their own servers and scans
each with the same axe tag set. It runs in `e2e.yml` on the nightly schedule and
on demand, not on pull requests, because the decks call live APIs. Each example
is scanned in whichever state it settles in — a loaded card, a spinner, or an
error with a retry button — since all three are things a person has to use.
`movies-tmdb` needs `TMDB_API_KEY`; without it the app renders its error state,
and that state must still pass. `papers-html` is scanned three times inside its
one test: its deck page, its search page paged from the cards route, and its
ranked page paged from the deck route.

Last run 2026-12-07: 5/5 pages, 0 violations. Getting there required the fixes
recorded below. `breweries-html` — the declarative HTTP-JSON deck — passed its
first scan while no card was on the surface; once a real brewery card rendered,
its template's hand-picked light-on-dark colours failed contrast on the card
surface the binding draws, which is why it now reads the palette tokens.

### What an eye pass at 320 px found

Rules catch what a rule can express; a person catches the rest. On 2026-12-07 the
five example pages were opened in Chrome at 320×720 CSS px, again at 640 px with
`zoom: 2` standing in for 200% browser zoom, and again with forced colours, and
photographed. None of what follows is a rule violation — these are the things the
rule set cannot see.

- **320 px does not clip a deck.** `scrollWidth` equalled the viewport on all five
  pages in all three modes. The zoom pass is a CSS approximation of browser zoom,
  not the browser's own, so it is weaker evidence than the 320 px pass.
- **A failed source looks like a blank card.** `movies-tmdb` without a key draws
  a full white, empty card above its error line and Retry button. axe passes that
  state — it is labelled and legible — but a person reads a broken card rather
  than a failed request.
- **Two decks could not show a card at all — both fixed the same day.** arXiv
  sends no CORS header, so the papers fetch always failed; `papers-html` now goes
  through a Vite route that runs the adapter in Node, the shape `movies-tmdb`
  already used, and that route is registered for `vite preview` as well so a
  build serves real cards too. Open Library answered the books adapter's default
  `q=*` with 422;
  the adapter now browses `subject:fiction` when there is no query. The nightly
  run reported both pages as passing either way, because an error state is one of
  the states it accepts. Filed as
  [#100](https://github.com/JoeyHammoth/Swipeline/issues/100).
- **The React preview was a second full card — fixed.** `.swl-preview` shared the
  card's surface and stayed in flow, so `recipes-react` showed the next recipe in
  full beneath the current one, and a long card pushed the actions below the fold.
  It is now clipped to a faded 4.5rem peek; it stays `aria-hidden` and `inert`, so
  nothing announces it. Filed as
  [#101](https://github.com/JoeyHammoth/Swipeline/issues/101). With the peek in
  place the recipe card measured 395 px tall at 320×720 and its actions ended at
  593 px, so they need no scroll; the instructions are a four-line excerpt, and
  the whole text is still in the DOM. The books card was measured the same way
  and already fitted: 260 px tall, actions ending at 458 px. Those are
  measurements, not a second photograph.
- **Forced colours survive.** The card keeps a visible boundary and legible text;
  the disabled Undo label takes the platform's disabled colour (dark red in
  Chromium), which is the system's choice rather than a palette value.

Still unverified by eye: the docs site under forced colours, real browser zoom
rather than the CSS stand-in, and every screen reader in the checklist below.

## Docs site (every push)

`pnpm e2e:docs` builds the site, serves it at its deploy base and drives it in
Chromium and, when WebKit's browser is installed, in WebKit — CI installs it, so
there it is both engines. The same run builds the archived `/v0/` copy the way a
deploy does. It scans the home page, a guide, a reference page, an ADR and the
[live deck](/live-deck) — the real `<swipe-deck>` mounted by the page — in light
and dark; the search dialog with results, before and after the selection moves
and after the query changes; the playground after a swipe, where the taste bars
and the "why this card" line first exist, and again with every card swiped, where
only the empty card and disabled exports are left; and the open phone menu. The
live deck is also measured rather than only scanned: each layer behind the card
sits one stack offset lower than the one in front, tapers in width, and the
deepest stops at the room the stage reserves above the buttons at desktop width,
and at both 390 and 320 CSS px every layer stays inside the card and above the
buttons. The showcase theme is measured as well, at desktop and 320 CSS px: the
frame's rounded gradient surface, the card and preview shadows, the resolved
stack tokens and the pointer-transparent layers are all asserted, so a change
that drops the styling or lets the stack drift out of the frame fails the suite.
The suite is 48 tests in the docs suite and none of them skip: `docs:archive` copies a
`/v0/` build into the site before it is served — from the newest `v0.*` tag, or
from the last commit while there is no tag — and the archive specs check that the
archived pages say they are frozen, name the branch they were built from, load the
archive's own assets, pass the rules, hold the banner at 320 CSS px and under
forced colours, and that the current site's nav reaches the copy it ships while
the archive's own nav entry points back at its root. Each page is also laid out at
320 CSS px and the document must not scroll sideways there — a code block or a
table scrolls inside itself, the page around it does not.

The server runs `pnpm docs:archive:check` before it serves anything, so a local
run covers the static half too. Outside a browser it walks the built HTML and
compares it with the page list `docs:archive` wrote beside the copy, taken from
the markdown tree it built: a page with no banner, an asset or link served from
the current site instead of `/v0/`, a page the archived markdown has and the copy
does not, a page left over from an earlier ref, or an empty copy all fail the step
rather than a reader's first click. Each page's `<title>` and headings are
compared with the markdown that built it, and its text with the text its own build
wrote, so a copy of the wrong page — or an older revision of the right one —
fails like a missing one. Every link and asset under `/v0/` is resolved against
the files the copy holds as well, and every `#fragment` — on a link into the
archive or inside a page — against the ids of the page it lands on, so a page
pointing at something the archive does not have, or at a heading it lost, fails
here rather than on a reader's click. It reports the count as well
— 76 pages, one per markdown page, on the last build — and `pnpm audit:docs
--docs` compares that number with the manifest the build writes beside the copy,
so a page the last archive added or dropped fails here until this page is
updated. Each engine's docs run keeps its own report, and `pnpm audit:docs
--docs` compares Chromium's with the count on this page while `--docs-webkit`
compares the WebKit one with that count and with the Chromium report the way
`--archive` compares the tag job's two: a failure or a skip on either side, a
report that holds nothing, and every test named in both, so the suite must be
the same size and the same tests in both. The job that builds the archive from a tag drives that copy in both engines
too, one `playwright test` per engine, and `pnpm audit:docs --archive` compares
those two reports the same way. Forced colours
and reduced motion get their own passes: the reduced-motion tests check that the
dialog and the phone menu still work, and the forced-colours scan leaves out
`color-contrast`, because the system owns the palette and axe then compares the
page's own text colour with the forced background — it reports the search
highlight as white on yellow, which is not what Chromium paints (see
[Known gaps](#known-gaps)).

VitePress 1.6's search markup fails four of the rules, so
`patches/vitepress@1.6.4.patch` corrects the components themselves: the dialog
root becomes a named modal dialog, the results become links in a list, the footer
glyphs carry hidden text, and the shortcut keycaps are drawn by CSS so the button
keeps the label a reader sees. `docs/.vitepress/theme/index.ts` records each
correction.

A patch is installed with the package, so `pnpm install` fails when a VitePress
release stops matching it; that failure is the signal to redo the patch against
the new markup. `pnpm patch:check` covers the other direction, where the patch is
registered but no longer changes the installed components: it asserts every
correction is present in the components that are installed, so a patch regenerated
empty against a release that fixed the markup fails instead of passing quietly.
The defects are written up for upstream in [issue
#98](https://github.com/JoeyHammoth/Swipeline/issues/98), and the change itself is
drafted in [Upstream: the search markup
patch](/operations/upstream-vitepress-pr). A weekly workflow builds the latest
release into a throwaway site and scans the dialog, the button and a sidebar group;
when a release produces no violation there it files one issue saying the patch can
go, and fails, so the fix cannot land upstream unnoticed.

## Native decks (weekly)

`examples/books-expo` builds a release app and drives it on both platforms. Last
runs: Android 2026-11-27 (`android.yml` 46089762260) and iOS 2026-11-28
(`ios.yml` 46096448443).

Both print the same five labels from the platform's accessibility tree —
`Dislike (Left)`, `Later (Down)`, `Like (Right)`, `Superlike (Up)` and
`Undo last swipe (U)` — and fail if fewer than three labelled controls appear.
The iOS run also fails if any control is exposed without a label. Android reads
`uiautomator`'s dump; iOS runs an XCTest that reads the live tree. Neither drives
a screen reader, so this records what VoiceOver and TalkBack are offered, not
what they say.

## Token contrast

Measured from the palette values in `@swipeline/theme`, pinned by
`packages/theme/test/contrast.test.ts` so a palette change cannot silently
regress the record.

| Pair | Light | Dark |
|---|---|---|
| `color-fg` on `color-bg` | 17.74:1 (AAA) | 17.14:1 (AAA) |
| `color-muted` on `color-bg` | 7.56:1 (AAA) | 12.08:1 (AAA) |
| `color-accent` on `color-bg` | 8.72:1 (AAA) | 7.05:1 (AAA) |
| `color-border` on `color-bg` | 3.24:1 | 3.77:1 |

Example cards are held to the same values: `pnpm examples:colours` fails when a
card style names a colour outside `var(--swl-color-…)`, which is how pale text on
a white card was caught rather than waiting for a run where a card happened to
render.

Every text pair clears AAA, and both boundary pairs clear the 3:1 minimum. Two
values changed to get there: light `color-accent` went `#2563eb → #1e40af`
(5.17:1 → 8.72:1) and the borders went `#e5e7eb → #8a8f9b` and
`#334155 → #64748b` (1.24:1 and 1.73:1 → 3.24:1 and 3.77:1). That is a visible
change — a mid-grey hairline and a deeper link blue — accepted because a border
below 3:1 is not a boundary a low-vision user can see. A theme that overrides
these tokens takes over the obligation: the audit only measures the defaults.
`examples/recipes-react` had the same problem on its dark page and moved its own
border from `#3a3d63` to `#6f74a8` (1.60:1 → 3.73:1).

## What this audit found

- **The axe scan was passing on an empty page.** The Vue, Svelte and Web Component
  fixtures only mounted a deck inside the conformance call, and the suite tears its
  deck down before returning — so axe analysed an empty `<main>`. The fixtures now
  mount on load, the scan runs before the suite, and a `toContain('First card')`
  guard fails the test if the page renders nothing.
- **The fixtures were unstyled.** Only React ships a stylesheet, so its fixture now
  imports the published one and the other three import a consumer-side stylesheet
  written the way their READMEs describe. Without it the action buttons were 21 px
  tall, under the 24 px minimum.

- **The Web Component put status and error text on the page's background.** Its
  shadow styles colour text with `--swl-color-fg` (dark) but gave these blocks no
  surface, so on the dark `papers-html` and `movies-tmdb` pages they were dark on
  dark. `.swl-status` and `.swl-error` now carry the palette's background.
- **The React preview card stayed in the tab order.** `aria-hidden` alone does not
  remove a custom card's links from focus; the preview is now `inert` too.
- **The recipes example drew light text on the binding's white card.** It now sets
  the dark palette tokens on its root instead of only styling the page.
- **The breweries example made the same mistake inside a card template.** Pale
  lavender text and a dark tag pill read as intended against the page's dark
  background, but the card itself is the binding's near-white surface. The
  template now colours text, links and tags with the `--swl-color-*` tokens and
  the light palette's values as fallbacks, so an override carries into the card
  rather than a second palette being pinned in the example.

## Manual checklist

Each item is unverified until someone with the tool records the result here.
The [screen-reader script](/reference/a11y-manual-script) is this checklist
written as steps to run, with the commands, what to listen for, and how to record
a result.

### Screen readers

- [ ] VoiceOver on macOS with Safari: every fixture page announces the card with
      its title and position on advance, and each button has a usable name.
- [ ] VoiceOver on iOS with `examples/books-expo`: same, plus the announcement not
      interrupting a drag in progress.
- [ ] TalkBack on Android with `examples/books-expo`: labels, disabled undo state,
      and one announcement per card.
- [ ] NVDA on Windows with Firefox: live-region politeness, focus after advance,
      and that a long card body is readable on demand rather than forced.

### Switch, voice and touch

- [ ] Switch control or voice control can activate every action without a drag.
- [ ] iOS and Android: targets are at least 44×44 pt / 48×48 dp in the native deck.
- [ ] A swipe that starts on text scrolls when the user meant to scroll, and
      commits when the user meant to swipe.

### Visual

- [ ] 200% browser zoom, not just the 320 px viewport the suite emulates: no
      clipped card content.
- [ ] Forced-colours mode checked by eye, not only by axe.

## Known gaps

- **AAA.** No AAA axe rules are run (sign language, extended audio). Text
  contrast is measured directly against the AAA threshold instead — see
  [Token contrast](#token-contrast) — but a themed palette is not measured.
- **The native deck is not scanned.** `android.yml` and `ios.yml` show that the
  React Native deck launches and swipes on an Android emulator and an iOS
  simulator, and both jobs read the platform's accessibility tree: each fails
  unless at least three controls expose labels. That is what a screen reader is
  offered, not how it reads it — no TalkBack or VoiceOver pass exists, and no
  axe-equivalent rule set runs against native.
- **Docs site contrast under forced colours.** The forced-colours scan disables
  `color-contrast`, because axe compares the page's own text colour with the
  system's forced background rather than what the browser paints. Contrast on
  the docs site is measured in the light and dark scans instead, so a palette
  that only fails for a reader using forced colours would not be caught.
- **Hydration beyond React.** `/ssr.html` is rendered with `renderToString` in
  Node, hydrated in Chromium and fails on a React mismatch or page error, so a
  structural disagreement that reorders focusable elements is caught for React.
  No other binding ships a server-rendered page, so nothing compares their
  hydrated trees.
- **A real finger.** The touch pass injects events through Chromium rather than
  recording a phone; its timing is the protocol's, and no physical device was
  involved. Safari is tapped, not swiped: Playwright has no multi-move touch
  injection for WebKit, so the committed swipe is a Chromium-only claim. How a swipe that starts on text feels, and whether the browser pans
  or commits when the user meant the other one, stays in the manual checklist.
- **Assistive technology.** Everything in the manual checklist above is still
  open; no screen reader has been run against a deck in this repository.
