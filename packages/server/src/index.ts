import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import {
  type Card,
  compareEvents,
  type EventQuery,
  type EventStore,
  type FetchContext,
  type ItemStore,
  parseSwipeEvent,
  rebuildProfile,
  type SourceAdapter,
  type SwipeAction,
  type SwipeEvent,
} from '@swipeline/core'
import { defaultPipeline, type RankContext, type RankStage } from '@swipeline/rank'
import { createRequestBudget, type RequestBudget, type RequestBudgetOptions } from './budget.js'
import { type CardsCacheOptions, CardsPageCache } from './cards-cache.js'

export type { BudgetDecision, RequestBudget, RequestBudgetOptions } from './budget.js'
export {
  createRequestBudget,
  DEFAULT_BUDGET_CAPACITY,
  DEFAULT_BUDGET_MAX_KEYS,
  DEFAULT_BUDGET_REFILL_PER_SECOND,
} from './budget.js'

/** What `authenticate` may return. `undefined` is internal: no hook configured. */
export type AuthResult = { actor: string } | null

/** One adapter's cards route. A server may take several, each on its own path. */
interface CardsRoute {
  adapter: SourceAdapter
  /**
   * Path to serve on. Defaults to `/cards` for a single route, and
   * `/cards/<adapter id>` when several are given.
   */
  path?: string
  /**
   * Reuse a page for a short while, so a burst of first loads does not spend one
   * source call each. Off by default.
   */
  cache?: CardsCacheOptions
}

export interface ServerOptions {
  /** Append-only log. Pass a durable store in production. */
  events: EventStore
  /** Card cache. Required by `GET /deck/:id/next` and `GET /collections/:id`. */
  items?: ItemStore
  /**
   * Serve normalized cards from one adapter — or several, each on its own path —
   * passing `query` and `cursor` through. A browser cannot read a source that
   * sends no CORS header, and this route keeps the adapter — and any key it
   * holds — in Node.
   */
  cards?: CardsRoute | readonly CardsRoute[]
  /** Ranking pipeline. Defaults to `defaultPipeline()` from `@swipeline/rank`. */
  rank?: RankStage
  /** Injected RNG, so ranking is reproducible in tests. Defaults to `Math.random`. */
  rng?: () => number
  /** Injected clock for the rank context. */
  now?: () => number
  /**
   * Resolve the caller's actor from the request, or `null` to reject with 401.
   * When set, every event in a batch must belong to that actor.
   */
  authenticate?: (request: IncomingMessage) => Promise<AuthResult> | AuthResult
  /** Allowed origins, or `*`. Omit to send no CORS headers at all. */
  cors?: string | readonly string[]
  /** Request body cap in bytes. Defaults to 1 MiB. */
  maxBodyBytes?: number
  /**
   * Per-key request budget, on by default (120 at once, then 2 a second) with
   * `/health` and CORS preflight exempt. Pass `false` when a reverse proxy or
   * the host already limits requests.
   */
  budget?: RequestBudgetOptions | false
  /**
   * Bucket key for the request budget. Defaults to the peer address. A
   * deployment behind a proxy that sets, say, `x-forwarded-for` should read it
   * here — only when the proxy overwrites the header rather than appending.
   */
  budgetKey?: (request: IncomingMessage) => string
  /**
   * Where the startup warning goes. Defaults to `process.stderr`. Tests and
   * embedders pass their own sink so the line lands in their logs.
   */
  warn?: (line: string) => void
  /** Reported by `GET /health`. */
  version?: string
}

export interface RunningServer {
  url: string
  port: number
  close(): Promise<void>
}

export interface SwipelineServer {
  handler(request: IncomingMessage, response: ServerResponse): Promise<void>
  listen(port?: number, host?: string): Promise<RunningServer>
}

