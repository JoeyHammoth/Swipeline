---
"@swipeline/adapter-openbrewerydb": minor
---

New `@swipeline/adapter-openbrewerydb`: Open Brewery DB breweries, cideries and brewpubs as cards, with name, brewery type, joined address, location and type facts, lower-cased tags, and a website link when one exists. Pages by page number and leaves `nextCursor` undefined when a page is short, so an empty page ends the walk; search switches to the search endpoint and the `by_type`, `by_city`, `by_country` and `by_state` filters are declared and forwarded. No key; attribution is required under the dataset's MIT license, and the README points bulk reads at the dataset download.
