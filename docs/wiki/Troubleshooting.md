# Troubleshooting

Check the command output first. Each entry below names the failure this repository has actually hit.

## `corepack` fails with "Cannot find matching keyid"

You are on Node 20. The workspace requires Node 24 or newer, as declared in `engines`.

```bash
node --version
```

Switch to Node 24 and run `corepack enable` again. The repository pins pnpm 12 through `packageManager`.

## `pnpm check:boundaries` fails

A framework import reached a package outside the binding packages. Move the import into `packages/element`, `packages/react`, `packages/react-native`, `packages/vue` or `packages/svelte`, or keep the shared code framework-neutral. The rule is explained in [Architecture for contributors](https://joeyhammoth.github.io/Swipeline/contributing/architecture-for-contributors).

## The WebKit end-to-end suite is skipped

Playwright needs its WebKit browser before the suite can run it.

```bash
pnpm exec playwright install webkit
pnpm e2e:webkit
```

## A docs link check fails on a heading

`pnpm docs:links` resolves the fragment against the ids VitePress emits. A heading such as `## 3. Form factor` becomes `#_3-form-factor`, and a repeated heading gains `-1`. Copy the id from the rendered page instead of guessing.

## An install command from an old guide fails

Nothing is on npm yet, so `npm create swipeline@latest` and `npm install @swipeline/core` fail by design. Run the repository instead: `pnpm install`, `pnpm build`, `pnpm docs:dev`. The [quick start](https://joeyhammoth.github.io/Swipeline/getting-started/quickstart) is the current path.

## The docs site 404s an asset after a deploy

The site is served under `/Swipeline/`, and every asset URL carries that base. When moving to a custom domain, update `SITE_URL`, `base` and the sitemap hostname in `docs/.vitepress/config.ts` together. See [ADR-0009](https://joeyhammoth.github.io/Swipeline/adr/0009-vitepress-github-pages).

## Nothing here matches

Search the [documentation site](https://joeyhammoth.github.io/Swipeline/) for the error text, then ask in [Discussions](https://github.com/JoeyHammoth/Swipeline/discussions) with the command, the output and your Node version.
