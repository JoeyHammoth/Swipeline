import { type CardRenderContext, type CardTemplate, cardView, stackedCards } from '@swipeline/cards'
import type { Card, DeckSnapshot, DeckStore, SwipeAction } from '@swipeline/core'
import {
  actionButtons,
  createGestureController,
  type GestureController,
  keyIntent,
  type SwipeDirection,
} from '@swipeline/gestures'
import { createTranslator, formatNumber, type Messages, type Translator } from '@swipeline/i18n'
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'

/** Subscribes a component to the engine's snapshot; SSR uses the stable server snapshot. */
export function useDeck(store: DeckStore): DeckSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot)
}

/**
 * One layer of the deck. Depth decides the element, the test id and the part a
 * stylesheet hooks: the top card is the article the gesture controller owns, and
 * everything behind it is inert decoration.
 */
function DeckLayer({
  depth,
  attachCard,
  children,
}: {
  depth: number
  attachCard?: ((node: HTMLElement | null) => void) | undefined
  children: ReactNode
}) {
  // The depth every layer carries, so CSS can style past the two stack tokens.
  const style = { '--swl-depth': String(depth) } as CSSProperties
  if (depth === 0) {
    return (
      <article
        ref={attachCard}
        className="swl-card"
        data-depth={depth}
        data-testid="swl-current-card"
        style={style}
      >
        {children}
      </article>
    )
  }
  return (
    <div
      className="swl-preview"
      aria-hidden="true"
      // `inert` keeps a custom card's links and buttons out of the tab order;
      // aria-hidden alone still lets them take focus.
      inert
      data-depth={depth}
      data-testid="swl-preview-card"
      style={style}
    >
      {children}
    </div>
  )
}

export interface SwipeDeckProps {
  store: DeckStore
  /** Accessible name for the deck region. Defaults to the translated "Swipe deck". */
  label?: string
  className?: string
  /** Per-direction action overrides; buttons and keys both follow this map. */
  actions?: Partial<Record<SwipeDirection, SwipeAction>>
  /**
   * Custom card rendering. The context says which layer this is, so one renderer
   * can draw the top card and the ones behind it.
   */
  renderCard?: (card: Card, context: CardRenderContext) => ReactNode
  /**
   * Cards rendered behind the current one. `0` draws the current card alone;
   * the default of `1` gives the deck a visible next card.
   */
  stack?: number
  /** Shown when the deck is exhausted. */
  renderEmpty?: () => ReactNode
  /** Built-in card template used when `renderCard` is absent. */
  template?: CardTemplate
  /** Partial catalog; anything it omits falls back to English. */
  messages?: Messages
  /** BCP 47 tag used for number formatting in the `facts` template. */
  locale?: string
  /** Disable transform output for the drag layer. */
  reducedMotion?: boolean
}

