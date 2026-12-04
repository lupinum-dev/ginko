// The agent door (SPEC 16): a person's keys, and the tools behind POST /mcp (routes/mcp.ts).
// A key acts as its person with their role and held tasks at call time. Every write runs through the
// same operations as the platform (`saveAs`, `createAs`, ...), so rights, checks and history are one.
import type { Fields, Json } from '@lupinum/ginko'
import { labelOf as labelIn, checkLinks, coreMessage, remapEntryRefs, fieldsInputSchema, fromToolInput, isDate, isSafeHref, isTranslatable, sha256, taskInputSchema, taskShape, todayIn, validate, withPublishedOn, type JsonSchemaObject, type Schema } from '@lupinum/ginko/internal'
import { taskSet } from './lib/dated'
import { savePeriodAs } from './lib/entries/period'
import { periodFields, periodOfTask, periodParams, periodStartOf, periodTaskOf } from './lib/periods'
import { lookupsFor } from './lib/write'
import { ConvexError, v } from 'convex/values'
import { components } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { bundleOf } from './bundle'
import { factCopiesIn, factCopyNote, factsOf, type FactCopyFound, type StudioFact } from './facts'
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { entryLabel as labelOf } from './lib/list'
import { usesOfEntry } from './lib/entries/reads'
import { createAs, removeAs } from './lib/entries/structure'
import { revertAs, undoAs, versionAtAs } from './lib/entries/versions'
import { saveAs } from './lib/entries/save'
import { usageAs } from './files'
import { ownAs, withdrawAs } from './proposals'
import { actorFor, entryByBundleId, entryOf, fail, idempotent, memberOf, type Actor } from './lib/access'
import { searchEntries as searchAll, searchTexts } from './lib/search'
import { builderTools, BUILDER_TOOLS, DRY_RUN, IMPORT_MAX, isBuilder, suggest, fixedTools, HISTORY_MAX, PROPOSE, PUBLISH, REQUEST_ID, SEARCH_MAX, linksIn, taskFor, taskHints, taskTools, taskDays, describeTask, draftBricks, PROPOSAL_STATUS, type TaskTool, type ToolDef } from './lib/agentTools'
import { bundleIdOf, refIdsIn, type Data } from './lib/content'
import { statusesOf } from './lib/doorStatus'
import { leafStatus } from './lib/translation'
import { historyText, type HistoryMsg } from './lib/history'
import { effectiveReview, isApprover, oldReview } from './lib/policy'
import { advance, stepArgs } from './lib/migrations'
import { secret } from './release'
import { normalizeEmail } from './members'
import { prefillAs } from './tasks'
import { ticketFor } from './uploads'

/** SPEC 16: 60 calls per minute and key. */
export const AGENT_RATE_LIMIT = 60
const KEYS_PER_PERSON = 10

// ---- Keys: created, listed and revoked by the person in the platform ("Mit KI verbinden"). ----

/** A new key for the signed-in person on this site. The plaintext is returned once; only its SHA-256 is stored. */
export const createKey = mutation({
  args: { site: v.string(), label: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const label = args.label.trim()
    if (label.length < 1 || label.length > 60) fail('INVALID', 'errors.nameLength1To60')
    const own = await ctx.db.query('agentKeys').withIndex('by_site_user', (q) => q.eq('site', actor.site._id).eq('user', actor.user.id)).collect()
    if (own.filter((k) => !k.revokedAt).length >= KEYS_PER_PERSON) fail('INVALID', 'errors.keyLimitReached', { keysPerPerson: KEYS_PER_PERSON })
    const key = `ginko_agent_${secret()}`
    const id = await ctx.db.insert('agentKeys', { site: actor.site._id, user: actor.user.id, hash: sha256(key), label, createdAt: Date.now(), review: true })
    return { id, key }
  },
})

/** The signed-in person's keys on this site, newest first. Never the hash. */
export const keys = query({
  args: { site: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const rows = await ctx.db.query('agentKeys').withIndex('by_site_user', (q) => q.eq('site', actor.site._id).eq('user', actor.user.id)).order('desc').collect()
    return rows.map((k) => ({
      id: k._id, label: k.label, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null, revokedAt: k.revokedAt ?? null,
      /** Whether the key's writes wait for a yes (its switch, D145). */
      review: effectiveReview(k, actor.site),
    }))
  },
})

/** Revokes a key: the person's own, or any key of the site for owners and admins. Twice changes nothing. */
export const revokeKey = mutation({
  args: { site: v.string(), key: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const id = ctx.db.normalizeId('agentKeys', args.key)
    const row = id ? await ctx.db.get(id) : null
    if (!row || row.site !== actor.site._id || (row.user !== actor.user.id && actor.role === 'staff')) fail('NOT_FOUND', 'errors.keyNotFound')
    if (!row.revokedAt) await ctx.db.patch(row._id, { revokedAt: Date.now() })
    return { id: row._id }
  },
})

/**
 * Sets whether this key's writes are proposals (SPEC 17, D145): the key's own switch, on for a new key.
 * The key's person and owners/admins may switch it on. Only owners and admins may switch it off:
 * otherwise staff could lift the review of their own key.
 */
export const setKeyReview = mutation({
  args: { site: v.string(), key: v.string(), review: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const id = ctx.db.normalizeId('agentKeys', args.key)
    const row = id ? await ctx.db.get(id) : null
    const approver = actor.role !== 'staff'
    if (!row || row.site !== actor.site._id || (row.user !== actor.user.id && !approver)) fail('NOT_FOUND', 'errors.keyNotFound')
    if (!args.review && !approver) fail('FORBIDDEN', 'errors.onlyOwnersCanDisableReview')
    // A revoked key acts no more; a switch on it would only pretend to change something.
    if (row.revokedAt) fail('INVALID', 'errors.keyNoLongerValid')
    await ctx.db.patch(row._id, { review: args.review })
    return { id: row._id, review: args.review }
  },
})

// ---- The door: key → actor, rate limit, tools, calls. Internal: only routes/mcp.ts calls these. ----

/** The person behind a key, with their role and held tasks now; null when revoked or no longer a member. */
async function agentActor(ctx: QueryCtx, keyId: Id<'agentKeys'>): Promise<Actor | null> {
  const key = await ctx.db.get(keyId)
  if (!key || key.revokedAt) return null
  const site = await ctx.db.get(key.site)
  const actor = site && await memberOf(ctx, site, { id: key.user })
  return actor ? { ...actor, agentKey: key._id } : null
}

async function actorOrFail(ctx: QueryCtx, keyId: Id<'agentKeys'>): Promise<Actor> {
  const actor = await agentActor(ctx, keyId)
  // The HTTP layer admitted the key a moment ago; this covers a revocation in between.
  if (!actor) fail('FORBIDDEN', 'errors.keyNoLongerValid')
  return actor
}

/** First step of every request: the key must be live and its person a member; counts the call for the rate limit. */
export const admit = internalMutation({
  args: { hash: v.string() },
  handler: async (ctx, { hash }): Promise<{ ok: true; key: Id<'agentKeys'> } | { ok: false; code: 'UNAUTHORIZED' | 'RATE_LIMITED' }> => {
    const key = await ctx.db.query('agentKeys').withIndex('by_hash', (q) => q.eq('hash', hash)).unique()
    if (!key || !(await agentActor(ctx, key._id))) return { ok: false, code: 'UNAUTHORIZED' }
    const now = Date.now()
    const minute = Math.floor(now / 60_000)
    const calls = key.minute === minute ? (key.calls ?? 0) : 0
    if (calls >= AGENT_RATE_LIMIT) return { ok: false, code: 'RATE_LIMITED' }
    await ctx.db.patch(key._id, { minute, calls: calls + 1, lastUsedAt: now })
    return { ok: true, key: key._id }
  },
})

/**
 * The prefilled values of a task, resolved against the entry an edit changes, so a day already set stays (`prefillAs`).
 * Only the prefilled fields: the stored values of the task's other fields are not written again.
 */
async function prefillOf(ctx: QueryCtx, actor: Actor, tool: TaskTool, entry?: Id<'entries'>): Promise<Record<string, Json>> {
  const values = await prefillAs(ctx, actor, { site: actor.site.slug, task: tool.ref, ...(entry ? { entry } : {}) }) as Record<string, Json>
  const keys = Object.keys(('prefill' in tool.task && tool.task.prefill) || {})
  return Object.fromEntries(Object.entries(values).filter(([key]) => keys.includes(key)))
}

