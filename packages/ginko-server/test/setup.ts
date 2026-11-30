// Shared convex-test setup: the restaurant site from the contracts corpus, with its people.
// Every platform test starts here, so no test writes its own seed.
import type { Json } from '@lupinum/ginko'
import { factComponent, namesOf, serializeSchema, type Schema } from '@lupinum/ginko/internal'
import { convexTest } from 'convex-test'
import type { UserIdentityAttributes } from 'convex/server'
import restaurant from '../../../sites/restaurant/ginko.config.ts'
import corpus from '../../../contracts/restaurant/data.json' with { type: 'json' }
import { api, components, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { bundleIdOf } from '../convex/lib/content'
import schema from '../convex/schema'
import betterAuthSchema from '../convex/betterAuth/schema'

const modules = import.meta.glob(['../convex/**/*.*s', '!../convex/**/*.test.ts', '!../convex/betterAuth/**'])
// The Better Auth component (convex/betterAuth) that `auth.getUser` queries for the live session.
const betterAuthModules = import.meta.glob(['../convex/betterAuth/**/*.*s'])

export const people = {
  admin: 'u-admin',
  /** Die Wirtin. */
  owner: 'u-wirtin',
  /** Der Koch: staff with the role `kitchen` of the restaurant's site file (the rights of SPEC 13). */
  cook: 'u-koch',
  /** Owner of another site, no access to the restaurant. */
  stranger: 'u-fremd',
} as const

type Person = keyof typeof people

/**
 * Every Better Auth account that signs in during tests, with the email its session carries.
 * `neu` and `anders` are the invitee and outsider of invites.accept tests: signed in, no membership.
 */
const accounts = [
  { id: people.admin, email: 'admin@example.com' },
  { id: people.owner, email: 'wirtin@example.com' },
  { id: people.cook, email: 'koch@example.com' },
  { id: people.stranger, email: 'fremd@example.com' },
  { id: 'u-neu', email: 'neu@example.com' },
  { id: 'u-anders', email: 'anders@example.com' },
] as const

/** The Better Auth session row of a user. A session is live until its row is deleted. */
const sessionIdOf = (userId: string) => `s-${userId}`

/** The Convex identity a live Better Auth session produces: `subject` is the user id, `sid` the session id. */
function signedIn<R>(t: { withIdentity: (identity: UserIdentityAttributes) => R }, userId: string): R {
  const account = accounts.find((a) => a.id === userId)!
  return t.withIdentity({ subject: userId, token_use: 'convex-session', sid: sessionIdOf(userId), email: account.email })
}

/** What the cook's role `kitchen` gives (sites/restaurant): a test that sets other roles starts from it. */
export const kitchen = { label: { de: 'Küche', en: 'Kitchen' }, alone: ['menu.edit', 'menu.price', 'menu.add', 'menu.remove'], withYes: ['lunch'] }

/**
 * Sets roles of a site's model as a release of the site file would (D145). A role given as a list holds those items
 * alone; `{ alone, withYes }` holds both. Other roles of the model stay.
 */
export async function setRoles(s: { t: Backend; site: Id<'sites'> }, roles: Record<string, string[] | { alone?: string[]; withYes?: string[] }>, site: Id<'sites'> = s.site) {
  await s.t.run(async (ctx) => {
    const row = (await ctx.db.get(site))!
    const schema = structuredClone(row.schema as Schema)
    schema.roles = { ...schema.roles }
    for (const [key, items] of Object.entries(roles)) {
      const { alone = [], withYes = [] } = Array.isArray(items) ? { alone: items } : items
      schema.roles[key] = { label: key, alone, withYes }
    }
    await ctx.db.patch(site, { schema })
  })
}

/** Gives a member another stored role: `owner`, or a role key (also one the model does not have). */
export async function giveRole(s: { t: Backend; site: Id<'sites'> }, user: string, role: string, site: Id<'sites'> = s.site) {
  await s.t.run(async (ctx) => {
    const member = await ctx.db.query('memberships').withIndex('by_user_site', (q) => q.eq('user', user).eq('site', site)).unique()
    await ctx.db.patch(member!._id, { role })
  })
}

type CorpusEntry = { id: string; order?: number; data: Record<string, Json>; prints?: Record<string, Record<string, string>> }

/**
 * A fresh backend with:
 * - site `restaurant` (schema from sites/restaurant, entries from contracts/restaurant/data.json)
 * - site `andere` (same schema, its lunch without reminder; no entries) owned by the stranger
 * Returns the clients per person and a map corpus id → Convex entry id.
 */
export async function setup(opts: { transactionLimits?: boolean } = {}) {
  // `transactionLimits`: convex-test then enforces Convex's per-function limits (16 MiB read, 32,000 documents); off by default.
  const t = convexTest({ schema, modules, transactionLimits: opts.transactionLimits ?? false })
  t.registerComponent('betterAuth', betterAuthSchema, betterAuthModules)
  // Raw `t.withIdentity({ subject, email })` calls in tests are signed-in users too: the
  // session claims are added here, so they resolve to the live session like `as.<person>`.
  const withIdentity = t.withIdentity.bind(t)
  t.withIdentity = (claims) => withIdentity({ token_use: 'convex-session', sid: sessionIdOf(String(claims.subject)), ...claims })
  const siteSchema: Schema = serializeSchema(restaurant)
  // Better Auth users and live sessions go through the component's own create, so the
  // generation fields that admission checks are set the same way as in production.
  for (const account of accounts) {
    const now = Date.now()
    await t.mutation(components.betterAuth.adapter.create, {
      model: 'user',
      data: { id: account.id, name: account.id, email: account.email, emailVerified: true, image: null, createdAt: now, updatedAt: now },
    })
    await t.mutation(components.betterAuth.adapter.create, {
      model: 'session',
      data: { id: sessionIdOf(account.id), token: `token-${account.id}`, userId: account.id, expiresAt: now + 24 * 60 * 60 * 1000, createdAt: now, updatedAt: now, ipAddress: null, userAgent: null },
    })
  }
  const seeded = await t.run(async (ctx) => {
    const blank = { url: siteSchema.url, previewOrigins: ['http://localhost:3100'], schema: siteSchema, schemaRev: 1, contentRev: 1, entryCount: 0, bytes: 0, release: null }
    const site = await ctx.db.insert('sites', { ...blank, slug: 'restaurant', name: siteSchema.name })
    // The other site's lunch sends no reminder (rule 8), so the reminder tests count the restaurant's mail only.
    const otherSchema = structuredClone(siteSchema)
    const otherLunch = otherSchema.bricks.lunch
    if (otherLunch?.kind === 'collection' && otherLunch.repeats) otherLunch.repeats = { ...otherLunch.repeats, remind: false }
    const other = await ctx.db.insert('sites', { ...blank, schema: otherSchema, slug: 'andere', name: 'Andere Seite' })
    await ctx.db.insert('admins', { user: people.admin })
    await ctx.db.insert('memberships', { site, user: people.owner, email: 'wirtin@example.com', role: 'owner' })
    await ctx.db.insert('memberships', { site, user: people.cook, email: 'koch@example.com', role: 'kitchen' })
    await ctx.db.insert('memberships', { site: other, user: people.stranger, email: 'fremd@example.com', role: 'owner' })

    const entries: Record<string, Id<'entries'>> = {}
    let bytes = 0
    let count = 0
    for (const [brick, rows] of Object.entries(corpus as Record<string, CorpusEntry[]>)) {
      const def = siteSchema.bricks[brick]!
      const names = def.kind === 'collection' ? namesOf(brick, def, siteSchema.locales[0]!, rows.map((row) => row.data)) : []
      for (const [index, row] of rows.entries()) {
        const size = new TextEncoder().encode(JSON.stringify(row.data)).byteLength
        const fieldRevs = Object.fromEntries(Object.keys(def.fields).map((f) => [f, 1]))
        const id = await ctx.db.insert('entries', {
          site, brick, kind: def.kind === 'single' ? 'single' : 'item', order: row.order ?? index + 1,
          data: row.data, rev: 1, fieldRevs, lifeRev: 1, prints: row.prints ?? {}, bytes: size,
          ...(def.kind === 'collection' ? { name: names[index]!, nameFixed: true as const } : {}),
        })
        entries[row.id] = id
        bytes += size
        count++
        // Slugs of routed entries, one row per locale (SPEC 3).
        for (const [name, field] of Object.entries(def.fields)) {
          if (field.type !== 'slug') continue
          for (const [locale, slug] of Object.entries((row.data[name] ?? {}) as Record<string, string>)) {
            await ctx.db.insert('slugs', { site, brick, locale, slug, entry: id })
          }
        }
      }
    }
    await ctx.db.patch(site, { bytes, entryCount: count })
    return { site, other, entries }
  })
  return {
    t,
    ...seeded,
    as: {
      admin: signedIn(t, people.admin),
      owner: signedIn(t, people.owner),
      cook: signedIn(t, people.cook),
      stranger: signedIn(t, people.stranger),
      anonymous: t,
    },
  }
}

type Backend = Awaited<ReturnType<typeof setup>>['t']

/** What a bundle names a stored entry by (`bundleIdOf`, D1): `<brick>/<name>`, a single its brick key. */
export async function bundleId(s: { t: Backend }, entry: string): Promise<string> {
  return await s.t.run(async (ctx) => bundleIdOf((await ctx.db.get(entry as Id<'entries'>))!))
}

/**
 * A yes as the Studio gives it: with the token of the detail the person looked at (slice 4, A1). A request that puts a
 * draft online is refused without it; the other kinds ignore it.
 */
export async function approveSeen(s: Pick<Awaited<ReturnType<typeof setup>>, 'as'>, proposal: Id<'proposals'>, person: 'owner' | 'admin' = 'owner') {
  const { seen } = await s.as[person].query(api.proposals.get, { site: 'restaurant', proposal })
  return await s.as[person].mutation(api.proposals.approve, { proposal, ...(seen ? { seen } : {}) })
}

/** Ends the person's Better Auth session, as sign-out or revocation does. Their calls fail from then on. */
export async function revokeSession(t: Backend, person: Person) {
  await t.mutation(components.betterAuth.adapter.deleteOne, { model: 'session', where: [{ field: 'id', value: sessionIdOf(people[person]) }] })
}

/**
 * The person signs in again: a session that lives 24 hours from now, under the same id (a fake clock that jumped a year
 * needs it; the expired row may already be gone).
 */
export async function renewSession(t: Backend, person: Person) {
  const id = people[person]
  const now = Date.now()
  await revokeSession(t, person)
  await t.mutation(components.betterAuth.adapter.create, {
    model: 'session',
    data: { id: sessionIdOf(id), token: `token-${id}-${now}`, userId: id, expiresAt: now + 24 * 60 * 60 * 1000, createdAt: now, updatedAt: now, ipAddress: null, userAgent: null },
  })
}

/** `paginationOpts` of a paginated query's first page, as `useConvexPaginatedQuery` asks for it. */
export const firstPage = { numItems: 50, cursor: null }

/** A fresh op id per user action. */
export const opId = () => crypto.randomUUID()

/**
 * Every exported public query, mutation and action of convex/, as `module.name`, sorted. The access tests compare their
 * call lists with it, so a new public function cannot ship without a probe. `*.config.ts` registers no function.
 */
export async function publicFunctions(): Promise<string[]> {
  const out: string[] = []
  for (const [path, load] of Object.entries(modules)) {
    if (path.endsWith('.config.ts')) continue
    const module = path.slice('../convex/'.length).replace(/\.[jt]s$/, '')
    for (const [name, value] of Object.entries(await load() as Record<string, unknown>)) {
      const fn = value as { isPublic?: boolean; isQuery?: boolean; isMutation?: boolean; isAction?: boolean }
      if (typeof value === 'function' && fn.isPublic && (fn.isQuery || fn.isMutation || fn.isAction)) out.push(`${module}.${name}`)
    }
  }
  return out.sort()
}

/** Reads the ConvexError data of a rejected call: `{ code, message, details? }`. */
export async function errorOf(call: Promise<unknown>): Promise<{ code: string; message: string; details?: unknown }> {
  try {
    await call
  } catch (error) {
    const data = (error as { data?: unknown }).data
    if (data && typeof data === 'object' && 'code' in data) return data as { code: string; message: string }
    throw error
  }
  throw new Error('expected the call to fail')
}

type Setup = Awaited<ReturnType<typeof setup>>

/** POST /upload with a fresh ticket of `person` (SPEC 4.3). Returns the response. */
export async function postUpload(s: Setup, opts: { person?: Person; site?: string; content?: Uint8Array | string; type?: string; name?: string; ticket?: string } = {}) {
  const { person = 'owner', site = 'restaurant', content = '%PDF-1.4 karte', type = 'application/pdf', name = 'karte.pdf' } = opts
  const ticket = opts.ticket ?? (await s.as[person].mutation(api.uploads.prepare, { site })).ticket
  return s.t.fetch(`/upload?ticket=${encodeURIComponent(ticket)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': type }, body: content })
}

/**
 * A file as the browser leaves it (SPEC 4.3): a ticket of `person` (a member of `site`), the upload
 * through the route, and with `ready` the check step's result, as uploadsNode does for a PDF.
 */
export async function upload(s: Setup, opts: { person?: Person; site?: string; content?: Uint8Array | string; type?: string; name?: string; ready?: boolean } = {}) {
  const { type = 'application/pdf', ready = true } = opts
  const response = await postUpload(s, opts)
  const body = (await response.json()) as { upload?: string; code?: string; message?: string }
  if (!response.ok || !body.upload) throw Object.assign(new Error(body.message), { data: body })
  const id = body.upload as Id<'uploads'>
  if (ready && type === 'application/pdf') await s.t.mutation(internal.uploads.markFileReady, { upload: id })
  return id
}

/** The restaurant with the facts contact.phone and contact.email (its schema, as stored); the imprint quotes the phone. */
export async function withFacts(s: Setup): Promise<Schema> {
  const site = (await s.t.run((ctx) => ctx.db.get(s.site)))!
  const schema = JSON.parse(JSON.stringify(site.schema)) as Schema
  schema.components = { ...schema.components, fact: factComponent(['contact.phone', 'contact.email'], schema.bricks) }
  // Only a `page` text can hold a fact; the restaurant's imprint is `basic`.
  const imprint = schema.bricks.legal!.fields.imprint!
  if (imprint.type === 'markdown') imprint.profile = 'page'
  const legal = s.entries.legal!
  await s.t.run(async (ctx) => {
    await ctx.db.patch(s.site, { schema })
    const row = (await ctx.db.get(legal))!
    const imprint = (row.data as { imprint: Record<string, string> }).imprint
    await ctx.db.patch(legal, { data: { ...row.data, imprint: { ...imprint, de: `${imprint.de}\n\nTelefon: :fact{name="contact.phone"}` } } })
  })
  return schema
}
