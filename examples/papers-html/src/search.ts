import { mountPapersList, requiredElement } from './papers-list'
import './app.css'

/**
 * A search over `/cards`, the route `@swipeline/server` mounts in
 * `vite.config.ts`: `?query=` narrows the source, `?filters=` picks an arXiv
 * category, and More results follows `?cursor=`.
 */
mountPapersList({
  form: requiredElement<HTMLFormElement>('search'),
  input: requiredElement<HTMLInputElement>('paper-query'),
  category: requiredElement<HTMLSelectElement>('paper-category'),
  status: requiredElement<HTMLParagraphElement>('status'),
  results: requiredElement<HTMLUListElement>('results'),
  more: requiredElement<HTMLButtonElement>('more'),
  pageUrl: ({ query, cursor, category }) => {
    const url = new URL('/cards', location.origin)
    if (query !== '') url.searchParams.set('query', query)
    if (cursor !== undefined) url.searchParams.set('cursor', cursor)
    if (category !== '') url.searchParams.set('filters', JSON.stringify({ category }))
    return url
  },
})