async function inputSchemaOf(ctx: QueryCtx, actor: Actor, tool: TaskTool): Promise<JsonSchemaObject> {
  const schema = actor.site.schema as Schema
  const brick = schema.bricks[tool.brick]!
  // A period task writes its fields on the week's entry; the week gives the start (`day`, `taskDays`).
  if (tool.task.kind === 'period') {
    const { repeats } = periodTaskOf(schema, tool.ref)
    const fields = Object.fromEntries(periodFields(brick, repeats, tool.task).map((key) => [key, brick.fields[key]!]))
    return { ...fieldsInputSchema(fields, { mainLocale: schema.locales[0]!, currency: schema.currency, week: schema.week }), required: [] }
  }
  // An edit of a single offers what it would write there now; a picked entry is known only at the call.
  const single = tool.task.kind === 'edit' ? await singleOf(ctx, actor, tool.brick) : undefined
  const prefill = await mappedRefs(ctx, actor, schema.bricks[tool.brick]!.fields, await prefillOf(ctx, actor, tool, single?._id), false)
  return taskInputSchema(schema.bricks[tool.brick]!, tool.task, { mainLocale: schema.locales[0]!, currency: schema.currency, week: schema.week, prefill })
}

/** tools/list: the fixed tools and one tool per task the person may run; every task tool may carry `propose` and `request_id`, a create or edit task `publish`. */
export const tools = internalQuery({
  args: { key: v.id('agentKeys') },
  handler: async (ctx, { key }) => {
    const actor = await actorOrFail(ctx, key)
    const schema = actor.site.schema as Schema
    const out: ToolDef[] = [...fixedTools(actor), ...builderTools(actor)]
    for (const tool of taskTools(actor)) {
      const input = await inputSchemaOf(ctx, actor, tool)
      const days = taskDays(tool.task)
      out.push({
        name: tool.name, description: describeTask(schema.bricks[tool.brick]!, tool.task, schema.locales[0]!),
        inputSchema: { ...input, properties: { ...input.properties, ...(offersPublish(tool) ? { publish: PUBLISH } : {}), ...days.properties, propose: PROPOSE, request_id: REQUEST_ID }, required: [...input.required, ...days.required] } as unknown as Json, annotations: taskHints(tool.task),
      })
    }
    return out
  },
})

/** ginko_overview, plus the site slug the HTTP layer needs for ginko_read. */
export const overview = internalQuery({
  args: { key: v.id('agentKeys') },
  handler: async (ctx, { key }) => {
    const actor = await actorOrFail(ctx, key)
    const schema = actor.site.schema as Schema
    const allowed = taskTools(actor)
    const review = effectiveReview(await ctx.db.get(key), actor.site)
    // Values the site keeps in one place; texts quote them (`:fact{name="…"}`) instead of copying them.
    const facts = (await factsOf(ctx, actor.site)).map((fact) => ({
      quote: `:fact{name="${fact.name}"}`,
      label: labelIn(schema.bricks[fact.brick]!.fields[fact.field]!.label, schema.locales[0]!, schema.locales[0]!),
      shows: fact.text ?? null,
      ...(fact.next ? { next: { shows: fact.next.text, from: fact.next.from } } : {}),
    }))
    return {
      site: actor.site.slug,
      name: actor.site.name,
      url: schema.url,
      locales: schema.locales,
      role: actor.role,
      /** True: changes through this key wait for approval (SPEC 17). */
      review,
      ...(review ? { hint: 'Changes made with this key wait for approval.' } : {}),
      bricks: Object.entries(schema.bricks).filter(([, b]) => !b.retired).map(([brick, b]) => ({
        brick, label: labelIn(b.label, schema.locales[0]!, schema.locales[0]!), kind: b.kind,
        tasks: allowed.filter((t) => t.brick === brick).map((t) => ({ tool: t.name, label: labelIn(t.task.label, schema.locales[0]!, schema.locales[0]!) })),
      })),
      ...(facts.length ? { facts } : {}),
      waiting: await waitingOf(ctx, actor),
    }
  },
})

/** At most this many of each kind are counted for the overview; beyond it the count says "more". */
const WAITING_PAGE = 50

/**
 * What waits, as counts for ginko_overview (S3): `requests`, changes that wait for a yes: the person's own open ones, and
 * for an approver also the ones they decide (together: every open one, since an approver decides all but their own);
 * `unpublished`, the site's entries with saved changes that are not on the website yet. Each is read up to one more
 * than `WAITING_PAGE`; `more` names a count that stopped there.
 */
async function waitingOf(ctx: QueryCtx, actor: Actor) {
  const site = actor.site._id
  const open = isApprover(actor)
    ? ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', site).eq('status', 'open'))
    : ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => q.eq('site', site).eq('author', actor.user.id).eq('status', 'open'))
  const requests = (await open.take(WAITING_PAGE + 1)).length
  const unpublished = (await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', site)).take(WAITING_PAGE + 1)).length
  const more = [...(requests > WAITING_PAGE ? ['requests'] : []), ...(unpublished > WAITING_PAGE ? ['unpublished'] : [])]
  return { requests: Math.min(requests, WAITING_PAGE), unpublished: Math.min(unpublished, WAITING_PAGE), ...(more.length ? { more } : {}) }
}

/**
 * What the assistant is told when its call became a proposal (SPEC 17): nothing is live yet, and it can take the
 * proposal back while nobody decided it. `more` stands between the two sentences.
 */
const proposedText = (result: Json, more = '') => `Proposed, waiting for approval.${more} To take it back: ginko_undo with proposal ${(result as { proposal: string }).proposal}.`

/**
 * A history line for the model: the catalog message in English, whatever the language of the person;
 * rows written before `msg` only have the German `sentence`.
 */
const lineFor = (row: { msg?: unknown; sentence: string }, schema: Schema): string =>
  row.msg ? historyText(row.msg as HistoryMsg, 'en', schema) : row.sentence
const proposed = (result: Json): boolean => typeof result === 'object' && result !== null && !Array.isArray(result) && 'proposal' in result

const UNDOABLE = new Set(['save', 'create'])

/** ginko_history: the latest changes with their sentence (English); `undoable` when ginko_undo can take it back. */
export const history = internalQuery({
  args: { key: v.id('agentKeys'), limit: v.optional(v.number()) },
  handler: async (ctx, { key, limit }) => {
    const actor = await actorOrFail(ctx, key)
    const schema = actor.site.schema as Schema
    const n = Math.min(Math.max(Math.floor(limit ?? 20), 1), HISTORY_MAX)
    const rows = await ctx.db.query('changes').withIndex('by_site_at', (q) => q.eq('site', actor.site._id)).order('desc').take(n)
    return rows.map((c) => ({
      change: c._id, at: new Date(c.at).toISOString(), sentence: lineFor(c, schema), kind: c.kind,
      ...(c.via ? { via: c.via } : {}), undoable: UNDOABLE.has(c.kind) && !c.undoneBy,
    }))
  },
})

/** The entry a task changes: the picked one, or the single entry of a single brick. */
async function targetOf(ctx: MutationCtx, actor: Actor, brick: string, picked: Json | undefined): Promise<Doc<'entries'>> {
  if (picked !== undefined) {
    if (typeof picked !== 'string') fail('INVALID', 'errors.entryIdMissing')
    const entry = await doorEntryOf(ctx, actor, picked)
    if (entry.brick !== brick) fail('NOT_FOUND', 'errors.entryNotFound')
    return entry
  }
  const entry = await singleOf(ctx, actor, brick)
  if (!entry) fail('INVALID', 'errors.entryIdMissing')
  return entry
}

/**
 * The door speaks bundle ids only (checkpoint 5, D1): `<brick>/<name>`, a single by its brick key, a Convex id only for
 * an entry without a name. A draft's name follows its title, so an id read before a title change no longer resolves.
 */
async function doorEntryOf(ctx: QueryCtx, actor: Actor, id: string): Promise<Doc<'entries'>> {
  const entry = await entryByBundleId(ctx, actor.site, id)
  if (!entry) fail('NOT_FOUND', 'errors.noEntryWithId', { id })
  return entry
}

/**
 * An answer of the door with every stored entry id replaced by the entry's bundle id of now: each `entry` value in the
 * result, and the same ids in the sentence. Studio links keep the Convex id: they are platform addresses (R4).
 */
async function withBundleIds(ctx: QueryCtx, actor: Actor, done: { text: string; result: Json }): Promise<{ text: string; result: Json }> {
  const ids = new Map<string, string>()
  const collect = async (value: Json): Promise<void> => {
    if (Array.isArray(value)) { for (const v of value) await collect(v); return }
    if (typeof value !== 'object' || value === null) return
    for (const [key, v] of Object.entries(value)) {
      if (key === 'entry' && typeof v === 'string' && !ids.has(v)) {
        const row = await entryRow(ctx, actor, v)
        if (row) ids.set(v, bundleIdOf(row))
      } else await collect(v)
    }
  }
  await collect(done.result)
  if (!ids.size) return done
  const swap = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(swap)
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, key === 'entry' && typeof v === 'string' ? ids.get(v) ?? v : swap(v)]))
  }
  let text = done.text
  for (const [stored, id] of ids) text = text.split(stored).join(id)
  return { text, result: swap(done.result) }
}