const DEFAULT_MAX_BODY = 1024 * 1024
const DEFAULT_DECK_LIMIT = 20
const DEFAULT_CARDS_PATH = '/cards'
/** `localhost`, the IPv6 loopback, and the whole IPv4 loopback block. */
const LOOPBACK_HOST =
  /^(?:localhost|::1|\[::1\]|::ffff:127(?:\.\d{1,3}){3}|127(?:\.\d{1,3}){1,3})$/i
const MAX_DECK_LIMIT = 100
/**
 * Adapter pages one deck request may read. A source that always offers another
 * cursor must not hold the request open, and a walk is a source call per page.
 */
const MAX_DECK_PAGES = 5
const SERVICE = 'swipeline-server'
const COLLECTIONS = new Set(['later'])

class BodyTooLargeError extends Error {
  constructor(limit: number) {
    super(`request body exceeds ${limit} bytes`)
    this.name = 'BodyTooLargeError'
  }
}

/** True for an address that only this machine can reach. */
export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOST.test(host.trim())
}

/** One leading slash and no trailing one, so a route can compare pathnames. */
function normalizeCardsPath(path: string): string {
  return `/${path.trim().replace(/^\/+/, '').replace(/\/+$/, '')}`
}

function messageOf(cause: unknown): string {
  if (cause && typeof cause === 'object' && 'issues' in cause) {
    const issues = (cause as { issues?: { path?: (string | number)[]; message?: string }[] }).issues
    const first = issues?.[0]
    if (first) {
      const path = first.path?.length ? `${first.path.join('.')}: ` : ''
      return `${path}${first.message ?? 'invalid event'}`
    }
  }
  return cause instanceof Error ? cause.message : String(cause)
}

function send(
  response: ServerResponse,
  status: number,
  body: string,
  contentType: string,
  extra: Record<string, string> = {},
): void {
  response.writeHead(status, {
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
    ...extra,
  })
  response.end(body)
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): void {
  send(response, status, JSON.stringify(body), 'application/json; charset=utf-8', extra)
}

function allowedOrigin(
  cors: string | readonly string[] | undefined,
  origin: string | undefined,
): string | undefined {
  if (!cors || !origin) return undefined
  const origins = typeof cors === 'string' ? [cors] : cors
  if (origins.includes('*')) return '*'
  return origins.includes(origin) ? origin : undefined
}

/**
 * Undo is compensating, so the applied history is the event list with each undo
 * removing the event before it. Collections and profiles both read this view.
 */
function appliedEvents(events: readonly SwipeEvent[]): SwipeEvent[] {
  const applied: SwipeEvent[] = []
  for (const event of [...events].sort(compareEvents)) {
    if (event.action === 'undo') {
      applied.pop()
      continue
    }
    applied.push(event)
  }
  return applied
}

async function readJsonBody(request: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    size += buffer.length
    if (size > limit) throw new BodyTooLargeError(limit)
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') throw new SyntaxError('empty body')
  return JSON.parse(text)
}

function methodNotAllowed(
  response: ServerResponse,
  allow: string,
  cors: Record<string, string>,
): void {
  sendJson(response, 405, { error: 'method not allowed' }, { ...cors, allow })
}

/** One served page, which is both the response body and what the cache stores. */
interface CardsPayload {
  cards: Card[]
  nextCursor?: string
}

/** A route's adapter and, when configured, its page cache. */
interface CardsBinding {
  adapter: SourceAdapter
  cache?: CardsPageCache<CardsPayload>
}

/**
 * One path per adapter. A single route keeps `/cards`, so an app that already
 * fetches it keeps working; several take `/cards/<adapter id>` unless a path is
 * given. Two routes on one path is a configuration mistake, so it throws rather
 * than letting whichever comes last answer silently.
 */
function cardsBindings(cards: CardsRoute | readonly CardsRoute[]): Map<string, CardsBinding> {
  const routes: readonly CardsRoute[] = Array.isArray(cards) ? cards : [cards as CardsRoute]
  const bindings = new Map<string, CardsBinding>()
  for (const route of routes) {
    const path = normalizeCardsPath(
      route.path ??
        (routes.length === 1 ? DEFAULT_CARDS_PATH : `${DEFAULT_CARDS_PATH}/${route.adapter.id}`),
    )
    if (bindings.has(path)) {
      throw new TypeError(`two cards routes would answer ${path}; give one of them its own path`)
    }
    bindings.set(path, {
      adapter: route.adapter,
      ...(route.cache === undefined
        ? {}
        : { cache: new CardsPageCache<CardsPayload>(route.cache) }),
    })
  }
  return bindings
}

