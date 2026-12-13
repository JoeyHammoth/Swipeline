export interface BindingHandle {
  root: HTMLElement
  /** Resolves after pending engine work has rendered. */
  settle(): Promise<void>
  destroy(): void
}

export interface BindingFixture {
  name: string
  mount(): Promise<BindingHandle>
}

export interface BindingConformanceOptions {
  /** Title the fixture's first card must render. */
  firstTitle: string
  /** Title shown after one like, when the fixture has a second card. */
  secondTitle?: string
  /**
   * Cards the fixture draws behind the current one, as `.swl-preview` layers.
   * Defaults to 0, so a binding that does not stack passes unchanged.
   */
  backingLayers?: number
}

export interface BindingReport {
  binding: string
  checks: number
}

export class BindingConformanceError extends Error {
  readonly failures: readonly string[]

  constructor(binding: string, failures: readonly string[]) {
    super(`Binding "${binding}" failed conformance:\n- ${failures.join('\n- ')}`)
    this.name = 'BindingConformanceError'
    this.failures = failures
  }
}

async function tick(): Promise<void> {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function textOf(root: HTMLElement): string {
  // Shadow roots are part of the binding's rendered surface.
  const shadow = root.shadowRoot?.textContent ?? ''
  return `${root.textContent ?? ''} ${shadow}`.replace(/\s+/g, ' ').trim()
}

/**
 * What `inert` would take out of the tab order: links, form controls and
 * anything given a non-negative `tabindex`.
 */
function tabbable(layer: HTMLElement): Element[] {
  return [...layer.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter(
    (node) => (node as HTMLElement).tabIndex >= 0,
  )
}

function press(root: HTMLElement, key: string): void {
  const target = root.shadowRoot?.activeElement ?? root
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))
}

/**
 * The checks every binding must pass: render from a snapshot, a button per
 * action, keyboard and undo, a polite live region, decoration-only layers behind
 * the card, and clean teardown. The fixture owns mounting; this suite owns the
 * assertions, so React, the Web Component and future bindings run the same
 * expectations.
 */
export async function assertBindingConformance(
  fixture: BindingFixture,
  options: BindingConformanceOptions,
): Promise<BindingReport> {
  const failures: string[] = []
  let checks = 0
  let handle: BindingHandle | undefined

  try {
    handle = await fixture.mount()
    await handle.settle()
    await tick()
    checks += 1
    if (!textOf(handle.root).includes(options.firstTitle)) {
      failures.push(`did not render the first card title "${options.firstTitle}"`)
    }

    const searchRoot = handle.root.shadowRoot ?? handle.root
    checks += 1
    const controls = searchRoot.querySelectorAll('[data-action]')
    if (controls.length < 4) {
      failures.push(`rendered ${controls.length} action controls, expected at least 4`)
    }

    checks += 1
    if (!searchRoot.querySelector('[aria-live="polite"]')) {
      failures.push('has no polite live region')
    }

    // A layer behind the current card is drawn, not read: a screen reader must
    // not announce two cards, and Tab must not land on a card that a swipe does
    // not act on. `aria-hidden` hides a layer, `inert` also takes its links and
    // buttons out of the tab order, and a layer with neither fails both.
    checks += 1
    const layers = searchRoot.querySelectorAll<HTMLElement>('.swl-preview')
    const wanted = options.backingLayers ?? 0
    if (layers.length < wanted) {
      failures.push(`drew ${layers.length} layers behind the card, expected ${wanted}`)
    }
    for (const layer of layers) {
      const inert = layer.hasAttribute('inert') || (layer as { inert?: boolean }).inert === true
      if (!inert && layer.getAttribute('aria-hidden') !== 'true') {
        failures.push('a layer behind the card is still in the accessibility tree')
      }
      if (!inert && tabbable(layer).length > 0) {
        failures.push('a layer behind the card can still take focus')
      }
    }

    checks += 1
    const before = textOf(handle.root)
    press(handle.root, 'ArrowRight')
    await handle.settle()
    await tick()
    if (textOf(handle.root) === before) {
      failures.push('ArrowRight did not advance the deck')
    }
    if (options.secondTitle && !textOf(handle.root).includes(options.secondTitle)) {
      failures.push(`ArrowRight did not render the second card "${options.secondTitle}"`)
    }

    checks += 1
    press(handle.root, 'u')
    await handle.settle()
    await tick()
    if (options.secondTitle && !textOf(handle.root).includes(options.firstTitle)) {
      failures.push('undo did not restore the first card')
    }

    checks += 1
    if (!(handle.root instanceof HTMLElement)) {
      failures.push('root is not an HTMLElement')
    }
  } catch (cause) {
    failures.push(`threw: ${cause instanceof Error ? cause.message : String(cause)}`)
  } finally {
    try {
      handle?.destroy()
      checks += 1
      if (handle?.root.isConnected) failures.push('destroy left the root attached to the document')
    } catch (cause) {
      failures.push(`destroy threw: ${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }

  if (failures.length > 0) throw new BindingConformanceError(fixture.name, failures)
  return { binding: fixture.name, checks }
}