/**
 * Ref values between the door and storage: the door names entries by bundle id, storage by Convex id. `toStored` maps
 * the refs of door input through the resolver of an entry id and refuses one that names no entry of the field's brick;
 * otherwise stored refs become bundle ids.
 */
async function mappedRefs(ctx: QueryCtx, actor: Actor, fields: Fields, data: Record<string, Json>, toStored: boolean): Promise<Record<string, Json>> {
  const map = new Map<string, string>()
  for (const { to, id } of refIdsIn(fields, data as Data)) {
    if (map.has(id)) continue
    const row = toStored ? await entryByBundleId(ctx, actor.site, id) : await entryRow(ctx, actor, id)
    // Door input names a ref as it names an entry (R3): an unknown id, or the Convex id of a named entry, is refused here.
    if (toStored && row?.brick !== to) fail('NOT_FOUND', 'errors.noEntryWithId', { id })
    if (row && row.brick === to) map.set(id, toStored ? row._id : bundleIdOf(row))
  }
  return map.size ? remapEntryRefs(fields, data, map) : data
}

async function entryRow(ctx: QueryCtx, actor: Actor, stored: string): Promise<Doc<'entries'> | null> {
  const id = ctx.db.normalizeId('entries', stored)
  const row = id ? await ctx.db.get(id) : null
  return row && row.site === actor.site._id ? row : null
}

/** The entry of a single brick; undefined for a collection. */
async function singleOf(ctx: QueryCtx, actor: Actor, brick: string): Promise<Doc<'entries'> | undefined> {
  const entry = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', actor.site._id).eq('brick', brick)).first()
  return entry?.kind === 'single' ? entry : undefined
}

/** The newest change row of an entry: the one the operation just wrote. */
function lastChangeOf(ctx: QueryCtx, entry: Id<'entries'>) {
  return ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry)).order('desc').first()
}

function newRowId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => alphabet[b % alphabet.length]).join('')
}

// ---- Tools that only read: search, an old version, a file's uses, the link check, the caller's proposals. ----

const text = (value: Json | undefined, what: string): string => {
  if (typeof value !== 'string' || !value.trim()) fail('INVALID', 'errors.fieldMissing', { what })
  return value
}

/** ginko_search: the shared search (lib/search.ts). Drafts and ended entries are found too; each hit has its status as in ginko_read. */
async function searchEntries(ctx: QueryCtx, actor: Actor, input: Record<string, Json>) {
  const query = text(input.query, 'query')
  const brick = typeof input.brick === 'string' ? input.brick : undefined
  const limit = Math.min(Math.max(Math.floor(typeof input.limit === 'number' ? input.limit : 10), 1), SEARCH_MAX)
  const hits = await searchAll(ctx, actor, { query, brick, limit })
  const rows = (await Promise.all(hits.map((hit) => ctx.db.get(hit.entry as Id<'entries'>)))).filter((row) => row !== null)
  const statuses = await statusesOf(ctx, actor, rows)
  return hits.map((hit) => ({ entry: hit.entry, brick: hit.brick, label: hit.label, snippet: hit.snippet, ...statuses.get(hit.entry) }))
}

/** ginko_check_links: the core link checker over the current content in every language, plus a scan for unsafe link targets. */
async function checkSiteLinks(ctx: QueryCtx, actor: Actor, input: Record<string, Json>) {
  const schema = actor.site.schema as Schema
  const only = typeof input.brick === 'string' ? input.brick : undefined
  if (only !== undefined && !Object.hasOwn(schema.bricks, only)) fail('INVALID', 'errors.brickNotFoundSeeOverview', { only })
  // Every live entry, also one that ended: its links go online again when its end date moves (D111).
  const bundles = await Promise.all(schema.locales.map((locale) => bundleOf(ctx, actor.site, locale, { keepEnded: true })))
  // The platform knows no files of the site's public folder, so a path that matches no entry or page is reported.
  const issues = checkLinks(bundles, schema, { files: () => false })
  const out = new Map<string, { entry: string | null; brick: string; label: string; field: string; link: string; reason: string; severity: string; locales: string[] }>()
  const labels = new Map<string, { entry: string | null; label: string }>()
  const entryOfIssue = async (brick: string, id: string | undefined) => {
    const known = labels.get(`${brick}\n${id}`)
    if (known) return known
    // The issue names the entry by its bundle id; a single by its brick key.
    const row = await entryByBundleId(ctx, actor.site, id ?? brick)
    const value = { entry: row?._id ?? null, label: row ? labelOf(schema, brick, row.data as Data) : brick }
    labels.set(`${brick}\n${id}`, value)
    return value
  }
  const add = async (brick: string, id: string | undefined, field: string, link: string, reason: string, severity: string, locale: string) => {
    const at = await entryOfIssue(brick, id)
    const key = `${at.entry}\n${field}\n${link}\n${reason}`
    const seen = out.get(key)
    if (seen) { if (!seen.locales.includes(locale)) seen.locales.push(locale) } else out.set(key, { ...at, brick, field, link, reason, severity, locales: [locale] })
  }
  for (const issue of issues) await add(issue.brick, issue.id, issue.field, issue.href, issue.message, issue.severity, issue.locale)
  for (const [key, def] of Object.entries(schema.bricks)) {
    if (def.retired) continue
    const rows = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', actor.site._id).eq('brick', key)).collect()
    for (const row of rows) {
      if (row.deletedAt) continue
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.type !== 'markdown' || field.retired) continue
        for (const markdown of searchTexts(field, (row.data as Data)[name])) {
          for (const href of linksIn(markdown)) if (!isSafeHref(href)) await add(key, bundleIdOf(row), name, href, `Unsafe link: ${href.split(':')[0]}: is not allowed.`, 'error', schema.locales[0]!)
        }
      }
    }
  }
  return [...out.values()].filter((i) => !only || i.brick === only)
}

/** The lookup tools of the door: one query, so the HTTP layer needs a single call. Each runs with the person's rights. */
export const lookup = internalQuery({
  args: { key: v.id('agentKeys'), name: v.string(), args: v.record(v.string(), v.any()) },
  handler: async (ctx, { key, name, args }): Promise<{ text: string; result: Json }> => {
    const actor = await actorOrFail(ctx, key)
    return withBundleIds(ctx, actor, await lookupAs(ctx, actor, name, args as Record<string, Json>))
  },
})

async function lookupAs(ctx: QueryCtx, actor: Actor, name: string, input: Record<string, Json>): Promise<{ text: string; result: Json }> {
  switch (name) {
    case 'ginko_search': {
      const hits = await searchEntries(ctx, actor, input)
      return { text: hits.length ? `${hits.length} hits.` : 'Nothing found.', result: hits }
    }
    case 'ginko_version_at': {
      const { entry, task } = await revertTaskFor(ctx, actor, text(input.entry, 'entry'), text(input.change, 'change'))
      const version = await versionAtAs(ctx, actor, { entry: entry._id, change: text(input.change, 'change'), task })
      return { text: 'This is how the entry looked after that change.', result: { ...version, diff: version.diff as unknown as Json } }
    }
    case 'ginko_file_usage': {
      const usage = await usageAs(ctx, actor, text(input.file, 'file'))
      const used = usage.usedIn.map((u) => ({ entry: u.entry, brick: u.brick, label: u.title, paths: u.paths, missingAlt: u.missingAlt, ...(u.deleted ? { deleted: true } : {}) }))
      return { text: used.length ? `The file “${usage.name}” is used in ${used.length} entries.` : `The file “${usage.name}” is not used anywhere.`, result: { file: usage.file, name: usage.name, usedIn: used } }
    }
    case 'ginko_check_links': {
      const links = await checkSiteLinks(ctx, actor, input)
      return { text: links.length ? `${links.length} link problems.` : 'No broken or unsafe links found.', result: links }
    }
    case 'ginko_schema': {
      if (!isBuilder(actor)) break
      const bricks = schemaOf(actor, input.brick)
      return { text: `The fields of ${bricks.length === 1 ? `“${bricks[0]!.brick}”` : `${bricks.length} bricks`}, in the form ginko_write takes them.`, result: bricks as unknown as Json }
    }
    case 'ginko_proposals': {
      const wanted = typeof input.status === 'string' ? input.status : undefined
      if (wanted !== undefined && !(PROPOSAL_STATUS as readonly string[]).includes(wanted)) fail('INVALID', 'errors.unknownState', { wanted })
      const rows = await ownAs(ctx, actor, wanted as Doc<'proposals'>['status'] | undefined)
      const schema = actor.site.schema as Schema
      const mine = rows.map((p) => ({
        proposal: p.proposal, status: p.status, sentence: lineFor(p, schema), op: p.op, brick: p.brick, entry: p.entry, via: p.via,
        createdAt: new Date(p.createdAt).toISOString(), reason: p.reason, change: p.change,
      }))
      const waiting = mine.filter((p) => p.status === 'open').length
      return { text: waiting ? `${waiting} proposals wait for approval.` : 'Nothing waits for approval.', result: mine }
    }
  }
  fail('FORBIDDEN', 'errors.toolNotFoundOrNotYours', { name })
}