/** One adapter page, normalized: the shape both the cards route and the cache use. */
async function loadCardsPage(adapter: SourceAdapter, context: FetchContext): Promise<CardsPayload> {
  const page = await adapter.fetch(context)
  const cards = page.items
    .map((row) => adapter.normalize(row))
    .filter((card): card is Card => card !== null)
  return page.nextCursor === undefined ? { cards } : { cards, nextCursor: page.nextCursor }
}

/** The same page, from the route's cache when it has one. */
function cardsPageFor(binding: CardsBinding, context: FetchContext): Promise<CardsPayload> {
  if (binding.cache === undefined) return loadCardsPage(binding.adapter, context)
  const key = [
    context.query ?? '',
    context.cursor ?? '',
    JSON.stringify(context.filters ?? {}),
  ].join('\u0000')
  return binding.cache.get(key, () => loadCardsPage(binding.adapter, context))
}

type FiltersParse = { ok: true; filters?: Record<string, unknown> } | { ok: false; message: string }

/**
 * `?filters=<JSON object>` as the adapter's `FetchContext.filters`. The adapter
 * declares which names it understands, so a typo is a 400 naming the ones it
takes rather than a silently ignored filter. Values stay flat scalars: a nested
 * object is not a filter an adapter can put in a URL.
 */
function filtersFrom(url: URL, adapter: SourceAdapter): FiltersParse {
  const raw = url.searchParams.get('filters')?.trim()
  if (raw === undefined || raw === '') return { ok: true }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, message: 'filters must be a JSON object' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: 'filters must be a JSON object' }
  }

  const declared = adapter.capabilities.filters ?? []
  const filters: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!declared.includes(name)) {
      return {
        ok: false,
        message:
          declared.length === 0
            ? `the ${adapter.id} adapter declares no filters`
            : `the ${adapter.id} adapter filters on ${declared.join(', ')}; got ${name}`,
      }
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return { ok: false, message: `filters.${name} must be a string, number or boolean` }
    }
    // A finite value set is checked here, not in the adapter: the source should
    // only be called with a value it can answer, and a typo is the caller's to fix.
    const allowed = adapter.capabilities.filterValues?.[name]
    if (
      allowed !== undefined &&
      !allowed.some((option) => option.toLowerCase() === String(value).toLowerCase())
    ) {
      const sample = allowed.slice(0, 10).join(', ')
      return {
        ok: false,
        message: `filters.${name} must be one of the ${allowed.length} values the ${adapter.id} adapter declares (${sample}${allowed.length > 10 ? ', …' : ''}); got ${String(value)}`,
      }
    }
    filters[name] = value
  }
  return { ok: true, filters }
}

/**
 * Adapter pages as one candidate pool, plus where a caller can continue. A page
 * is usually smaller than the deck's `limit` (arXiv sends 30 at a time), so the
 * route follows `nextCursor` until it has enough cards the actor has not seen,
 * the source runs out, or the page cap is reached. A cursor that repeats ends
 * the walk too, so a source that echoes its own cursor cannot loop here.
 */
