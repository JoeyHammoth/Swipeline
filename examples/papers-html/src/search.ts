import { type Card, safeParseCard } from '@swipeline/core'
import './app.css'

/**
 * A second page in the papers example, for the two things a deck cannot show on
 * its own: a query and a page of results you can walk. Both go through `/cards`,
 * the route `@swipeline/server` mounts in `vite.config.ts` — `?query=` narrows
 * the source and `?cursor=` asks for the page after the one on screen.
 */
function required<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`The search page is missing #${id}`)
  return node as T
}

const form = required<HTMLFormElement>('search')
const input = required<HTMLInputElement>('paper-query')
const status = required<HTMLParagraphElement>('status')
const results = required<HTMLUListElement>('results')
const more = required<HTMLButtonElement>('more')

let query = ''
let cursor: string | undefined
let exhausted = false
let loading = false

function papers(count: number): string {
  return `${count} paper${count === 1 ? '' : 's'}`
}

function describe(): void {
  if (loading) {
    status.textContent = 'Loading papers…'
    return
  }
  const count = results.childElementCount
  if (count === 0) {
    status.textContent = query === '' ? 'No papers to show.' : `No papers found for “${query}”.`
    return
  }
  status.textContent =
    query === '' ? `Latest ${papers(count)}.` : `${papers(count)} for “${query}”.`
}

function itemFor(card: Card): HTMLLIElement {
  const item = document.createElement('li')
  if (card.url) {
    const link = document.createElement('a')
    link.href = card.url
    link.target = '_blank'
    link.rel = 'noreferrer noopener'
    link.textContent = card.title
    item.append(link)
  } else {
    item.append(document.createTextNode(card.title))
  }
  if (card.subtitle) {
    const authors = document.createElement('p')
    authors.textContent = card.subtitle
    item.append(authors)
  }
  return item
}

/** One page from the route; `reset` drops the previous results and the cursor. */
async function load(reset: boolean): Promise<void> {
  if (loading) return
  loading = true
  more.disabled = true
  results.setAttribute('aria-busy', 'true')
  if (reset) {
    cursor = undefined
    exhausted = false
    results.replaceChildren()
  }
  describe()

  const url = new URL('/cards', location.origin)
  if (query !== '') url.searchParams.set('query', query)
  if (cursor !== undefined) url.searchParams.set('cursor', cursor)

  try {
    const response = await fetch(url)
    if (!response.ok) {
      const detail = (await response.json().catch(() => ({}))) as { error?: string }
      throw new Error(detail.error ?? `the cards route answered ${response.status}`)
    }
    const body = (await response.json()) as { cards?: unknown[]; nextCursor?: string }
    for (const raw of Array.isArray(body.cards) ? body.cards : []) {
      const parsed = safeParseCard(raw)
      if (parsed.success) results.append(itemFor(parsed.data))
    }
    cursor = body.nextCursor
    exhausted = cursor === undefined
  } catch (cause) {
    status.textContent = `Could not load papers: ${cause instanceof Error ? cause.message : String(cause)}`
    return
  } finally {
    loading = false
    results.removeAttribute('aria-busy')
    more.disabled = exhausted
  }
  describe()
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  query = input.value.trim()
  void load(true)
})

more.addEventListener('click', () => {
  void load(false)
})

void load(true)