/**
 * ginko_read: the brick as the website resolves it in the asked language, with the brick's drafts and ended entries
 * resolved the same way (`bundleOf` lets a draft through by its stored data, `keepEnded` keeps an ended one). Any member
 * may see them, as in the Studio's list. Each item carries the core status (`statusesOf`, the Studio's own); a draft has
 * no address yet and carries what it still lacks (`notes`). An online entry keeps its published values: `waiting`
 * says when unpublished changes wait. Null for a brick the site does not have.
 */
export const read = internalQuery({
  args: { key: v.id('agentKeys'), brick: v.string(), locale: v.string() },
  handler: async (ctx, { key, brick, locale }): Promise<{ locale: string; mainLocale: string; brick: Json } | null> => {
    const actor = await actorOrFail(ctx, key)
    const schema = actor.site.schema as Schema
    if (!Object.hasOwn(schema.bricks, brick)) return null
    const def = schema.bricks[brick]!
    const rows = await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', brick).eq('deletedAt', undefined)).collect()
    const drafts = new Map(rows.filter((row) => row.state === 'draft').map((row) => [row._id as string, row.data as Record<string, Json>]))
    const bundle = await bundleOf(ctx, actor.site, locale, { overrides: drafts, keepEnded: true })
    const served = bundle.bricks[brick]
    if (!served) return null
    const statuses = await statusesOf(ctx, actor, rows)
    const rowOf = new Map(rows.map((row) => [bundleIdOf(row), row]))
    const notesOf = async (row: Doc<'entries'>) => {
      const data = row.data as Data
      const { errors, warnings } = await validate(schema, brick, withPublishedOn(schema, brick, data), { mode: 'draft', ...(await lookupsFor(ctx, actor.site._id, def.fields, data)) })
      const notes = [...errors, ...warnings].map((issue) => ({ path: issue.path, message: coreMessage('en', issue.key, issue.params) }))
      return notes.length ? { notes } : {}
    }
    if (served.kind === 'single') {
      const row = rows[0]
      return { locale: bundle.locale, mainLocale: bundle.mainLocale, brick: { ...served, ...(row ? statuses.get(row._id) : {}) } as unknown as Json }
    }
    const items = await Promise.all(served.items.map(async (item) => {
      const row = rowOf.get(item.id)
      const status = row ? statuses.get(row._id) : undefined
      if (!row || status?.status !== 'draft') return { ...item, ...status }
      const { urls: _, ...rest } = item
      return { ...rest, ...status, ...await notesOf(row) }
    }))
    return { locale: bundle.locale, mainLocale: bundle.mainLocale, brick: { ...served, items } as unknown as Json }
  },
})

/**
 * ginko_read in another language: the outdated translations per entry, which the bundle delivers as they are (D6).
 * Only the entries ginko_read lists: not removed, not left out of this language; drafts too.
 */
export const stale = internalQuery({
  args: { key: v.id('agentKeys'), brick: v.string(), locale: v.string() },
  handler: async (ctx, { key, brick, locale }): Promise<Record<string, string[]>> => {
    const actor = await actorOrFail(ctx, key)
    const schema = actor.site.schema as Schema
    const out: Record<string, string[]> = {}
    if (!Object.hasOwn(schema.bricks, brick)) return out
    const rows = await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', brick).eq('deletedAt', undefined)).collect()
    for (const row of rows) {
      const status = leafStatus(schema, brick, row, locale)
      // Keyed like the items of the bundle it comes with (`ginko_read`).
      if (status.page !== 'hidden' && status.outdated.length) out[bundleIdOf(row)] = status.outdated
    }
    return out
  },
})

/**
 * Whether a task tool takes `publish`: a create or edit task whose save can go online at once. Not a remove; not a
 * period task, whose press always goes online; not a task with an end or for today only, whose values are a dated
 * change that is never published by hand (D125).
 */
const offersPublish = (tool: TaskTool) => {
  const shape = taskShape(tool.task)
  return tool.task.kind !== 'remove' && shape.time !== 'period' && !shape.ends
}

/** `from` of a write tool: absent or a day; the operation checks the day itself. */
function fromArg(value: Json | undefined): string | undefined {
  if (value !== undefined && typeof value !== 'string') fail('INVALID', 'errors.dayInvalid')
  return value
}

/** When a write shows on the website. */
const liveText = () => 'Live on the website in about a minute.'

/**
 * The sentence for the person after a save-like write: proposed, unchanged, or done with the change to undo. `draft`: the
 * entry is a draft, so the sentence names what it still lacks (`lacksText`).
 */
function savedAs(result: Json, label: string, draft = false, today?: string): { text: string; result: Json } {
  if (proposed(result)) return { text: proposedText(result), result }
  // A save of a draft keeps it a draft (no day and no unpublished changes apply to one): it is not on the website.
  const done = result as { change?: string; pending?: boolean; from?: string }
  if (draft && done.change && done.from === undefined && done.pending === undefined) {
    return { text: `Done: ${label}. The entry is a draft and not on the website; the person publishes it in the platform.${lacksText(result)} To undo: ginko_undo with change ${done.change}.`, result }
  }
  if (draft) {
    const saved = savedAs(result, label, false, today)
    return { ...saved, text: `${saved.text}${lacksText(result)}` }
  }
  const { change, pending, from, until, dated } = result as { change?: string; pending?: boolean; from?: string; until?: string; dated?: string | null }
  // A change with an end lies over the entry for its days only.
  if (from !== undefined && until !== undefined && change && dated !== null) {
    const when = from === until ? `on ${from}` : `from ${from} to ${until}`
    const shows = today !== undefined && from <= today ? `${liveText()} ` : ''
    return { text: `Done: ${label} ${when}. ${shows}After that the entry has its normal values again. The person can change or cancel it in the platform.`, result }
  }
  // A dated change (D125): nothing changes on the website before its day. Values the entry has on that day anyway
  // take the change of that day away (`dated: null`).
  if (from !== undefined && change && dated === null) return { text: `Removed the planned change from ${from}: ${label} has these values on that day anyway, so nothing waits for that day any more.`, result }
  if (from !== undefined && change) return { text: `Planned: ${label}. On the website from ${from}; until then it keeps the values it has. The person can move or cancel the change in the platform.`, result }
  // A save of a published entry waits as unpublished changes unless `publish` (lib/pending.ts).
  if (pending !== undefined) {
    return {
      text: pending ? `Saved: ${label}. Not on the website yet: the change waits as an unpublished change until the person publishes it in the platform.` : `Saved: ${label}. It matches the published version again, so nothing waits to be published.`,
      result,
    }
  }
  return {
    text: change ? `Done: ${label}. ${liveText()} To undo: ginko_undo with change ${change}.` : 'Nothing changed: the values were already like this.',
    result,
  }
}

/**
 * What a draft still lacks before it can go online, as one sentence after its create or save: the fields of its warnings
 * (D115, D116), so the assistant tells the person instead of calling the draft done. '' when it lacks nothing.
 */
function lacksText(result: Json): string {
  const warnings = (result as { warnings?: { path: string }[] }).warnings ?? []
  const fields = [...new Set(warnings.map((w) => w.path.split('.')[0] || 'the entry'))]
  return fields.length ? ` Before it can go online, these fields still need a value or a fix: ${fields.join(', ')}.` : ''
}

/** The tool arguments as an object of the allowed shape; anything else is the assistant's mistake. */
function objectArg(value: Json | undefined, what: string): Record<string, Json> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail('INVALID', 'errors.fieldNotObject', { what })
  return value
}

/**
 * tools/call for every tool that writes. Returns the operation's result and a sentence for the person.
 * JSON-RPC ids restart with every client session, so they cannot identify a retry; the assistant's own `request_id`
 * can. With one, the whole call is an op `mcp-<request_id>`: the same call again returns the first answer and writes
 * nothing, other arguments are OP_REUSED. The operation inside always gets a new op id, as without one.
 */
export const call = internalMutation({
  args: { key: v.id('agentKeys'), name: v.string(), args: v.record(v.string(), v.any()) },
  handler: async (ctx, { key, name, args }): Promise<{ text: string; result: Json }> => {
    const person = await actorOrFail(ctx, key)
    const { request_id: requestId, ...rest } = args as Record<string, Json>
    if (requestId === undefined) return withBundleIds(ctx, person, await callOnce(ctx, person, name, rest))
    if (typeof requestId !== 'string') fail('INVALID', 'errors.actionIdInvalid')
    // The op hash covers the tool and its arguments, so a retry with other input is OP_REUSED.
    const op = { opId: `mcp-${requestId}`, name, args: rest }
    // Mapped after the replay too, so a retry names the entry by its id of now.
    return withBundleIds(ctx, person, await idempotent(ctx, person, op, () => callOnce(ctx, person, name, rest)))
  },
})