export function SwipeDeck({
  store,
  label,
  className,
  actions,
  renderCard,
  stack = 1,
  renderEmpty,
  template = 'media',
  messages,
  locale,
  reducedMotion = false,
}: SwipeDeckProps) {
  const snapshot = useDeck(store)
  const containerRef = useRef<HTMLDivElement>(null)
  const controllerRef = useRef<GestureController | undefined>(undefined)
  const lastPosition = useRef(snapshot.position)
  const current = snapshot.cards[0]
  const layers = stackedCards(snapshot.cards, stack)
  const t = useMemo(
    () => createTranslator(messages ?? {}, locale === undefined ? {} : { locale }),
    [messages, locale],
  )

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    // A composite deck needs one programmatic focus target. Set it imperatively:
    // a static tabIndex on a non-interactive element is flagged by the a11y
    // linter, while the runtime behaviour here is deliberate.
    element.tabIndex = 0
    return () => element.removeAttribute('tabindex')
  }, [])

  // A callback ref, not an effect with an existence dependency: the card mounts
  // with the first snapshot, so React attaches it exactly then, and detaches it
  // on unmount or when the action map changes.
  //
  // The gesture surface is the card, not the deck: a drag must not start on a
  // button, and the transform variables land where a stamp overlay can read
  // them, on `.swl-card`, the same place the Web Component writes them.
  const attachCard = useCallback(
    (node: HTMLElement | null) => {
      controllerRef.current?.destroy()
      controllerRef.current = undefined
      if (!node) return
      controllerRef.current = createGestureController({
        element: node,
        reducedMotion,
        ...(actions ? { actions } : {}),
        onIntent: (intent) => {
          if (intent.kind !== 'commit') return
          const card = store.getSnapshot().cards[0]
          if (!card) return
          store.dispatch({ type: 'swipe', action: intent.action, cardId: card.id })
        },
      })
    },
    [store, actions, reducedMotion],
  )

  // Keep focus on the deck, never inside the card body, and only after a swipe.
  useEffect(() => {
    if (snapshot.position === lastPosition.current) return
    lastPosition.current = snapshot.position
    containerRef.current?.focus()
  }, [snapshot.position])

  const commit = (action: SwipeAction): void => {
    const card = store.getSnapshot().cards[0]
    if (card) store.dispatch({ type: 'swipe', action, cardId: card.id })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const intent = keyIntent(event.key, actions ? { actions } : {})
    if (!intent) return
    event.preventDefault()
    if (intent.kind === 'undo') store.dispatch({ type: 'undo' })
    else commit(intent.action)
  }

  const busy = snapshot.state === 'loading' || snapshot.state === 'committing'
  const empty = snapshot.cards.length === 0

  return (
    <div
      ref={containerRef}
      className={className}
      role="application"
      aria-label={label ?? t.t('deck.label')}
      aria-busy={busy}
      onKeyDown={onKeyDown}
      data-state={snapshot.state}
    >
      <p className="swl-live" aria-live="polite" aria-atomic="true">
        {current
          ? t.t('deck.announce', { title: current.title, position: snapshot.position + 1 })
          : ''}
      </p>

      {snapshot.state === 'error' ? (
        <div role="alert">
          <p>{snapshot.lastError?.message ?? t.t('error.load')}</p>
          {snapshot.lastError?.retryable ? (
            <button type="button" onClick={() => store.dispatch({ type: 'retry' })}>
              {t.t('deck.retry')}
            </button>
          ) : null}
        </div>
      ) : null}

      {snapshot.state === 'offline' ? (
        <div role="status">
          <p>{t.t('deck.offline')}</p>
          <button
            type="button"
            onClick={() => store.dispatch({ type: 'setOffline', offline: false })}
          >
            {t.t('deck.reconnect')}
          </button>
        </div>
      ) : null}

      {busy && empty ? <p role="status">{t.t('deck.loading')}</p> : null}

      {!busy && empty && snapshot.state !== 'error' && snapshot.state !== 'offline'
        ? (renderEmpty?.() ?? <p role="status">{t.t('deck.empty')}</p>)
        : null}

      {layers.length > 0 ? (
        <div
          className="swl-stage"
          style={{ '--swl-behind': String(layers.length - 1) } as CSSProperties}
        >
          {layers.map(({ card, depth }) => {
            const context: CardRenderContext = { depth, isCurrent: depth === 0 }
            return (
              <DeckLayer
                key={card.id}
                depth={depth}
                attachCard={context.isCurrent ? attachCard : undefined}
              >
                {renderCard ? (
                  renderCard(card, context)
                ) : (
                  <DefaultCard card={card} template={template} t={t} />
                )}
              </DeckLayer>
            )
          })}
        </div>
      ) : null}

      <div className="swl-actions">
        {actionButtons(actions ? { actions } : {}).map((button) => {
          const text = t.t(`actions.${button.action}`)
          return (
            <button
              key={button.direction}
              type="button"
              onClick={() => commit(button.action)}
              disabled={current === undefined}
              aria-label={
                text === button.label
                  ? button.ariaLabel
                  : `${text} (${button.shortcut.replace('Arrow', '')})`
              }
              data-action={button.action}
            >
              {text}
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => store.dispatch({ type: 'undo' })}
          disabled={!snapshot.canUndo}
          aria-label={t.t('deck.undoAria')}
        >
          {t.t('deck.undo')}
        </button>
      </div>
    </div>
  )
}

function DefaultCard({ card, template, t }: { card: Card; template: CardTemplate; t: Translator }) {
  const view = cardView(card, template)
  const cover = view.media?.[0]
  return (
    <>
      {cover && cover.kind === 'image' ? (
        <img src={cover.url} alt={cover.alt ?? ''} loading="lazy" />
      ) : null}
      <h2 className="swl-card__title">{view.title}</h2>
      {view.subtitle ? <p className="swl-card__subtitle">{view.subtitle}</p> : null}
      {view.facts && view.facts.length > 0 ? (
        <dl className="swl-card__facts" aria-label={t.t('deck.facts')}>
          {view.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>
                {typeof fact.value === 'number' ? formatNumber(fact.value, t.locale) : fact.value}
                {fact.unit ? ` ${fact.unit}` : ''}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {view.body ? <p className="swl-card__body">{view.body}</p> : null}
      {view.tags && view.tags.length > 0 ? (
        <ul className="swl-card__tags" aria-label={t.t('deck.tags')}>
          {view.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      ) : null}
      {card.attribution ? (
        <p className="swl-card__attribution">
          {card.attribution.url ? (
            <a href={card.attribution.url} target="_blank" rel="noreferrer noopener">
              {card.attribution.text}
            </a>
          ) : (
            card.attribution.text
          )}
        </p>
      ) : null}
    </>
  )
}
