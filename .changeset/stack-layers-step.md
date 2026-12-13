---
"@swipeline/react": patch
"@swipeline/element": patch
"@swipeline/react-native": patch
---

The cards behind the current one step down by `--swl-stack-offset` and taper in
width instead of scaling their height. A vertical scale cancelled the drop — on a
192 px card the shrink was 7.7 px against a 10 px offset — so three layers landed
within two pixels of each other and read as one edge. The preview also takes the
card's height rather than the stage's, so it no longer covers the layers below it.