/** One tools/call that writes. `propose: true` makes it a proposal through the policy (`forceProposal`), never a second write path. */
async function callOnce(ctx: MutationCtx, person: Actor, name: string, args: Record<string, Json>): Promise<{ text: string; result: Json }> {
  const { propose: ask, ...input } = args
  if (ask !== undefined && typeof ask !== 'boolean') fail('INVALID', 'errors.proposeTrueFalse')
  const actor: Actor = ask === true ? { ...person, forceProposal: true } : person
  const opId = crypto.randomUUID()

  if (name === 'ginko_undo') {
    if (input.change !== undefined && input.proposal !== undefined) fail('INVALID', 'errors.undoChangeOrProposal')
    return input.proposal !== undefined ? withdrawThroughDoor(ctx, person, input.proposal) : undoThroughDoor(ctx, person, input.change, opId)
  }
  if (BUILDER_TOOLS.has(name)) {
    if (!isBuilder(person)) fail('FORBIDDEN', 'errors.toolNotFoundOrNotYours', { name })
    if (name === 'ginko_write') return writeThroughDoor(ctx, actor, input, opId)
    if (name === 'ginko_create') return createThroughDoor(ctx, actor, input, opId)
    // A batch has no `propose`: with review on, every item becomes a proposal of its own anyway.
    if (name === 'ginko_import' && ask === undefined) return importThroughDoor(ctx, person, input, opId)
    fail('INVALID', 'errors.unknownOption', { unknown: name === 'ginko_import' ? 'propose' : name })
  }
  if (name === 'ginko_revert' || name === 'ginko_translate' || name === 'ginko_draft') {
    if (!fixedTools(person).some((t) => t.name === name)) fail('FORBIDDEN', 'errors.toolNotFoundOrNotYours', { name })
    if (name === 'ginko_revert') return revertThroughDoor(ctx, actor, input, opId)
    return name === 'ginko_translate' ? translateThroughDoor(ctx, actor, input, opId) : draftThroughDoor(ctx, actor, input, opId)
  }
  return taskThroughDoor(ctx, actor, name, input, opId)
}

async function taskThroughDoor(ctx: MutationCtx, actor: Actor, name: string, input: Record<string, Json>, opId: string): Promise<{ text: string; result: Json }> {
  const schema = actor.site.schema as Schema
  const site = actor.site.slug
  const tool = taskTools(actor).find((t) => t.name === name)
  if (!tool) fail('FORBIDDEN', 'errors.toolNotFoundOrNotYours', { name })
  const brick = schema.bricks[tool.brick]!
  const offered = await inputSchemaOf(ctx, actor, tool)
  const days = taskDays(tool.task)
  const unknown = Object.keys(input).filter((k) => !Object.hasOwn(offered.properties, k) && !(k === 'publish' && offersPublish(tool)) && !Object.hasOwn(days.properties, k))
  if (unknown.length) fail('INVALID', 'errors.unknownOption', { unknown: unknown.join(', ') })
  if (tool.task.kind === 'period') return periodThroughDoor(ctx, actor, tool, input, opId)
  // The day inputs are only those the task offers: a brick may have a field called `name`.
  const dayKeys = Object.keys(days.properties)
  const { entry: picked, confirm, publish: rawPublish, ...rest } = input
  const values = Object.fromEntries(Object.entries(rest).filter(([k]) => !dayKeys.includes(k)))
  const publish = publishArg(rawPublish)
  const dated = datedArgs(schema, tool, rest)
  const main = schema.locales[0]!
  // Prefilled values count when the assistant leaves a field out: the tool offers them as defaults.
  if (tool.task.kind === 'create') {
    const data = { ...await prefillOf(ctx, actor, tool), ...await mappedRefs(ctx, actor, brick.fields, fromToolInput(brick.fields, values, { mainLocale: main, currency: schema.currency, newRowId }), true) }
    const result = await createAs(ctx, actor, { site, opId, task: tool.ref, brick: tool.brick, data, ...(publish ? { publish: {} } : {}) })
    if (proposed(result)) return { text: proposedText(result), result }
    const { entry: id, state } = result as { entry: Id<'entries'>; state: 'draft' | 'live' }
    // Without `publish` the new entry is a draft (SPEC 15); publishing it stays with the person in the platform.
    const where = state === 'draft' ? 'Saved as a draft, not on the website yet. The person publishes it in the platform.' : liveText()
    const change = await lastChangeOf(ctx, id)
    const lacks = state === 'draft' ? lacksText(result) : ''
    return notingCopies(ctx, actor, brick.fields, values, { text: `Done: ${labelIn(tool.task.label, main, main)}. New entry ${id}. ${where}${lacks} To undo: ginko_undo with change ${change?._id}.`, result: { ...(result as object), change: change?._id ?? null } })
  }

  const entry = await targetOf(ctx, actor, tool.brick, picked)
  if (tool.task.kind === 'remove') {
    if (confirm !== true) fail('INVALID', 'errors.removeNeedsConfirm')
    const result = await removeAs(ctx, actor, { site, opId, task: tool.ref, entry: entry._id, lifeRev: entry.lifeRev })
    if (proposed(result)) return { text: proposedText(result), result }
    // The same warning as the platform's remove dialog: entries that point at it show without it now.
    const uses = await usesOfEntry(ctx, actor, entry)
    const note = uses.length ? ` Note: ${uses.length} ${uses.length === 1 ? 'entry pointed' : 'entries pointed'} at it (${uses.map((u) => `“${u.title}”`).join(', ')}); they now show without it until it is restored.` : ''
    return { text: `Removed. The person can restore it in the platform for 30 days.${note}`, result }
  }

  const taskFields = tool.task.fields
  const stored = entry.data as Record<string, Json>
  // The task opens on the entry as the Studio's sheet does: its presets resolved on the entry (`prefill`, so a closure
  // day already set stays).
  const prefill = await prefillOf(ctx, actor, tool, entry._id)
  const fields = {
    ...Object.fromEntries(Object.entries(prefill).filter(([k]) => taskFields.includes(k))),
    ...await mappedRefs(ctx, actor, brick.fields, fromToolInput(Object.fromEntries(taskFields.map((f) => [f, brick.fields[f]!])), values, { mainLocale: main, currency: schema.currency, stored, newRowId }), true),
  }
  // A task that only sets fixed values ("Gericht heute aus") asks no field: the save adds them (`taskSet`).
  if (!Object.keys(fields).length && !Object.keys(taskSet(schema, tool.ref)).length) fail('INVALID', 'errors.nothingToChange')
  // The assistant acts on the state it just read, so the current revision is its base.
  const result = await saveAs(ctx, actor, { site, opId, task: tool.ref, entry: entry._id, baseRev: entry.rev, fields, locale: main, ...(publish ? { publish: true as const } : {}), ...dated })
  return notingCopies(ctx, actor, brick.fields, values, savedAs(result, labelIn(tool.task.label, main, main), entry.state === 'draft', todayIn(schema.timeZone)))
}

/**
 * The days of a task tool's save, from the inputs `taskDays` offers: a planned change (`from`); a task with an end
 * (`from` and `until`, both required: "for one day, the same day twice"; `yearly` and `name` when asked); a today-only
 * task gets today for both days, as the Studio's press sends. The save checks the days against the task itself
 * (`refuseTaskWithoutDay`, `checkDay`, `checkUntil`).
 */
function datedArgs(schema: Schema, tool: TaskTool, input: Record<string, Json>): { from?: string; until?: string; yearly?: true; name?: string } {
  const shape = taskShape(tool.task)
  const name = shape.name ? textArg(input.name, 'name') : undefined
  const named = name !== undefined ? { name } : {}
  if (shape.time === 'today') {
    const today = todayIn(schema.timeZone)
    return { from: today, until: today, ...named }
  }
  if (shape.time !== 'days') return {}
  if (!shape.ends) return { ...(input.from !== undefined ? { from: dayArg(input.from) } : {}) }
  if (input.from === undefined || input.until === undefined) fail('INVALID', 'errors.taskNeedsDays')
  if (input.yearly !== undefined && typeof input.yearly !== 'boolean') fail('INVALID', 'errors.unknownOption', { unknown: 'yearly' })
  return { from: dayArg(input.from), until: dayArg(input.until), ...(shape.yearly && input.yearly === true ? { yearly: true as const } : {}), ...named }
}

/**
 * A period task through the door: the same press as the Studio's sheet (`savePeriodAs`). The assistant names the week by
 * any day inside it (`day`), so it cannot write a week it did not mean: a day outside the week the task writes now is
 * refused with that week. What the sheet showed (`seen`) is the week's entry as this mutation reads it. The answer
 * names the week it wrote.
 */
