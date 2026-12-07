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
 * the page cannot offer a category the route would refuse. An archive is only a
 * heading: arXiv answers `cat:cs` with nothing, so it is not an option.
 */
function fillCategories(picker: HTMLSelectElement): void {
  const values = createArxivAdapter().capabilities.filterValues?.category ?? []
  const option = (value: string, text: string): HTMLOptionElement => {
    const element = document.createElement('option')
    element.value = value
    element.textContent = text
    return element
  }
  const groups = new Map<string, string[]>()
  for (const value of values) {
    const dot = value.indexOf('.')
    const archive = dot === -1 ? value : value.slice(0, dot)
    const subjects = groups.get(archive) ?? []
    subjects.push(value)
    groups.set(archive, subjects)
  }
  picker.replaceChildren(option('', 'All categories'))
  for (const [archive, subjects] of groups) {
    const group = document.createElement('optgroup')
    group.label = archive
    for (const subject of subjects) group.append(option(subject, subject))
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
  // A search is worth sharing, so the query and category live in the URL: read
  // them on load, rewrite them when they change. A category the picker does not
  // offer is ignored rather than sent, because the route would only answer 400.
  const requested = new URLSearchParams(location.search)
  const requestedCategory = requested.get('category') ?? ''
  if (picker && [...picker.options].some((option) => option.value === requestedCategory)) {
    picker.value = requestedCategory
  }
  input.value = requested.get('query') ?? ''
  let query = input.value.trim()
  let category = picker?.value ?? ''
  let cursor: string | undefined
  let exhausted = false
  let failed = false
  let loading = false
  let pending = false

  function writeUrl(): void {
    const url = new URL(location.href)
    for (const [name, value] of [
      ['query', query],
      ['category', category],
    ] as const) {
      if (value === '') url.searchParams.delete(name)
      else url.searchParams.set(name, value)
    }
    if (url.href !== location.href) history.pushState(null, '', url)
  }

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
    // A Back or a pick that arrives while a page is in flight is not dropped: it
    // is replayed once this one settles, with whatever the address asked for.
    if (loading) {
      pending = true
      return
    }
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
    } finally {
      loading = false
      results.removeAttribute('aria-busy')
      more.disabled = exhausted || failed
    }
    // A failed page keeps the route's own message on screen, so only a page that
    // loaded is described again.
    if (!failed) describe()
    if (pending) {
      pending = false
      await load(true)
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    query = input.value.trim()
    writeUrl()
    void load(true)
  })

  picker?.addEventListener('change', () => {
    // A category change keeps the text already in the field, so picking a
    // category beside a typed query is one action rather than two.
    category = picker.value
    query = input.value.trim()
    writeUrl()
    void load(true)
  })

  more.addEventListener('click', () => {
    void load(false)
  })

  // Back and Forward walk the filters the reader chose, so the page follows the
  // address rather than keeping whatever it rendered last. It is not written
  // here: the address is already what the reader asked for.
  addEventListener('popstate', () => {
    const params = new URLSearchParams(location.search)
    const previous = params.get('category') ?? ''
    category =
      picker && [...picker.options].some((option) => option.value === previous) ? previous : ''
    if (picker) picker.value = category
    input.value = params.get('query') ?? ''
    query = input.value.trim()
    void load(true)
  })

  void load(true)
}
