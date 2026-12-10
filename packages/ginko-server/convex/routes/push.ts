// HTTP routes for `ginko pull` and `ginko push` (spec 5.6, D3). Same push key, site check and error answers as the
// other CLI routes. GET /pull needs scope pull; POST /push and the upload routes need scope push, and act for the
// person who made the key (push.ts `keyActor`).
//   GET  /pull?site=<slug>                         the export plus old paths and refusal marks per entry
//   POST /push         { site, opId, items }       one result per item: sent (with the new rev), refused or failed
//   POST /push/upload?site=<slug>&name=<file>      a file for an image or file value; the body is the file
//   GET  /push/upload?site=<slug>&upload=<id>      whether that upload is ready to be used in a value
//   POST /push/focus   { site, upload, focus }     an image's focus point ({ x, y } or null)
import type { HttpRouter } from 'convex/server'
import type { Infer } from 'convex/values'
import { internal } from '../_generated/api'
import { httpAction, type ActionCtx } from '../_generated/server'
import { PUSH_MAX, pushItem, type PushResult } from '../push'
import { kindOf, TOO_LARGE } from '../lib/files'
import { t } from '../lib/i18n'
import { authenticate, errorResponse, failure, json, type Scope } from './key'
import { storeFile } from './upload'

/** The purpose on the Team page whose keys may push; the CLI and this route name it when a key lacks the scope. */
const NO_PUSH = 'This key may not write content. On the Team page, make a key with the purpose “Publish, back up and write content”.'

async function keyFor(ctx: ActionCtx, request: Request, scope: Scope, site: string | null) {
  const key = await authenticate(ctx, request, [scope], scope === 'push' ? NO_PUSH : undefined)
  if (key instanceof Response) return key
  if (!site) return failure('INVALID', 'The parameter site is missing.')
  if (site !== key.siteSlug) return failure('FORBIDDEN', 'This key belongs to another site.')
  return key
}

const pull = httpAction(async (ctx, request) => {
  const key = await keyFor(ctx, request, 'pull', new URL(request.url).searchParams.get('site'))
  if (key instanceof Response) return key
  try {
    return json(200, await ctx.runQuery(internal.push.pull, { site: key.site }))
  } catch (error) {
    return errorResponse(error, 'The pull failed. Please try again later.')
  }
})

type Item = Infer<typeof pushItem>
type Result = { brick: string; name: string } & (PushResult | { status: 'failed'; message: string; code?: string })

function isBody(body: unknown): body is { site: string; opId: string; items: Item[] } {
  if (!body || typeof body !== 'object') return false
  const { site, opId, items } = body as Record<string, unknown>
  return typeof site === 'string' && typeof opId === 'string' && opId.length > 0 && Array.isArray(items)
}

const push = httpAction(async (ctx, request) => {
  let body: unknown
  try { body = await request.json() } catch { body = undefined }
  const key = await keyFor(ctx, request, 'push', isBody(body) ? body.site : new URL(request.url).searchParams.get('site'))
  if (key instanceof Response) return key
  if (!isBody(body)) return failure('INVALID', 'The body must be { site, opId, items }.')
  if (body.items.length > PUSH_MAX) return failure('INVALID', `A push sends at most ${PUSH_MAX} entries per call.`)
  const opId = body.opId
  const results = await pushItems(body.items, (item) => ctx.runMutation(internal.push.entry, { key: key.keyId, opId, item }))
  return Array.isArray(results) ? json(200, { results }) : errorResponse(results.error)
})

/**
 * One mutation per entry: a refusal or an invalid value of one entry leaves the others written. A FORBIDDEN (the key's
 * person lost the right to push) stops the call: before any entry was written it is the call's answer; after some were,
 * the answer keeps their results and gives each entry not sent the refusal, so the CLI can say which went through.
 */