async function periodThroughDoor(ctx: MutationCtx, actor: Actor, tool: TaskTool, input: Record<string, Json>, opId: string): Promise<{ text: string; result: Json }> {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const { brickKey, brick, repeats, task } = periodTaskOf(schema, tool.ref)
  const { day: rawDay, ...values } = input
  const day = dayArg(rawDay)
  if (!isDate(day)) fail('INVALID', 'errors.dayInvalid')
  const period = periodOfTask(schema, repeats, task)
  if (day < period.start || day > period.end) fail('INVALID', 'errors.periodDayOutside', periodParams(period).params)
  const fields = Object.fromEntries(periodFields(brick, repeats, task).map((key) => [key, brick.fields[key]!]))
  const rows = await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', brickKey).eq('deletedAt', undefined)).collect()
  const week = rows.find((row) => periodStartOf(schema, repeats, row) === period.start)
  const data = await mappedRefs(ctx, actor, brick.fields, fromToolInput(fields, values, { mainLocale: main, currency: schema.currency, ...(week ? { stored: week.data as Record<string, Json> } : {}), newRowId }), true)
  const result = await savePeriodAs(ctx, actor, {
    site: actor.site.slug, opId, task: tool.ref, period: period.start, fields: data,
    seen: week ? { entry: week._id, rev: week.rev, lifeRev: week.lifeRev } : null,
  })
  const wrote = { from: period.start, until: period.end }
  if (proposed(result)) return { text: proposedText(result, ` It is for the week from ${wrote.from} to ${wrote.until}.`), result: { ...(result as object), period: wrote } }
  const id = (result as { entry?: Id<'entries'> }).entry ?? week?._id
  const change = id ? await lastChangeOf(ctx, id) : null
  return notingCopies(ctx, actor, brick.fields, values, {
    text: `Done: ${labelIn(task.label, main, main)}, the week from ${wrote.from} to ${wrote.until}. ${liveText()}${change ? ` To undo: ginko_undo with change ${change._id}.` : ''}`,
    result: { ...(result as object), period: wrote, change: change?._id ?? null },
  })
}

/** A day input: a string; the save checks the day itself. */
function dayArg(value: Json | undefined): string {
  if (typeof value !== 'string') fail('INVALID', 'errors.dayInvalid')
  return value
}

/** An optional text input of the door (a change's `name`): absent or a string. */
function textArg(value: Json | undefined, key: string): string | undefined {
  if (value !== undefined && typeof value !== 'string') fail('INVALID', 'errors.unknownOption', { unknown: key })
  return value
}

/** `publish` of a write tool: absent or a boolean. */
function publishArg(value: Json | undefined): boolean {
  if (value !== undefined && typeof value !== 'boolean') fail('INVALID', 'errors.unknownOption', { unknown: 'publish' })
  return value === true
}

/** ginko_import collects the copies of all its items here and reads the facts once. */
interface CopyBatch { copies: FactCopyFound[]; facts: () => Promise<StudioFact[]> }

/**
 * `done` with a note when the Markdown it wrote copies fact values (facts.ts), so the assistant quotes the facts instead.
 * With `batch` (ginko_import), the copies go there and the import names them once for all items.
 */
async function notingCopies(ctx: MutationCtx, actor: Actor, fields: Fields, values: Record<string, Json>, done: { text: string; result: Json }, batch?: CopyBatch): Promise<{ text: string; result: Json }> {
  const found = await factCopiesIn(ctx, actor.site, fields, values, batch?.facts)
  if (batch) {
    batch.copies.push(...found)
    return done
  }
  const note = factCopyNote(found)
  return note ? { ...done, text: `${done.text} ${note}` } : done
}

/** ginko_translate: foreign-language texts through the normal save with `locale`; only whole texts of translatable fields. */
async function translateThroughDoor(ctx: MutationCtx, actor: Actor, input: Record<string, Json>, opId: string): Promise<{ text: string; result: Json }> {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const asked = input.locale
  const locale = schema.locales.find((l) => l === asked)
  if (!locale) fail('INVALID', 'errors.languageNotSetUpAvailable', { asked: String(asked), locales: schema.locales.slice(1).join(', ') })
  if (locale === main) fail('INVALID', 'errors.mainLanguageChangeViaTasks', { main })
  const unknown = Object.keys(input).filter((k) => !['entry', 'locale', 'fields', 'confirm', 'publish'].includes(k))
  if (unknown.length) fail('INVALID', 'errors.unknownOption', { unknown: unknown.join(', ') })
  if (typeof input.entry !== 'string') fail('INVALID', 'errors.entryIdMissing')
  const entry = await doorEntryOf(ctx, actor, input.entry)
  const brick = schema.bricks[entry.brick]
  if (!brick) fail('INVALID', 'errors.brickNoLongerEditable')
  const values = input.fields === undefined ? {} : objectArg(input.fields, 'fields')
  const confirm = input.confirm === undefined ? [] : input.confirm
  if (!Array.isArray(confirm) || confirm.some((c) => typeof c !== 'string')) fail('INVALID', 'errors.confirmMustBeFieldList')
  for (const key of [...Object.keys(values), ...confirm as string[]]) {
    const field = Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
    if (!field || field.retired || !isTranslatable(field) || field.type === 'slug') fail('INVALID', 'errors.fieldNotTranslatable', { key }, { field: key })
  }
  if (!Object.keys(values).length && !confirm.length) fail('INVALID', 'errors.nothingToTranslate')
  for (const [key, value] of Object.entries(values)) if (value !== null && typeof value !== 'string') fail('INVALID', 'errors.fieldNeedsText', { key }, { field: key })
  // The text is stored under the target language; `locale` keeps every other language as it is.
  const fields = fromToolInput(brick.fields, values, { mainLocale: locale, currency: schema.currency, stored: entry.data as Record<string, Json>, newRowId })
  const roots = [...new Set([...Object.keys(fields), ...confirm as string[]])]
  const label = `Translation (${locale}): ${roots.map((k) => labelIn(brick.fields[k]!.label, main, main)).join(', ')}`
  const result = await saveAs(ctx, actor, {
    site: actor.site.slug, opId, task: taskFor(actor, entry.brick, 'edit', roots, entry), entry: entry._id, baseRev: entry.rev, fields, locale,
    ...(confirm.length ? { confirm: confirm as string[] } : {}), ...(publishArg(input.publish) ? { publish: true as const } : {}),
  })
  return savedAs(result, label, entry.state === 'draft')
}

/** ginko_draft: a new draft in a collection; never live (the create is a draft, so no review applies). */
async function draftThroughDoor(ctx: MutationCtx, actor: Actor, input: Record<string, Json>, opId: string): Promise<{ text: string; result: Json }> {
  const schema = actor.site.schema as Schema
  const brickKey = input.brick
  if (typeof brickKey !== 'string' || !draftBricks(actor).includes(brickKey)) fail('INVALID', 'errors.brickHasNoDrafts', { brick: String(brickKey) })
  const brick = schema.bricks[brickKey]!
  const values = objectArg(input.fields, 'fields')
  const unknown = Object.keys(values).filter((k) => !Object.hasOwn(brick.fields, k) || brick.fields[k]!.retired || brick.fields[k]!.type === 'slug')
  if (unknown.length) fail('INVALID', 'errors.unknownOption', { unknown: unknown.join(', ') })
  const data = await mappedRefs(ctx, actor, brick.fields, fromToolInput(brick.fields, values, { mainLocale: schema.locales[0]!, currency: schema.currency, newRowId }), true)
  const result = await createAs(ctx, actor, { site: actor.site.slug, opId, task: taskFor(actor, brickKey, 'create'), brick: brickKey, data })
  const { entry: id } = result as { entry: Id<'entries'> }
  const change = await lastChangeOf(ctx, id)
  return {
    text: `Saved as a draft, not on the website yet. New entry ${id}. The person publishes it in the platform.${lacksText(result)} To undo: ginko_undo with change ${change?._id}.`,
    result: { ...(result as object), change: change?._id ?? null },
  }
}

/**
 * The task a revert of this change goes through: none for owners and admins (a full revert), else the staff task. The fields a later change touched are the ones a revert can write: a
 * staff task must cover them. `ginko_version_at` and `ginko_revert` both ask here, so the preview shows what the save writes.
 */
async function revertTaskFor(ctx: QueryCtx, actor: Actor, id: string, changeId: string) {
  const entry = await doorEntryOf(ctx, actor, id)
  // Owners and admins revert in full, with no task, as the Studio does for managers (ChangeRows.vue).
  if (actor.role !== 'staff') return { entry, task: undefined }
  const { fields } = await versionAtAs(ctx, actor, { entry: entry._id, change: changeId })
  return { entry, task: taskFor(actor, entry.brick, 'edit', fields, entry) }
}

