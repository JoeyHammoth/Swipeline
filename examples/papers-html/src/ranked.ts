import { mountPapersList, requiredElement } from './papers-list'
import './app.css'

/**
 * The same list, ranked: `/deck/arxiv/next` runs the default pipeline over the
 * adapter's pages for one actor, drops the cards that actor swiped, and answers
 * with its own `nextCursor` — so More results continues the ranked deck rather
 * than starting it over.
 */
mountPapersList({
  form: requiredElement<HTMLFormElement>('search'),
  input: requiredElement<HTMLInputElement>('paper-query'),
  category: requiredElement<HTMLSelectElement>('paper-category'),
  status: requiredElement<HTMLParagraphElement>('status'),
  results: requiredElement<HTMLUListElement>('results'),
  more: requiredElement<HTMLButtonElement>('more'),
  pageUrl: ({ query, cursor, category }) => {
    const url = new URL('/deck/arxiv/next', location.origin)
    url.searchParams.set('actor', 'papers-search')
    url.searchParams.set('limit', '10')
    if (query !== '') url.searchParams.set('query', query)
    if (cursor !== undefined) url.searchParams.set('cursor', cursor)
    if (category !== '') url.searchParams.set('filters', JSON.stringify({ category }))
    return url
  },
})