export async function pushItems(items: Item[], run: (item: Item) => Promise<PushResult>): Promise<Result[] | { error: unknown }> {
  const results: Result[] = []
  for (const [i, item] of items.entries()) {
    const named = { brick: String((item as { brick?: unknown })?.brick ?? ''), name: String((item as { name?: unknown })?.name ?? '') }
    try {
      results.push({ ...named, ...await run(item) })
    } catch (error) {
      const data = (error as { data?: { code?: string; key?: string; params?: Record<string, string | number> } }).data
      const message = data?.key ? t('en', data.key as Parameters<typeof t>[1], data.params) : error instanceof Error && /Validator|ArgumentValidationError/.test(error.message) ? 'The entry is not in the form a push sends.' : 'The entry could not be written.'
      if (data?.code === 'FORBIDDEN') {
        if (!results.length) return { error }
        for (const rest of items.slice(i)) results.push({ brick: String((rest as { brick?: unknown })?.brick ?? ''), name: String((rest as { name?: unknown })?.name ?? ''), status: 'failed', message, code: 'FORBIDDEN' })
        return results
      }
      results.push({ ...named, status: 'failed', message, ...(data?.code ? { code: data.code } : {}) })
    }
  }
  return results
}

const upload = httpAction(async (ctx, request) => {
  const url = new URL(request.url)
  const key = await keyFor(ctx, request, 'push', url.searchParams.get('site'))
  if (key instanceof Response) return key
  const owner = await ctx.runQuery(internal.push.pushOwner, { key: key.keyId })
  if ('refused' in owner) return failure('FORBIDDEN', owner.refused)
  const declared = request.headers.get('Content-Length')
  const kind = kindOf(request.headers.get('Content-Type') ?? '')
  if (kind && declared !== null && Number(declared) > kind.limit) return failure('TOO_LARGE', t('en', TOO_LARGE.key))
  try {
    const stored = await storeFile(ctx, { ...owner, library: true }, url.searchParams.get('name') ?? '', request.headers.get('Content-Type') ?? '', new Uint8Array(await request.arrayBuffer()))
    if (stored.ok) return json(200, { upload: stored.upload })
    return json(stored.status, { code: stored.code, message: t('en', stored.key, stored.params) })
  } catch (error) {
    return errorResponse(error, 'The upload failed. Please try again later.')
  }
})

const uploadStatus = httpAction(async (ctx, request) => {
  const url = new URL(request.url)
  const key = await keyFor(ctx, request, 'push', url.searchParams.get('site'))
  if (key instanceof Response) return key
  return json(200, await ctx.runQuery(internal.push.uploadStatus, { site: key.site, upload: url.searchParams.get('upload') ?? '' }))
})

const focus = httpAction(async (ctx, request) => {
  let body: unknown
  try { body = await request.json() } catch { body = undefined }
  const { site, upload, focus: point } = (body ?? {}) as { site?: unknown; upload?: unknown; focus?: unknown }
  const key = await keyFor(ctx, request, 'push', typeof site === 'string' ? site : null)
  if (key instanceof Response) return key
  const valid = point === null || (point !== null && typeof point === 'object' && typeof (point as { x?: unknown }).x === 'number' && typeof (point as { y?: unknown }).y === 'number')
  if (typeof upload !== 'string' || !valid) return failure('INVALID', 'The body must be { site, upload, focus: { x, y } | null }.')
  try {
    const p = point as { x: number; y: number } | null
    await ctx.runMutation(internal.push.focus, { key: key.keyId, upload, focus: p && { x: p.x, y: p.y } })
    return json(200, { ok: true })
  } catch (error) {
    return errorResponse(error, 'The focus point could not be set.')
  }
})

export function register(http: HttpRouter) {
  http.route({ path: '/push/focus', method: 'POST', handler: focus })
  http.route({ path: '/pull', method: 'GET', handler: pull })
  http.route({ path: '/push', method: 'POST', handler: push })
  http.route({ path: '/push/upload', method: 'POST', handler: upload })
  http.route({ path: '/push/upload', method: 'GET', handler: uploadStatus })
}