/** ginko_revert: `entries.revert` (a normal save, so rights, review and undo apply). */
async function revertThroughDoor(ctx: MutationCtx, actor: Actor, input: Record<string, Json>, opId: string): Promise<{ text: string; result: Json }> {
  if (typeof input.entry !== 'string' || typeof input.change !== 'string') fail('INVALID', 'errors.entryAndChangeIdRequired')
  const { entry, task } = await revertTaskFor(ctx, actor, input.entry, input.change)
  const result = await revertAs(ctx, actor, { site: actor.site.slug, opId, task, entry: entry._id, change: input.change })
  return savedAs(result, 'Back to the earlier state', entry.state === 'draft')
}

/** ginko_undo with `proposal`: takes back an open proposal this key made, as its author does in the platform. */
async function withdrawThroughDoor(ctx: MutationCtx, actor: Actor, raw: Json): Promise<{ text: string; result: Json }> {
  const id = typeof raw === 'string' ? ctx.db.normalizeId('proposals', raw) : null
  const p = id ? await ctx.db.get(id) : null
  if (!p || p.site !== actor.site._id || p.status !== 'open' || p.agentKey === undefined || p.agentKey !== actor.agentKey) fail('INVALID', 'errors.proposalNotOpenForKey')
  return { text: 'Taken back: the proposal is gone and the person no longer sees it.', result: await withdrawAs(ctx, actor, p) }
}

async function undoThroughDoor(ctx: MutationCtx, actor: Actor, raw: Json | undefined, opId: string): Promise<{ text: string; result: Json }> {
  const id = typeof raw === 'string' ? ctx.db.normalizeId('changes', raw) : null
  const change = id ? await ctx.db.get(id) : null
  if (!change || change.site !== actor.site._id) fail('NOT_FOUND', 'errors.changeNotFound')
  const site = actor.site.slug
  // A new entry is taken back by removing it, as the platform's undo button does (SPEC 4.2).
  if (change.kind === 'create' && change.entry) {
    const entry = await entryOf(ctx, actor, change.entry)
    if (entry.deletedAt || entry.rev !== change.entryRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhileNoUndo')
    const result = await removeAs(ctx, actor, { site, opId, task: taskFor(actor, change.brick, 'remove'), entry: entry._id, lifeRev: entry.lifeRev })
    if (proposed(result)) return { text: proposedText(result), result }
    // The creation counts as undone, so history no longer offers it.
    const removal = await lastChangeOf(ctx, entry._id)
    if (removal) await ctx.db.patch(change._id, { undoneBy: removal._id })
    return { text: 'Undone: the entry is removed.', result }
  }
  const entry = change.entry ? await ctx.db.get(change.entry) : null
  const result = await undoAs(ctx, actor, { site, opId, task: taskFor(actor, change.brick, 'edit', change.fields ?? [], entry), change: change._id })
  return { text: `Undone: ${lineFor(change, actor.site.schema as Schema)}.`, result }
}

// ---- Builder tools (owners and admins): the schema, any field, new entries, batches. ----

/** Where the person opens an entry (or a single brick) in the Studio; undefined when the platform address is not set. */
function studioLink(actor: Actor, brick: string, entry?: string): string | undefined {
  const base = process.env.SITE_URL?.replace(/\/$/, '')
  return base ? `${base}/s/${actor.site.slug}/all/${brick}${entry ? `/${entry}` : ''}` : undefined
}

/** A live brick by key, or an error that names the closest key. */
function brickOf(actor: Actor, raw: Json | undefined): { key: string; def: Schema['bricks'][string] } {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  if (typeof raw === 'string' && Object.hasOwn(schema.bricks, raw) && !schema.bricks[raw]!.retired) return { key: raw, def: schema.bricks[raw]! }
  const live = Object.entries(schema.bricks).filter(([, b]) => !b.retired).map(([key, b]) => ({ key, label: labelIn(b.label, main, main) }))
  const near = suggest(String(raw ?? ''), live)
  if (near.length) fail('INVALID', 'errors.unknownBrickDidYouMean', { brick: String(raw), suggestion: near.join(', ') })
  fail('INVALID', 'errors.brickNotFoundSeeOverview', { only: String(raw) })
}

/**
 * Every name in `values` must be a live, writable field, also inside the rows of a list; else the error names the
 * closest one. Without this check `fromToolInput` drops an unknown name and the save reports success for nothing.
 */
function checkFields(actor: Actor, key: string, def: Schema['bricks'][string], values: Record<string, Json>) {
  const main = (actor.site.schema as Schema).locales[0]!
  const check = (fields: Schema['bricks'][string]['fields'], given: Record<string, Json>, at: string) => {
    const writable = Object.entries(fields).filter(([, f]) => !f.retired && f.type !== 'slug')
    for (const [name, value] of Object.entries(given)) {
      const field = writable.find(([k]) => k === name)?.[1]
      const path = `${at}${name}`
      if (field) {
        if (field.type === 'list' && Array.isArray(value)) value.forEach((row, i) => { if (typeof row === 'object' && row !== null && !Array.isArray(row)) check(field.of, row, `${path}[${i}].`) })
        if (field.type === 'rows' && typeof value === 'object' && value !== null && !Array.isArray(value)) for (const [row, cells] of Object.entries(value)) { if (typeof cells === 'object' && cells !== null && !Array.isArray(cells)) check(field.of, cells, `${path}.${row}.`) }
        continue
      }
      const near = suggest(name, writable.map(([k, f]) => ({ key: k, label: labelIn(f.label, main, main) })))
      if (near.length) fail('INVALID', 'errors.unknownFieldDidYouMean', { field: path, brick: key, suggestion: near.join(', ') }, { field: path })
      fail('INVALID', 'errors.unknownField', { field: path, brick: key }, { field: path })
    }
  }
  check(def.fields, values, '')
}

function onlyKeys(input: Record<string, Json>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k))
  if (unknown.length) fail('INVALID', 'errors.unknownOption', { unknown: unknown.join(', ') })
}

/** ginko_schema: the bricks with their fields as JSON Schema in the form the builder tools take. */
function schemaOf(actor: Actor, only: Json | undefined) {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const keys = only === undefined ? Object.keys(schema.bricks).filter((k) => !schema.bricks[k]!.retired) : [brickOf(actor, only).key]
  return keys.map((key) => {
    const def = schema.bricks[key]!
    return {
      brick: key, kind: def.kind, label: labelIn(def.label, main, main),
      ...(def.kind === 'collection' && def.route ? { route: def.route } : {}),
      input: fieldsInputSchema(def.fields, { mainLocale: main, currency: schema.currency, week: schema.week }),
    }
  })
}

/** ginko_write: any fields of an entry or single, in the main language, as the Studio saves them (no task). */
async function writeThroughDoor(ctx: MutationCtx, actor: Actor, input: Record<string, Json>, opId: string, batch?: CopyBatch): Promise<{ text: string; result: Json }> {
  onlyKeys(input, ['brick', 'entry', 'fields', 'publish', 'from'])
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const from = fromArg(input.from)
  const { key, def } = brickOf(actor, input.brick)
  const values = objectArg(input.fields, 'fields')
  checkFields(actor, key, def, values)
  const entry = await targetOf(ctx, actor, key, input.entry)
  const fields = await mappedRefs(ctx, actor, def.fields, fromToolInput(def.fields, values, { mainLocale: main, currency: schema.currency, stored: entry.data as Record<string, Json>, newRowId }), true)
  if (!Object.keys(fields).length) fail('INVALID', 'errors.nothingToChange')
  const result = await saveAs(ctx, actor, { site: actor.site.slug, opId, entry: entry._id, baseRev: entry.rev, fields, locale: main, ...(publishArg(input.publish) ? { publish: true as const } : {}), ...(from !== undefined ? { from } : {}) })
  const studio = studioLink(actor, key, def.kind === 'single' ? undefined : entry._id)
  const saved = savedAs(result, `${labelOf(schema, key, entry.data as Data)}: ${Object.keys(fields).join(', ')}`, entry.state === 'draft')
  return notingCopies(ctx, actor, def.fields, values, { text: saved.text, result: { ...(result as object), entry: entry._id, ...(studio ? { studio } : {}) } }, batch)
}

