import { defineConfig } from 'vitepress'

// Project Pages URL until the organisation transfer: https://joeyhammoth.github.io/Swipeline/
// `base` must keep that trailing slash or every asset 404s. Update SITE_URL, base
// and the sitemap hostname together when moving to a custom domain or org-level Pages.
//
// `DOCS_BASE` lets the archive build in `scripts/docs-archive.mjs` emit the same
// site under `/v0/` without a second config; `DOCS_ARCHIVE_LABEL` marks that
// build as archived and adds the banner. See ADR-0016.
const BASE = process.env.DOCS_BASE ?? '/Swipeline/'
const SITE_URL = 'https://joeyhammoth.github.io/Swipeline/'
const ARCHIVE_LABEL = process.env.DOCS_ARCHIVE_LABEL
const ARCHIVE_LINK = process.env.DOCS_ARCHIVE_LINK
// An archive build's base is `<site>/v0/`. The banner has to lead out of the
// archive to the current docs, so the archive segment is stripped off again.
const SITE_ROOT = BASE.replace(/v0\/$/, '')

export default defineConfig({
  lang: 'en-US',
  title: 'Swipeline',
  description:
    'Swipe-first discovery toolkit: connect any source, get a ranked deck, keep a portable history.',
  base: BASE,
  cleanUrls: true,
  // `docs/wiki/` is the source for the GitHub wiki, published by wiki-sync.yml.
  // Its pages carry absolute links to the wiki repository and are not part of
  // this site.
  srcExclude: ['wiki/**'],
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}brand/logo.svg` }],
    ['meta', { name: 'theme-color', content: '#0f1020' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:image', content: `${SITE_URL}brand/social-preview.png` }],
    ['meta', { property: 'og:image:type', content: 'image/png' }],
    ['meta', { property: 'og:image:width', content: '1280' }],
    ['meta', { property: 'og:image:height', content: '640' }],
    ['meta', { property: 'og:image:alt', content: 'Swipeline — from any source to a ranked deck' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: `${SITE_URL}brand/social-preview.png` }],
  ],

  themeConfig: {
    logo: { src: '/brand/logo.svg', alt: 'Swipeline' },
    siteTitle: 'Swipeline',

    nav: [
      { text: 'Guide', link: '/getting-started/quickstart' },
      { text: 'Concepts', link: '/concepts/architecture' },
      { text: 'Reference', link: '/reference/config' },
      { text: 'Adapters', link: '/adapters/' },
      { text: 'Playground', link: '/playground' },
      { text: 'Roadmap', link: '/roadmap' },
      ...(ARCHIVE_LABEL
        ? [{ text: `Archived ${ARCHIVE_LABEL}`, link: '/' }]
        : ARCHIVE_LINK
          ? [
              {
                text: 'Older versions',
                link: `/${ARCHIVE_LINK}/`,
                // The archive is a separate build, not a page of this one. VitePress's
                // router handles any same-origin link that has no `target`, fetches a
                // page neither build contains, and renders its 404 in place; a `target`
                // makes the click a normal navigation instead.
                target: '_self',
              },
            ]
          : []),
      {
        text: 'Project',
        items: [
          { text: 'Contributing', link: '/contributing/' },
          { text: 'Design & decisions', link: '/decisions/open-questions' },
          { text: 'Architecture contracts', link: '/architecture/contracts' },
          { text: 'Benchmarks', link: '/benchmarks' },
          { text: 'Landscape', link: '/landscape' },
          { text: 'Changelog', link: '/changelog' },
        ],
      },
    ],

    sidebar: [
      {
        text: 'Getting started',
        items: [
          { text: 'Quickstart', link: '/getting-started/quickstart' },
          { text: 'Add to an existing app', link: '/getting-started/add-to-existing-app' },
          { text: 'Choose your tier', link: '/getting-started/choose-your-tier' },
        ],
      },
      {
        text: 'Concepts',
        items: [
          { text: 'Architecture', link: '/concepts/architecture' },
          { text: 'Cards and adapters', link: '/concepts/cards-and-adapters' },
          { text: 'Events, profiles and history', link: '/concepts/events-and-profiles' },
          { text: 'Ranking', link: '/concepts/ranking' },
          { text: 'Local-first and privacy', link: '/concepts/local-first-and-privacy' },
        ],
      },
      {
        text: 'Guides',
        items: [
          { text: 'Write a source adapter', link: '/guides/write-an-adapter' },
          { text: 'Custom card templates', link: '/guides/custom-card-template' },
          { text: 'Write a rank stage', link: '/guides/write-a-rank-stage' },
          { text: 'Write a store', link: '/guides/write-a-store' },
          { text: 'Embeddings', link: '/guides/embeddings' },
          { text: 'Write a UI binding', link: '/guides/write-a-binding' },
          { text: 'React Native', link: '/guides/react-native' },
          { text: 'Self-host the server', link: '/guides/self-host-the-server' },
          { text: 'Serve cards from the server', link: '/guides/serve-cards' },
          { text: 'Server rendering', link: '/guides/server-rendering' },
          { text: 'Export and import history', link: '/guides/export-and-import' },
          { text: 'Upgrading', link: '/guides/upgrading' },
          { text: 'Accessibility', link: '/guides/accessibility' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Deck configuration', link: '/reference/config' },
          { text: 'CLI', link: '/reference/cli' },
          { text: 'Schemas', link: '/reference/schemas' },
          { text: 'Theming', link: '/reference/theming' },
          { text: 'Strings and locales', link: '/reference/i18n' },
          { text: 'API reference', link: '/reference/api' },
          { text: 'API surface and promises', link: '/reference/api-surface' },
          { text: 'Stability and deprecation', link: '/reference/stability' },
          { text: 'Binding status', link: '/reference/binding-status' },
          { text: 'Accessibility audit', link: '/reference/a11y-audit' },
          { text: 'Screen-reader script', link: '/reference/a11y-manual-script' },
          { text: 'Contracts', link: '/architecture/contracts' },
        ],
      },
      {
        text: 'Project',
        items: [
          { text: 'Adapters catalog', link: '/adapters/' },
          { text: 'Recipes', link: '/recipes/' },
          { text: 'Playground', link: '/playground' },
          { text: 'Live deck', link: '/live-deck' },
          { text: 'Benchmarks', link: '/benchmarks' },
          { text: 'Landscape', link: '/landscape' },
          { text: 'Roadmap', link: '/roadmap' },
          { text: 'Organisation transfer', link: '/operations/org-transfer' },
          { text: 'First publish', link: '/operations/first-publish' },
          { text: 'Security review', link: '/operations/security-review' },
          { text: 'Upstream VitePress PR', link: '/operations/upstream-vitepress-pr' },
          { text: 'Changelog', link: '/changelog' },
        ],
      },
      {
        text: 'Contributing',
        collapsed: false,
        items: [
          { text: 'How to contribute', link: '/contributing/' },
          {
            text: 'Architecture for contributors',
            link: '/contributing/architecture-for-contributors',
          },
          { text: 'RFCs', link: '/contributing/rfcs' },
          { text: 'ADRs', link: '/adr/' },
          { text: 'Open questions and decisions', link: '/decisions/open-questions' },
          { text: 'M0 verification research', link: '/research/2026-11-m0-verification' },
          {
            text: 'Design & implementation plan',
            link: '/swipeline-design-and-implementation-plan',
          },
        ],
      },
    ],

    socialLinks: [{ icon: 'github', link: 'https://github.com/JoeyHammoth/Swipeline' }],

    search: { provider: 'local' },

    editLink: {
      pattern: 'https://github.com/JoeyHammoth/Swipeline/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },

    outline: { level: [2, 3] },

    footer: {
      message: 'Code Apache-2.0 · Docs prose CC BY 4.0',
      copyright: '© 2026 Swipeline contributors',
    },
  },

  // The archive build prepends one note to every page, so a reader who lands
  // there from a search result knows it is frozen. Links stay inside the
  // archive except the one that leads back to the current docs.
  markdown: {
    // The default palette paints code with one theme in both modes, and several
    // of its token colours are below the 4.5:1 axe requires on the code block
    // background. The high-contrast variants are the same two themes tuned for
    // WCAG AA, so the site keeps its look and the audit passes.
    theme: { light: 'github-light-high-contrast', dark: 'github-dark-high-contrast' },
    config: (md) => {
      if (!ARCHIVE_LABEL) return
      md.core.ruler.push('archive-banner', (state) => {
        const token = new state.Token('html_block', '', 0)
        // `target="_top"` is what keeps VitePress's client router from
        // intercepting this link: it intercepts every same-origin link that looks
        // like a page, and inside the archive app the current docs are not one.
        token.content = `<div class="version-banner" role="note">Archived docs for <strong>${ARCHIVE_LABEL}</strong>. <a href="${SITE_ROOT}" target="_top">Read the current docs</a>.</div>\n`
        state.tokens.unshift(token)
        return true
      })
    },
  },

  sitemap: { hostname: SITE_URL },
})
