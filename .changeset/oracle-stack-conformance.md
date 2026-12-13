---
"@swipeline/binding-testkit": minor
---

The suite now looks at the cards behind the current one. A fixture that draws
layers passes `backingLayers`, and the suite requires that many `.swl-preview`
layers, each out of the accessibility tree and out of the tab order, so a
binding that renders the stack as a second readable card fails instead of
passing. Every binding reports 8 checks.