/** ginko_create: a new entry of a collection with any fields (no task). A draft unless `publish`. */
async function createThroughDoor(ctx: MutationCtx, actor: Actor, input: Record<string, Json>, opId: string, batch?: CopyBatch): Promise<{ text: string; result: Json }> {
  onlyKeys(input, ['brick', 'fields', 'publish'])
  const schema = actor.site.schema as Schema
  const { key, def } = brickOf(actor, input.brick)
  if (def.kind !== 'collection') fail('INVALID', 'errors.createNeedsCollection', { brick: key })
  const values = objectArg(input.fields, 'fields')
  checkFields(actor, key, def, values)
  const data = await mappedRefs(ctx, actor, def.fields, fromToolInput(def.fields, values, { mainLocale: schema.locales[0]!, currency: schema.currency, newRowId }), true)
  const result = await createAs(ctx, actor, { site: actor.site.slug, opId, brick: key, data, ...(publishArg(input.publish) ? { publish: {} } : {}) })
  if (proposed(result)) return notingCopies(ctx, actor, def.fields, values, { text: proposedText(result), result }, batch)
  const { entry: id, state } = result as { entry: Id<'entries'>; state: 'draft' | 'live' }
  const change = await lastChangeOf(ctx, id)
  const studio = studioLink(actor, key, id)
  const where = state === 'draft' ? `Saved as a draft, not on the website yet.${lacksText(result)}` : liveText()
  return notingCopies(ctx, actor, def.fields, values, {
    text: `Created entry ${id} in “${key}”. ${where} To undo: ginko_undo with change ${change?._id}.`,
    result: { ...(result as object), change: change?._id ?? null, ...(studio ? { studio } : {}) },
  }, batch)
}

/**
 * ginko_import: up to IMPORT_MAX writes and creates in this one mutation, so they are saved together or not at all. A
 * failing item names itself (`at`). A dry run runs every item through the real save and then throws DRY_RUN, which
 * rolls the transaction back: the check is exactly the save, not a copy of its rules.
 */
async function importThroughDoor(ctx: MutationCtx, actor: Actor, input: Record<string, Json>, opId: string): Promise<{ text: string; result: Json }> {
  onlyKeys(input, ['items', 'dry_run'])
  const items = input.items
  if (!Array.isArray(items) || !items.length) fail('INVALID', 'errors.fieldMissing', { what: 'items' })
  if (items.length > IMPORT_MAX) fail('INVALID', 'errors.importTooLarge', { max: IMPORT_MAX })
  const schema = actor.site.schema as Schema
  const results: Json[] = []
  const copies: (FactCopyFound & { item: number })[] = []
  let facts: Promise<StudioFact[]> | undefined
  const batchFacts = () => (facts ??= factsOf(ctx, actor.site))
  for (const [i, raw] of items.entries()) {
    try {
      const item = objectArg(raw, `items[${i}]`)
      const { entry, publish, ...rest } = item
      const writes = entry !== undefined || (typeof item.brick === 'string' && schema.bricks[item.brick]?.kind === 'single')
      const batch: CopyBatch = { copies: [], facts: batchFacts }
      // Each item counts from the site as the item before left it (contentRev, bytes, entryCount), not from the start.
      const now: Actor = { ...actor, site: (await ctx.db.get(actor.site._id))! }
      const done = writes
        ? await writeThroughDoor(ctx, now, { ...rest, ...(entry === undefined ? {} : { entry }), ...(publish === undefined ? {} : { publish }) }, `${opId}-${i}`, batch)
        : await createThroughDoor(ctx, now, { ...rest, ...(publish === undefined ? {} : { publish }) }, `${opId}-${i}`, batch)
      copies.push(...batch.copies.map((copy) => ({ ...copy, item: i })))
      const r = done.result as Record<string, Json>
      // A draft or an unpublished change is saved but not online (SPEC 15): the answer must not promise the website. An
      // add that waits for a yes is a draft too (A2b), but the answer counts it once, as a proposal.
      const waits = !r.proposal && (r.pending === true || r.state === 'draft')
      results.push({ item: i, op: writes ? 'write' : 'create', ...(r.entry ? { entry: r.entry } : {}), ...(r.proposal ? { proposal: r.proposal } : {}), ...(waits ? { waits: true } : {}), ...(r.studio ? { studio: r.studio } : {}) })
    } catch (error) {
      // The item that failed names itself; Convex rolls back the items before it.
      if (error instanceof ConvexError && typeof error.data === 'object' && error.data !== null) throw new ConvexError({ ...(error.data as Record<string, Json>), at: `items[${i}]` })
      throw error
    }
  }
  // The IDs of a dry run are rolled back with it, so its answer names only what each item would do.
  const rows = results as { item: number; op: string; proposal?: string; waits?: true }[]
  const note = factCopyNote(copies, (copy) => `items[${copy.item}]`)
  if (input.dry_run === true) throw new ConvexError({ code: DRY_RUN, results: rows.map((r) => ({ item: r.item, op: r.op, ...(r.proposal ? { proposed: true } : {}) })), ...(note ? { note } : {}) })
  return { text: [importText(rows), note].filter(Boolean).join(' '), result: results }
}

/** What ginko_import says: what is live now and what waits for approval (review on), never "saved" for a proposal. */
export function importText(rows: readonly { op: string; proposal?: string; waits?: true }[]): string {
  const live = rows.filter((r) => !r.proposal && !r.waits)
  const created = live.filter((r) => r.op === 'create').length
  const waiting = rows.filter((r) => r.proposal).length
  const unpublished = rows.filter((r) => r.waits).length
  const saved = live.length ? `Saved ${live.length} items (${created} new, ${live.length - created} changed). Each one is in ginko_history and can be undone there.` : ''
  const held = unpublished ? `${unpublished} items are saved but not on the website yet (new entries are drafts, changes wait unpublished); the person publishes them in the platform.` : ''
  const proposals = waiting ? `${waiting} items became proposals that wait for approval; nothing of them is on the website yet (ginko_proposals lists them).` : ''
  return [saved, held, proposals].filter(Boolean).join(' ')
}

/** ginko_upload with a URL: refuses anyone but a builder before the door fetches anything. */
export const mayUpload = internalQuery({
  args: { key: v.id('agentKeys') },
  handler: async (ctx, { key }): Promise<null> => {
    if (!isBuilder(await actorOrFail(ctx, key))) fail('FORBIDDEN', 'errors.toolNotFoundOrNotYours', { name: 'ginko_upload' })
    return null
  },
})

/** ginko_upload's first step: a one-time upload ticket for the key's person, for a library file. Builders only. */
export const uploadTicket = internalMutation({
  args: { key: v.id('agentKeys') },
  handler: async (ctx, { key }): Promise<{ ticket: string }> => {
    const actor = await actorOrFail(ctx, key)
    if (!isBuilder(actor)) fail('FORBIDDEN', 'errors.toolNotFoundOrNotYours', { name: 'ginko_upload' })
    return { ticket: await ticketFor(ctx, actor, { library: true }) }
  },
})

/**
 * `pnpm local:dev` only: makes sure the local admin has a live key with this hash on the site, so the `.mcp.json` the
 * CLI writes into the site folder works. The CLI keeps the key there and sends the same hash on every start. Not ready
 * until the admin signed in once: the sign-in creates the user.
 */
export const devKey = internalMutation({
  args: { site: v.string(), email: v.string(), hash: v.string() },
  handler: async (ctx, args): Promise<{ ok: true } | { ok: false; reason: 'site' | 'signin' | 'taken' }> => {
    if (process.env.GINKO_LOCAL !== '1') fail('FORBIDDEN', 'errors.localOnly')
    const site = await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', args.site)).unique()
    if (!site) return { ok: false, reason: 'site' }
    const user = await ctx.runQuery(components.betterAuth.adapter.findOne, { model: 'user', where: [{ field: 'email', value: normalizeEmail(args.email) }] })
    const id = typeof user?.id === 'string' ? user.id : undefined
    if (!id || !(await memberOf(ctx, site, { id }))) return { ok: false, reason: 'signin' }
    const key = await ctx.db.query('agentKeys').withIndex('by_hash', (q) => q.eq('hash', args.hash)).unique()
    if (!key) {
      await ctx.db.insert('agentKeys', { site: site._id, user: id, hash: args.hash, label: 'local:dev', createdAt: Date.now() })
      return { ok: true }
    }
    // A revoked key stays revoked, and a key of another site or person stays theirs: the CLI makes a new one.
    return key.site === site._id && key.user === id && !key.revokedAt ? { ok: true } : { ok: false, reason: 'taken' }
  },
})

/**
 * Migration `2026-11-29-key-review` (D145, ruling 8): every key stored before the switch was on the key gets the value
 * that held for it (`oldReview`), then the site rows lose their own setting. One page: a deployment has few keys.
 */
export const migrateKeyReview = internalMutation({
  args: stepArgs,
  handler: async (ctx, args): Promise<null> => {
    const sites = new Map<string, Doc<'sites'> | null>()
    for (const key of await ctx.db.query('agentKeys').collect()) {
      if (key.review !== undefined) continue
      if (!sites.has(key.site)) sites.set(key.site, await ctx.db.get(key.site))
      const site = sites.get(key.site)
      await ctx.db.patch(key._id, { review: site ? oldReview(site) : true })
    }
    for (const site of await ctx.db.query('sites').collect()) {
      if (site.agentReview !== undefined) await ctx.db.patch(site._id, { agentReview: undefined })
    }
    return advance(ctx, args.run, null)
  },
})