async function deckCandidates(
  binding: CardsBinding,
  context: FetchContext,
  limit: number,
  seen: ReadonlySet<string>,
): Promise<{ cards: Card[]; nextCursor?: string }> {
  const byId = new Map<string, Card>()
  const base: FetchContext = {}
  if (context.query !== undefined) base.query = context.query
  if (context.filters !== undefined) base.filters = context.filters
  let cursor = context.cursor
  let resume: string | undefined
  for (let page = 0; page < MAX_DECK_PAGES; page += 1) {
    const loaded = await cardsPageFor(binding, cursor === undefined ? base : { ...base, cursor })
    for (const card of loaded.cards) byId.set(card.id, card)
    let unseen = 0
    for (const id of byId.keys()) if (!seen.has(id)) unseen += 1
    // The cursor just used would read this page again, so it is not a resume point.
    resume = loaded.nextCursor === cursor ? undefined : loaded.nextCursor
    if (unseen >= limit || resume === undefined) break
    cursor = resume
  }
  return { cards: [...byId.values()], ...(resume === undefined ? {} : { nextCursor: resume }) }
}

/**
 * One adapter page as Cards. `query` and `cursor` go to the adapter unchanged, and
 * a failing source answers 502 rather than an empty page: an empty deck and a
 * broken source are different things to a person looking at the screen.
 */
async function cardsPage(
  binding: CardsBinding,
  url: URL,
  response: ServerResponse,
  cors: Record<string, string>,
): Promise<void> {
  const filters = filtersFrom(url, binding.adapter)
  if (!filters.ok) {
    sendJson(response, 400, { error: filters.message }, cors)
    return
  }
  const context: FetchContext = {}
  const query = url.searchParams.get('query')?.trim()
  const cursor = url.searchParams.get('cursor')
  if (query) context.query = query
  if (cursor) context.cursor = cursor
  if (filters.filters !== undefined) context.filters = filters.filters
  try {
    const payload = await cardsPageFor(binding, context)
    const maxAge = binding.cache === undefined ? 0 : Math.floor(binding.cache.ttlSeconds)
    sendJson(response, 200, payload, {
      ...cors,
      // A whole number of seconds is what a shared cache understands; a shorter
      // window is still honoured in this process, it just is not advertised.
      ...(maxAge > 0 ? { 'cache-control': `public, max-age=${maxAge}` } : {}),
    })
  } catch (cause) {
    sendJson(response, 502, { error: messageOf(cause) }, cors)
  }
}

/** One path object for the optional `/cards` route. */
function cardsPathDocument(): Record<string, unknown> {
  return {
    get: {
      summary: 'Normalized cards from the configured adapter',
      parameters: [
        { name: 'query', in: 'query', schema: { type: 'string' } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'filters',
          in: 'query',
          schema: { type: 'string' },
          description:
            'A JSON object of the filter names the adapter declares, for example {"genre":"drama"}.',
        },
      ],
      responses: {
        '200': { description: 'Cards in source order, with an optional nextCursor' },
        '400': { description: 'filters is not a JSON object of declared scalar filters' },
        '502': { description: 'The source refused or failed' },
        '429': { description: 'Request budget spent; retry after Retry-After' },
      },
    },
  }
}

