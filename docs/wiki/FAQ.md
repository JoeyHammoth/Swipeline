# FAQ

One-sentence answer first, then the canonical page.

## Is Swipeline published to npm?

No. The 31 workspace packages build at `0.4.1` from this repository, but none is in a registry yet. The [first publish runbook](https://joeyhammoth.github.io/Swipeline/operations/first-publish) lists what changes that.

## Do I need a server to use it?

No. Tier 1 keeps cards, events and profiles on the device. The server is optional and adds multi-device sync, shared decks, webhooks and server-side ranking. Compare the tiers in [Choose your tier](https://joeyhammoth.github.io/Swipeline/getting-started/choose-your-tier).

## Which frameworks are supported?

The engine is headless and the reference binding is a Web Component. First-party bindings also cover React, React Native, Vue and Svelte. The [binding contract](https://joeyhammoth.github.io/Swipeline/guides/write-a-binding) is how another framework joins them.

## Where does my data go?

With the default stores, it stays on the device: no Swipeline servers and no telemetry. Export and erase are part of the API. Read [Local-first and privacy](https://joeyhammoth.github.io/Swipeline/concepts/local-first-and-privacy).

## Can I use my own data source?

Yes. Most REST and JSON APIs work through a declarative `http-json` mapping. Anything else needs a typed `SourceAdapter`. Start with [Write an adapter](https://joeyhammoth.github.io/Swipeline/guides/write-an-adapter).

## How is ranking tested?

A synthetic-user benchmark runs in CI. A ranking change lands with a measured result, not a claim. The method and the current numbers are in [Benchmarks](https://joeyhammoth.github.io/Swipeline/benchmarks).

## Where do I ask a question or report a bug?

Usage questions and design discussion go to [Discussions](https://github.com/JoeyHammoth/Swipeline/discussions). Reproducible bugs go to [Issues](https://github.com/JoeyHammoth/Swipeline/issues). Report a vulnerability privately through [Security](Security).
