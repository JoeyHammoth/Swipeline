# Adapters

An adapter maps one source to `Card`s. Three ways to define one:

1. **Declarative mapping** (`http-json`): URL template, pagination, field map and attribution. Serializable, so it can live in a shareable manifest.
2. **Adapter package**: `@swipeline/adapter-<name>`, typed, fixture-tested, listed in `registry/adapters.json`.
3. **Custom implementation** of `SourceAdapter` for databases, GraphQL or files.

## First-party set

arXiv, Open Library, TheMealDB and TMDB, plus Hacker News through the Algolia search API, Project Gutenberg through Gutendex, MusicBrainz releases, and Open Brewery DB breweries, cideries and brewpubs. Each was chosen for documented terms and clear attribution requirements. The generated catalogue at <https://joeyhammoth.github.io/Swipeline/adapters/> is the list of record; `registry/adapters.json` generates it.

A community adapter is listed on the same terms, with one addition: a `conformance: "passing"` entry needs a `conformanceEvidence` link to a run anyone can open.

## Write one

Read [Write a source adapter](https://joeyhammoth.github.io/Swipeline/guides/write-an-adapter). It covers the interface, fixture tests, pagination, attribution, rate limits and the conformance suite.