/** The OpenAPI document for the routes this server actually implements. */
function openApiDocument(version: string, cardsPaths: readonly string[]): Record<string, unknown> {
  const actorQuery = {
    name: 'actor',
    in: 'query',
    required: false,
    schema: { type: 'string' },
    description: 'Actor to read. Required unless an auth hook resolves one.',
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Swipeline server',
      version,
      license: { name: 'Apache-2.0', identifier: 'Apache-2.0' },
    },
    paths: {
      ...Object.fromEntries(cardsPaths.map((path) => [path, cardsPathDocument()])),
      '/health': {
        get: {
          summary: 'Liveness and version',
          responses: { '200': { description: 'The service is up' } },
        },
      },
      '/events': {
        post: {
          summary: 'Append swipe events, idempotently by event id',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { type: 'object' } } },
          },
          responses: {
            '202': { description: 'Accepted' },
            '400': { description: 'Invalid events' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Actor mismatch' },
            '413': { description: 'Body over maxBodyBytes' },
            '429': { description: 'Request budget spent; retry after Retry-After' },
          },
        },
      },
      '/export/{actor}': {
        get: {
          summary: "One actor's history as JSONL",
          parameters: [
            { name: 'actor', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'deckId', in: 'query', schema: { type: 'string' } },
            { name: 'since', in: 'query', schema: { type: 'string', format: 'date-time' } },
            { name: 'until', in: 'query', schema: { type: 'string', format: 'date-time' } },
            { name: 'afterId', in: 'query', schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1 } },
          ],
          responses: {
            '200': { description: 'application/x-ndjson body' },
            '429': { description: 'Request budget spent; retry after Retry-After' },
          },
        },
      },
      '/actors/{actor}': {
        delete: {
          summary: 'Erase an actor and their derived profiles',
          parameters: [{ name: 'actor', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Count of erased events' },
            '429': { description: 'Request budget spent; retry after Retry-After' },
          },
        },
      },
      '/deck/{id}/next': {
        get: {
          summary: 'Ranked cards for one actor and deck, from the item store or a cards adapter',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            actorQuery,
            {
              name: 'limit',
              in: 'query',
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            },
            {
              name: 'query',
              in: 'query',
              schema: { type: 'string' },
              description:
                'Narrow the candidate pool when the deck is ranked from a cards adapter; an item store ignores it.',
            },
            {
              name: 'cursor',
              in: 'query',
              schema: { type: 'string' },
              description:
                'Resume an adapter-backed deck at a nextCursor from an earlier answer; an item store ignores it.',
            },
            {
              name: 'filters',
              in: 'query',
              schema: { type: 'string' },
              description:
                'A JSON object of the filter names the adapter declares; an item store ignores it.',
            },
          ],
          responses: {
            '200': {
              description:
                'Cards in rank order, with optional reasons and, for an adapter-backed deck, a nextCursor',
            },
            '400': { description: 'filters is not a JSON object of declared scalar filters' },
            '501': { description: 'No item store, and no cards adapter with this deck id' },
            '502': { description: 'The cards adapter failed' },
            '429': { description: 'Request budget spent; retry after Retry-After' },
          },
        },
      },
      '/collections/{id}': {
        get: {
          summary: 'Cards an actor saved to a collection (`later` today)',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', enum: ['later'] } },
            actorQuery,
          ],
          responses: {
            '200': { description: 'Cards in the collection' },
            '404': { description: 'Unknown collection' },
          },
        },
      },
    },
  }
}

