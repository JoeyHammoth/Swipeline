import { createArxivAdapter } from '@swipeline/adapter-arxiv'
import { type Card, safeParseCard } from '@swipeline/core'

/**
 * The list both paper pages share: a query, an optional category, and a page of
 * results you can walk with the route's `nextCursor`. `/cards` and
 * `/deck/arxiv/next` answer the same shape, so only the URL builder differs.
 */
export interface PapersPageState {
  query: string
  cursor?: string
  category: string
}

export interface PapersListOptions {
  form: HTMLFormElement
  input: HTMLInputElement
  status: HTMLElement
  results: HTMLUListElement
  more: HTMLButtonElement
  category?: HTMLSelectElement
  pageUrl: (state: PapersPageState) => URL
}

/**
 * Fills the picker from the values the adapter publishes, grouped by archive, so
 * the page cannot offer a category the route would refuse. An archive with
 * subcategories is a group whose first entry is the whole archive.
 */
function fillCategories(picker: HTMLSelectElement): void {
  const values = createArxivAdapter().capabilities.filterValues?.category ?? []
  const option = (value: string, text: string): HTMLOptionElement => {
    const element = document.createElement('option')
    element.value = value
    element.textContent = text
    return element
  }
  picker.replaceChildren(option('', 'All categories'))
  for (const archive of values.filter((value) => !value.includes('.'))) {
    const group = document.createElement('optgroup')
    group.label = archive
    group.append(option(archive, `all of ${archive}`))
    for (const subject of values) {
      if (subject.startsWith(`${archive}.`)) group.append(option(subject, subject))
    }
    picker.append(group)
  }
}

export function requiredElement<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`The page is missing #${id}`)
  return node as T
}

function papers(count: number): string {
  return `${count} paper${count === 1 ? '' : 's'}`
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

export function mountPapersList(options: PapersListOptions): void {
  const { form, input, status, results, more, category: picker, pageUrl } = options
  if (picker) fillCategories(picker)
  let query = ''
  let category = picker?.value ?? ''
  let cursor: string | undefined
  let exhausted = false
  let failed = false
  let loading = false

  function describe(): void {
    const scope = category === '' ? '' : ` in ${category}`
    if (loading) {
      status.textContent = 'Loading papers…'
      return
    }
    const count = results.childElementCount
    if (count === 0) {
      status.textContent =
        query === '' ? `No papers to show${scope}.` : `No papers found for “${query}”${scope}.`
      return
    }
    status.textContent =
      query === '' ? `Latest ${papers(count)}${scope}.` : `${papers(count)} for “${query}”${scope}.`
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
      failed = false
      results.replaceChildren()
    }
    describe()

    const url = pageUrl({
      query,
      category,
      ...(cursor === undefined ? {} : { cursor }),
    })

    try {
      const response = await fetch(url)
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as { error?: string }
        throw new Error(detail.error ?? `the route answered ${response.status}`)
      }
      const body = (await response.json()) as { cards?: unknown[]; nextCursor?: string }
      for (const raw of Array.isArray(body.cards) ? body.cards : []) {
        const parsed = safeParseCard(raw)
        if (parsed.success) results.append(itemFor(parsed.data))
      }
      cursor = body.nextCursor
      exhausted = cursor === undefined
    } catch (cause) {
      // A failed page leaves nothing to page from, so More stays disabled until
      // the next search or category; the route's own message is what a person
      // needs to see here (a 400 names the values it accepts).
      failed = true
      status.textContent = `Could not load papers: ${cause instanceof Error ? cause.message : String(cause)}`
      return
    } finally {
      loading = false
      results.removeAttribute('aria-busy')
      more.disabled = exhausted || failed
    }
    describe()
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    query = input.value.trim()
    void load(true)
  })

  picker?.addEventListener('change', () => {
    // A category change keeps the text already in the field, so picking a
    // category beside a typed query is one action rather than two.
    category = picker.value
    query = input.value.trim()
    void load(true)
  })

  more.addEventListener('click', () => {
    void load(false)
  })

  void load(true)
}