export function createServer(options: ServerOptions): SwipelineServer {
  const maxBody = options.maxBodyBytes ?? DEFAULT_MAX_BODY
  const budget: RequestBudget | undefined =
    options.budget === false ? undefined : createRequestBudget(options.budget ?? {})
  const warn = options.warn ?? ((line: string) => process.stderr.write(`${line}\n`))

  function corsHeaders(request: IncomingMessage): Record<string, string> {
    const origin = allowedOrigin(options.cors, request.headers.origin)
    if (!origin) return {}
    const headers: Record<string, string> = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-expose-headers': 'retry-after',
      'access-control-max-age': '600',
      vary: 'origin',
    }
    // Credentials and a wildcard origin are mutually exclusive.
    if (origin !== '*') headers['access-control-allow-credentials'] = 'true'
    return headers
  }

  async function authorize(request: IncomingMessage): Promise<AuthResult | undefined> {
    if (!options.authenticate) return undefined
    return options.authenticate(request)
  }

  async function postEvents(
    request: IncomingMessage,
    response: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const auth = await authorize(request)
    if (auth === null) {
      sendJson(response, 401, { error: 'unauthorized' }, cors)
      return
    }

    let payload: unknown
    try {
      payload = await readJsonBody(request, maxBody)
    } catch (cause) {
      if (cause instanceof BodyTooLargeError) {
        sendJson(response, 413, { error: cause.message }, cors)
        return
      }
      sendJson(response, 400, { error: 'body must be JSON' }, cors)
      return
    }

    const raw = Array.isArray(payload) ? payload : (payload as { events?: unknown } | null)?.events
    if (!Array.isArray(raw)) {
      sendJson(response, 400, { error: 'expected an event array or { events: [...] }' }, cors)
      return
    }

    const events: SwipeEvent[] = []
    const issues: string[] = []
    raw.forEach((entry, index) => {
      try {
        events.push(parseSwipeEvent(entry))
      } catch (cause) {
        issues.push(`${index}: ${messageOf(cause)}`)
      }
    })
    if (issues.length > 0) {
      sendJson(response, 400, { error: 'invalid events', issues }, cors)
      return
    }

    if (auth && events.some((event) => event.actor !== auth.actor)) {
      sendJson(response, 403, { error: 'event actor does not match the authenticated actor' }, cors)
      return
    }

    await options.events.append(events)
    sendJson(response, 202, { accepted: events.length }, cors)
  }

  async function exportActor(
    actor: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const auth = await authorize(request)
    if (auth === null) {
      sendJson(response, 401, { error: 'unauthorized' }, cors)
      return
    }
    if (auth && auth.actor !== actor) {
      sendJson(response, 403, { error: 'cannot export another actor' }, cors)
      return
    }

    const query: EventQuery = { actor }
    const deckId = url.searchParams.get('deckId')
    const since = url.searchParams.get('since')
    const until = url.searchParams.get('until')
    const afterId = url.searchParams.get('afterId')
    const limitRaw = url.searchParams.get('limit')
    if (deckId) query.deckId = deckId
    if (since) query.since = since
    if (until) query.until = until
    if (afterId) query.afterId = afterId
    if (limitRaw) {
      const limit = Number(limitRaw)
      if (!Number.isInteger(limit) || limit <= 0) {
        sendJson(response, 400, { error: 'limit must be a positive integer' }, cors)
        return
      }
      query.limit = limit
    }

    const events = await options.events.export(query)
    const lines = events.map((event) => JSON.stringify(event))
    const body = lines.length > 0 ? `${lines.join('\n')}\n` : ''
    send(response, 200, body, 'application/x-ndjson; charset=utf-8', cors)
  }

  async function eraseActor(
    actor: string,
    request: IncomingMessage,
    response: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const auth = await authorize(request)
    if (auth === null) {
      sendJson(response, 401, { error: 'unauthorized' }, cors)
      return
    }
    if (auth && auth.actor !== actor) {
      sendJson(response, 403, { error: 'cannot erase another actor' }, cors)
      return
    }
    const erased = await options.events.erase(actor)
    sendJson(response, 200, { erased }, cors)
  }

  const cardsRoutes = options.cards === undefined ? undefined : cardsBindings(options.cards)
  const openApi = openApiDocument(
    options.version ?? '0.0.0',
    cardsRoutes === undefined ? [] : [...cardsRoutes.keys()],
  )

  type ActorResolution = { ok: true; actor: string } | { ok: false }

  async function resolveActor(
    request: IncomingMessage,
    url: URL,
    response: ServerResponse,
    cors: Record<string, string>,
    mismatch: string,
  ): Promise<ActorResolution> {
    const auth = await authorize(request)
    if (auth === null) {
      sendJson(response, 401, { error: 'unauthorized' }, cors)
      return { ok: false }
    }
    const actor = url.searchParams.get('actor') ?? auth?.actor
    if (!actor) {
      sendJson(response, 400, { error: 'actor is required' }, cors)
      return { ok: false }
    }
    if (auth && auth.actor !== actor) {
      sendJson(response, 403, { error: mismatch }, cors)
      return { ok: false }
    }
    return { ok: true, actor }
  }

  async function deckNext(
    deckId: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const resolved = await resolveActor(
      request,
      url,
      response,
      cors,
      'cannot rank for another actor',
    )
    if (!resolved.ok) return

    let limit = DEFAULT_DECK_LIMIT
    const limitRaw = url.searchParams.get('limit')
    if (limitRaw !== null) {
      const parsed = Number(limitRaw)
      if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_DECK_LIMIT) {
        sendJson(
          response,
          400,
          { error: `limit must be an integer between 1 and ${MAX_DECK_LIMIT}` },
          cors,
        )
        return
      }
      limit = parsed
    }

    const events = await options.events.query({ actor: resolved.actor, deckId })
    const seen = new Set(events.map((event) => event.cardId))
    const query = url.searchParams.get('query')?.trim()
    const cursor = url.searchParams.get('cursor') ?? undefined
    const items = options.items
    // A deck can also be ranked straight from a cards adapter with the same id,
    // so `swipeline serve --cards arxiv` answers /deck/arxiv/next without an
    // item store. The adapter's pages are the candidate pool, narrowed by
    // `query` and `filters`, started at `cursor`, and filtered to what this
    // actor has not swiped yet. `nextCursor` lets a client continue past the
    // page cap instead of starting the walk over.
    const cardsSource =
      items === undefined
        ? [...(cardsRoutes?.values() ?? [])].find((binding) => binding.adapter.id === deckId)
        : undefined
    const filters = cardsSource === undefined ? undefined : filtersFrom(url, cardsSource.adapter)
    if (filters !== undefined && !filters.ok) {
      sendJson(response, 400, { error: filters.message }, cors)
      return
    }

    let allCards: readonly Card[]
    let nextCursor: string | undefined
    if (items !== undefined) {
      allCards = await items.list()
    } else if (cardsSource !== undefined) {
      const context: FetchContext = {}
      if (query) context.query = query
      if (cursor) context.cursor = cursor
      if (filters?.filters !== undefined) context.filters = filters.filters
      try {
        const pool = await deckCandidates(cardsSource, context, limit, seen)
        allCards = pool.cards
        nextCursor = pool.nextCursor
      } catch (cause) {
        sendJson(response, 502, { error: messageOf(cause) }, cors)
        return
      }
    } else {
      sendJson(
        response,
        501,
        { error: 'GET /deck/:id/next needs an item store or a cards adapter for this deck' },
        cors,
      )
      return
    }
    // Filtering here as well as in `seenFilter` keeps the route correct when a
    // caller supplies a pipeline that does not include that stage.
    const cards = allCards.filter((card) => !seen.has(card.id))
    const tagsByCardId = new Map(allCards.map((card) => [card.id, card.tags ?? []]))
    const now = options.now?.()
    const profile = rebuildProfile(events, {
      actor: resolved.actor,
      deckId,
      tagsByCardId,
      ...(now === undefined ? {} : { now: new Date(now).toISOString() }),
    })
    const context: RankContext = {
      actor: resolved.actor,
      deckId,
      candidates: cards.map((card) => ({ card, score: 1 })),
      profile,
      limit,
      rng: options.rng ?? Math.random,
      seen,
      ...(now === undefined ? {} : { now }),
    }
    const ranked = await (options.rank ?? defaultPipeline()).run(context)
    const chosen = ranked.candidates.slice(0, limit)
    const reasons = chosen
      .filter((candidate) => (candidate.reasons?.length ?? 0) > 0)
      .map((candidate) => ({ cardId: candidate.card.id, reasons: candidate.reasons ?? [] }))

    sendJson(
      response,
      200,
      {
        deckId,
        actor: resolved.actor,
        cards: chosen.map((candidate) => candidate.card),
        reasons,
        ...(nextCursor === undefined ? {} : { nextCursor }),
      },
      cors,
    )
  }

  async function collection(
    id: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse,
    cors: Record<string, string>,
  ): Promise<void> {
    const resolved = await resolveActor(
      request,
      url,
      response,
      cors,
      'cannot read another actor’s collection',
    )
    if (!resolved.ok) return

    if (!COLLECTIONS.has(id)) {
      sendJson(response, 404, { error: `unknown collection: ${id}` }, cors)
      return
    }
    const items = options.items
    if (!items) {
      sendJson(response, 501, { error: 'GET /collections/:id needs an item store' }, cors)
      return
    }

    const events = await options.events.query({ actor: resolved.actor })
    const lastAction = new Map<string, SwipeAction>()
    for (const event of appliedEvents(events)) lastAction.set(event.cardId, event.action)

    const cards = []
    for (const [cardId, action] of lastAction) {
      if (action !== 'later') continue
      const card = await items.get(cardId)
      if (card) cards.push(card)
    }
    sendJson(response, 200, { id, actor: resolved.actor, cards }, cors)
  }

  async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const parts = url.pathname.split('/').filter(Boolean)
    const cors = corsHeaders(request)

    try {
      if (request.method === 'OPTIONS') {
        response.writeHead(204, cors)
        response.end()
        return
      }

      // Liveness probes must keep answering when a caller has spent its budget,
      // or an orchestrator restarts a healthy server during a burst.
      const isHealthCheck = parts.length === 1 && parts[0] === 'health'
      if (budget && !isHealthCheck) {
        const key = options.budgetKey?.(request) ?? request.socket.remoteAddress ?? 'unknown'
        const decision = budget.take(key)
        if (!decision.allowed) {
          sendJson(
            response,
            429,
            { error: 'too many requests' },
            { ...cors, 'retry-after': String(decision.retryAfterSeconds) },
          )
          return
        }
      }

      if (parts.length === 1 && parts[0] === 'health') {
        if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)
        sendJson(
          response,
          200,
          { ok: true, service: SERVICE, version: options.version ?? '0.0.0' },
          cors,
        )
        return
      }

      if (parts.length === 1 && parts[0] === 'events') {
        if (request.method !== 'POST') return methodNotAllowed(response, 'POST', cors)
        await postEvents(request, response, cors)
        return
      }

      if (parts.length === 2 && parts[0] === 'export') {
        if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)
        await exportActor(decodeURIComponent(parts[1] ?? ''), url, request, response, cors)
        return
      }

      if (parts.length === 2 && parts[0] === 'actors') {
        if (request.method !== 'DELETE') return methodNotAllowed(response, 'DELETE', cors)
        await eraseActor(decodeURIComponent(parts[1] ?? ''), request, response, cors)
        return
      }

      if (parts.length === 1 && parts[0] === 'openapi.json') {
        if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)
        sendJson(response, 200, openApi, cors)
        return
      }

      if (parts.length === 3 && parts[0] === 'deck' && parts[2] === 'next') {
        if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)
        await deckNext(decodeURIComponent(parts[1] ?? ''), url, request, response, cors)
        return
      }

      if (parts.length === 2 && parts[0] === 'collections') {
        if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)
        await collection(decodeURIComponent(parts[1] ?? ''), url, request, response, cors)
        return
      }

      const cardsBinding = cardsRoutes?.get(normalizeCardsPath(url.pathname))
      if (cardsBinding !== undefined) {
        if (request.method !== 'GET') return methodNotAllowed(response, 'GET', cors)
        await cardsPage(cardsBinding, url, response, cors)
        return
      }

      sendJson(response, 404, { error: 'not found' }, cors)
    } catch {
      if (!response.headersSent) sendJson(response, 500, { error: 'internal error' }, cors)
      else response.end()
    }
  }

  function listen(port = 8787, host = '127.0.0.1'): Promise<RunningServer> {
    return new Promise((resolve, reject) => {
      const server = createHttpServer((request, response) => {
        void handler(request, response)
      })
      server.once('error', reject)
      server.listen(port, host, () => {
        const address = server.address()
        const actualPort = typeof address === 'object' && address ? address.port : port
        // Absence of a hook is a supported mode (the local playground), so this
        // is a warning rather than a refusal — but only loopback makes it safe.
        if (!options.authenticate && !isLoopbackHost(host)) {
          warn(
            `warning: serving without an authenticate hook on ${host}; anyone who can reach this port can read and erase any actor`,
          )
        }
        resolve({
          url: `http://${host}:${actualPort}`,
          port: actualPort,
          close: () =>
            new Promise<void>((done, fail) => {
              server.close((error) => (error ? fail(error) : done()))
              // Keep-alive connections from a previous test would otherwise hold
              // close() open until their timeout.
              server.closeAllConnections()
            }),
        })
      })
    })
  }

  return { handler, listen }
}
