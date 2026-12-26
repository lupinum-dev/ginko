// Random long use: several people, the assistant and the clock act on one site in a random order, and after every step the
// whole database and the public website are checked. A single test looks at one path; this one looks for two paths that
// follow a rule differently. `GINKO_FUZZ=<first>:<count>:<steps>` runs more seeds; a failure names its seed and its steps.
import type { Json } from '@lupinum/ginko'
import { collection, defineSite, entryBytes, f, serializeSchema, stableJson, todayIn, validate, type Schema } from '@lupinum/ginko/internal'
import { ConvexError } from 'convex/values'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Doc, Id } from '../convex/_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../convex/_generated/server'
import { bundleOf } from '../convex/bundle'
import { bundleIdOf, treesOf, type Data } from '../convex/lib/content'
import { storageSums } from '../convex/lib/lifecycle'
import { putTrees, readTreesJson } from '../convex/lib/trees'
import { waitingSum } from '../convex/lib/waiting'
import { lookupsFor } from '../convex/lib/write'
import { importSite } from '../../../packages/ginko/src/cli/import.ts'
import { exportOf, localOf, removeTempDirs, tempDir, type Setup } from './round-trip'
import { people, renewSession, setRoles, setup } from './setup'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const SITE = 'restaurant'

const [first = 1, count = 4, steps = 60] = (process.env.GINKO_FUZZ ?? '').split(':').filter(Boolean).map(Number)

/** The restaurant plus a docs collection: a page tree, addresses, references, pictures and Markdown texts in one brick. */
const docs = serializeSchema(defineSite({
  site: 'x', name: 'x', url: 'https://x.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: {},
  bricks: {
    docs: collection({
      label: 'Doku', max: 40, order: 'manual', listing: { title: 'title' }, tree: { parent: 'parent', section: 'section', tab: 'tab' },
      route: { de: '/doku/[slug]', en: '/docs/[slug]' }, untranslated: 'fallback',
      fields: {
        title: f.text('Titel'),
        section: f.text('Abschnitt', { optional: true }),
        parent: f.ref('Übergeordnete Seite', { to: 'docs', optional: true }),
        tab: f.text('Reiter', { optional: true, max: 30 }),
        image: f.image('Bild', { optional: true }),
        paper: f.file('Dokument', { optional: true, accept: ['pdf'], maxBytes: 5_000_000, translate: false }),
        version: f.text('Version', { optional: true, translate: false }),
        body: f.markdown('Text', { profile: 'page', optional: true }),
        slug: f.slug('Adresse', { from: 'title' }),
      },
      timeline: { public: ['version'] },
      tasks: [
        { id: 'edit', kind: 'edit', label: 'Ändern', fields: ['title', 'body', 'image'] },
        { id: 'add', kind: 'create', label: 'Neu', fields: ['title', 'body', 'image'] },
        { id: 'remove', kind: 'remove', label: 'Löschen' },
      ],
    }),
  },
} as never)).bricks.docs!

function randomOf(seed: number) {
  let a = seed * 0x9e3779b1 >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    chance: (p: number) => next() < p,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
  }
}

type Site = Awaited<ReturnType<typeof world>>

async function world() {
  const s = await setup()
  await s.t.run(async (ctx) => {
    const schema = structuredClone((await ctx.db.get(s.site))!.schema as Schema)
    schema.bricks.docs = docs
    await ctx.db.patch(s.site, { schema })
    await ctx.db.insert('memberships', { site: s.site, user: 'u-neu', email: 'neu@example.com', role: 'asks' })
  })
  // `asks` holds every task under a yes: nothing they do may reach the website without one.
  const model = await s.t.run(async (ctx) => (await ctx.db.get(s.site))!.schema as Schema)
  const tasksOf = (key: string) => (model.bricks[key]!.tasks ?? []).map((task) => `${key}.${task.id}`)
  await setRoles(s, { asks: { withYes: ['menu', 'notices', 'docs', 'lunch', 'hours', 'events'].flatMap(tasksOf) } })
  const { files, papers } = await s.t.run(async (ctx) => {
    const out: Id<'uploads'>[] = []
    for (let i = 0; i < 6; i++) {
      const storageId = await ctx.storage.store(new Blob([`picture ${i}`]))
      out.push(await ctx.db.insert('uploads', { site: s.site, uploader: people.owner, storageId, processedId: storageId, variants: [], name: `p${i}.webp`, size: 9, mime: 'image/webp', width: 10, height: 10, status: 'ready', attempts: 1, sha256: `h${i}` }))
    }
    // The corpus names files that no upload has; and its rows come without trees and counters.
    const schema = (await ctx.db.get(s.site))!.schema as Schema
    for (const row of await ctx.db.query('entries').collect()) {
      const data = JSON.parse(JSON.stringify(row.data).replace(/fl-[a-z0-9-]+/g, () => out[0]!)) as Data
      const trees = await treesOf(schema.bricks[row.brick]!.fields, data)
      await putTrees(ctx, row.site, row._id, trees.json)
      await ctx.db.patch(row._id, { data, bytes: entryBytes(data, row.prints), treeBytes: trees.bytes, contentAt: Date.now() })
    }
    await ctx.db.patch(s.site, storageSums(await ctx.db.query('entries').collect()))
    const papers: Id<'uploads'>[] = []
    for (let i = 0; i < 3; i++) papers.push(await ctx.db.insert('uploads', { site: s.site, uploader: people.owner, storageId: await ctx.storage.store(new Blob([`paper ${i}`])), variants: [], name: `d${i}.pdf`, size: 7, mime: 'application/pdf', status: 'ready', attempts: 1, sha256: `d${i}` }))
    return { files: out, papers }
  })
  await s.t.mutation(internal.files.rebuildRefs, { site: s.site, fix: true })
  const neu = s.t.withIdentity({ subject: 'u-neu', email: 'neu@example.com' })
  for (const title of ['Start', 'Einrichten', 'Hilfe']) await s.as.owner.mutation(api.entries.create, { site: SITE, opId: crypto.randomUUID(), brick: 'docs', data: { title: { de: title } }, publish: {} })
  const ownerKey = (await s.as.owner.mutation(api.agent.createKey, { site: SITE, label: 'owner' })).id as Id<'agentKeys'>
  const cookKey = (await s.as.cook.mutation(api.agent.createKey, { site: SITE, label: 'cook' })).id as Id<'agentKeys'>
  return { ...s, files, papers, model: await s.t.run(async (ctx) => (await ctx.db.get(s.site))!.schema as Schema), keys: { owner: ownerKey, cook: cookKey }, who: { owner: s.as.owner, admin: s.as.admin, cook: s.as.cook, asks: neu } }
}

const idOf = async (_ctx: QueryCtx, row: Doc<'entries'>) => bundleIdOf(row)

/** What a visitor gets, without the revision and the time of the last change. */
async function website(ctx: QueryCtx, site: Id<'sites'>): Promise<string> {
  const row = (await ctx.db.get(site))!
  const out: unknown[] = []
  for (const locale of ['de', 'en']) {
    const { contentRev: _rev, generatedAt: _at, ...bundle } = await bundleOf(ctx, row, locale, { stableFiles: true })
    out.push(bundle)
  }
  return stableJson(JSON.parse(JSON.stringify(out, (key, value: unknown) => (key === 'updatedAt' ? undefined : value))) as Json)
}

const firstDifference = (a: string, b: string) => {
  let i = 0
  while (a[i] === b[i]) i++
  return `was ${a.slice(Math.max(0, i - 120), i + 160)}\nis  ${b.slice(Math.max(0, i - 120), i + 160)}`
}

const MARK = /zz\d+zz/gi

/** Every rule the stored site must keep after any step. Returns the broken ones. */
async function broken(ctx: QueryCtx, id: Id<'sites'>): Promise<string[]> {
  const out: string[] = []
  const site = (await ctx.db.get(id))!
  const schema = site.schema as Schema
  const today = todayIn(schema.timeZone)
  const entries = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', id)).collect()
  const byId = new Map(entries.map((e) => [e._id as string, e]))
  const pendings = await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', id)).collect()
  const dated = (await ctx.db.query('datedChanges').collect()).filter((d) => d.site === id)
  const proposals = await ctx.db.query('proposals').withIndex('by_site', (q) => q.eq('site', id)).collect()
  const slugs = (await ctx.db.query('slugs').collect()).filter((x) => x.site === id)
  const jobs = await ctx.db.system.query('_scheduled_functions').collect()
  const waiting = new Map(jobs.filter((j) => j.state.kind === 'pending' || j.state.kind === 'inProgress').map((j) => [j._id as string, j]))

  // Counters: a wrong one refuses saves or lets a site grow past its limit.
  const sums = storageSums(entries)
  if (site.bytes !== sums.bytes || (site.trashBytes ?? 0) !== sums.trashBytes || (site.treeBytes ?? 0) !== sums.treeBytes) out.push(`counters ${JSON.stringify({ stored: [site.bytes, site.trashBytes, site.treeBytes], real: sums })}`)
  const waits = await waitingSum(ctx, id)
  if ((site.waitingBytes ?? 0) !== waits) out.push(`waitingBytes ${site.waitingBytes}, real ${waits}`)
  const alive = entries.filter((e) => e.deletedAt === undefined)
  if (site.entryCount !== alive.length) out.push(`entryCount ${site.entryCount}, real ${alive.length}`)

  const names = new Set<string>()
  for (const e of entries) {
    const brick = schema.bricks[e.brick]!
    const label = `${e.brick} ${e._id}`
    if (e.bytes !== entryBytes(e.data, e.prints)) out.push(`${label}: bytes ${e.bytes}, real ${entryBytes(e.data, e.prints)}`)
    const trees = await readTreesJson(ctx, e._id)
    const wanted = e.deletedAt === undefined ? (await treesOf(brick.fields, e.data as Data)).json : ''
    if (trees !== wanted) out.push(`${label}: stored trees are not those of its text`)
    if (Object.values(e.fieldRevs).some((r) => r > e.rev)) out.push(`${label}: a field revision above the entry's`)
    if (e.name !== undefined) {
      if (names.has(`${e.brick}/${e.name}`)) out.push(`${label}: name ${e.name} twice`)
      names.add(`${e.brick}/${e.name}`)
    }
    if (e.publishAt !== undefined && (e.state !== 'draft' || e.deletedAt !== undefined || e.stopped)) out.push(`${label}: a plan on an entry that is no draft`)
    if ((e.publishAt === undefined) !== (e.publishJob === undefined)) out.push(`${label}: plan and job differ`)
    if (e.publishJob && !waiting.has(e.publishJob)) out.push(`${label}: its plan has no waiting job`)
    // What is online is valid; days that passed are not checked by validate.
    if (e.deletedAt === undefined && e.state !== 'draft') {
      const { errors } = await validate(schema, e.brick, e.data, await lookupsFor(ctx, id, brick.fields, e.data as Data))
      const real = errors.filter((x) => !/ref|upload|file/i.test(`${x.code} ${x.key ?? ''}`))
      if (real.length) out.push(`${label}: online with an error ${JSON.stringify(real[0])}`)
    }
    if (brick.kind === 'collection' && brick.fields.slug && e.state !== 'draft') {
      for (const [locale, slug] of Object.entries((e.data as { slug?: Record<string, string> }).slug ?? {})) {
        const rows = slugs.filter((x) => x.brick === e.brick && x.locale === locale && x.slug === slug)
        if (rows.length !== 1 || rows[0]!.entry !== e._id || rows[0]!.old) out.push(`${label}: address ${locale}/${slug} is not reserved for it (${rows.length})`)
      }
    }
  }
  for (const x of slugs) if (!byId.has(x.entry)) out.push(`address ${x.slug} of a deleted entry`)

  for (const p of pendings) {
    const e = byId.get(p.entry)
    if (!e || e.deletedAt !== undefined || e.state === 'draft') out.push(`unpublished changes on ${e ? 'an entry that is not online' : 'nothing'}`)
    if (!Object.keys(p.fields).length) out.push('unpublished changes without a field')
  }
  for (const d of dated) {
    const e = byId.get(d.entry)
    if (!e || e.deletedAt !== undefined) out.push(`a dated change on ${e ? 'a removed entry' : 'nothing'}`)
    if (!Object.keys(d.fields).length) out.push('a dated change without a field')
    if (!d.stopped && (!d.job || !waiting.has(d.job))) out.push(`dated change ${d.from}..${d.until ?? ''} has no waiting job`)
    if (d.stopped && d.job && waiting.has(d.job)) out.push('a stopped dated change still has a job')
    if (!d.stopped && d.until === undefined && d.from <= today) out.push(`dated change of ${d.from} was not written by ${today}`)
  }
  // A job nobody knows of would act on content later.
  const known = new Set<string>([...entries.map((e) => e.publishJob), ...dated.map((d) => d.job)].filter((x) => x !== undefined))
  for (const j of waiting.values()) if (/publishDue|goLiveDue|applyDue|endDue/.test(j.name) && !known.has(j._id)) out.push(`a lost job ${j.name}`)

  // Files: every use has a row, no row without a use, and nothing used may lie in the trash or be gone.
  const uploads = new Map((await ctx.db.query('uploads').withIndex('by_site', (q) => q.eq('site', id)).collect()).map((u) => [u._id as string, u]))
  const refs = (await ctx.db.query('fileRefs').collect()).filter((r) => r.site === id)
  const filesIn = (value: unknown) => new Set([...uploads.keys()].filter((u) => JSON.stringify(value ?? null).includes(u)))
  const have = new Set(refs.map((r) => `${r.holder}:${r.holderId}:${r.file}`))
  if (have.size !== refs.length) out.push('a file use is stored twice')
  const want = new Set<string>()
  const use = (holder: string, holderId: string, value: unknown) => { for (const file of filesIn(value)) want.add(`${holder}:${holderId}:${file}`) }
  for (const e of entries) use('entry', e._id, e.data)
  for (const p of pendings) use('pending', p.entry, p.fields)
  for (const d of dated) use('dated', d._id, d.fields)
  for (const p of proposals) if (p.status === 'open') use('proposal', p._id, [(p.args as { fields?: unknown }).fields, (p.args as { data?: unknown }).data, p.after])
  for (const w of want) if (!have.has(w)) out.push(`file use without a row ${w}`)
  for (const h of have) if (!h.startsWith('change:') && !want.has(h)) out.push(`file row without a use ${h}`)
  for (const r of refs) {
    if (r.holder === 'change') continue
    const u = uploads.get(r.file)
    const gone = r.holder === 'entry' && byId.get(r.holderId)?.deletedAt !== undefined
    if (!u) out.push(`${r.holder} uses a deleted file`)
    else if (u.trashedAt !== undefined && !gone) out.push(`${r.holder} uses a file in the trash`)
  }

  // Privacy: a text on the website must be one that is online (or announced on purpose).
  const online = alive.filter((e) => e.state !== 'draft')
  // Addresses and names are made from titles, so marks are compared in lower case.
  const marksIn = (value: unknown) => (JSON.stringify(value ?? null).match(MARK) ?? []).map((m) => m.toLowerCase())
  const allowed = new Set(marksIn(online.map((e) => [e.data, e.name])))
  for (const x of slugs) if (byId.get(x.entry)?.state !== 'draft') for (const m of marksIn(x.slug)) allowed.add(m)
  for (const d of dated) {
    if (d.stopped) continue
    const announced = (schema.bricks[d.brick]!.timeline as { public?: string[] } | undefined)?.public ?? []
    for (const m of marksIn(d.holds !== undefined ? d.fields : announced.map((k) => d.fields[k]))) allowed.add(m)
  }
  for (const m of new Set(marksIn(await website(ctx, id)))) if (!allowed.has(m)) out.push(`the website shows ${m}, which is not online`)
  return out
}

const tally: Record<string, number> = {}
const refusals: Record<string, number> = {}
type Step = { who: string; does: string; args: unknown; result?: unknown }

async function play(seed: number, steps: number, tally: Record<string, number>): Promise<{ log: Step[]; problems: string[] }> {
  const s: Site = await world()
  const r = randomOf(seed)
  const log: Step[] = []
  let marks = seed * 1000
  const text = () => `ZZ${++marks}ZZ ${r.pick(['Suppe', 'Knödel', 'Fisch & Chips', 'Ä Ö Ü', 'Tee'])}`
  const all = <T>(read: (ctx: QueryCtx) => Promise<T>) => s.t.run((ctx: MutationCtx) => read(ctx as unknown as QueryCtx))
  const today = (plus: number) => todayIn('Europe/Vienna', new Date(Date.now() + plus * DAY))
  let old: Doc<'entries'>[] = []

  /** Pages a text may link to: those that are there at this step. */
  let linkable: string[] = []
  const markdown = () => r.pick([
    () => (linkable.length ? `${text()}\n\nSiehe [diese Seite]($docs.${r.pick(linkable)}).` : text()),
    () => `${text()}\n\n![Bild]($file.${r.pick(s.files)})`,
    () => `## ${text()}\n\nText mit [Datei]($file.${r.pick(s.files)})`,
    () => text(),
  ])()
  const newFields = (brick: string): Record<string, Json> => {
    const de = () => ({ [r.chance(0.8) ? 'de' : 'en']: text() })
    if (brick === 'docs') return r.pick([
      () => ({ title: { de: text() } }),
      () => ({ title: { de: text(), en: text() }, body: { de: markdown() } }),
      () => ({ body: { de: markdown() } }),
      () => ({ image: r.chance(0.3) ? null : { file: r.pick(s.files), alt: { de: text() } } }),
      () => ({ paper: r.chance(0.3) ? null : { file: r.pick(s.papers) } }),
      () => ({ version: text() }),
      () => ({ section: r.chance(0.3) ? null : { de: text() } }),
    ] as (() => Record<string, Json>)[])()
    if (brick === 'menu') return r.pick([
      () => ({ price: { amount: r.int(100, 4000) } }),
      () => ({ name: { de: text() } }),
      () => ({ description: r.chance(0.3) ? null : { de: text() } }),
      () => ({ price: { amount: r.int(100, 4000) }, name: { de: text() }, allergens: ['A'] }),
    ] as (() => Record<string, Json>)[])()
    if (brick === 'notices') return r.chance(0.5) ? { text: de() } : { text: { de: text() }, until: today(r.int(0, 20)) }
    if (brick === 'events') return r.chance(0.5) ? { title: { de: text() } } : { when: { from: today(3), to: today(r.int(3, 9)) } }
    if (brick === 'contact') return { street: text() }
    if (brick === 'gallery') return { images: [{ _id: 'abcdefghij', image: { file: r.pick(s.files), alt: { de: text() } } }] }
    if (brick === 'seo') return { title: { de: text() }, image: r.chance(0.5) ? null : { file: r.pick(s.files) } }
    return { note: { de: text() } }
  }
  /** A dated change may set only fields without a text per language. */
  const dayFields = (brick: string): Record<string, Json> => {
    if (r.chance(0.05)) return newFields(brick)
    if (brick === 'docs') return r.pick([() => ({ version: text() }), () => ({ paper: r.chance(0.3) ? null : { file: r.pick(s.papers) } }), () => ({ version: r.chance(0.3) ? null : text(), paper: { file: r.pick(s.papers) } })] as (() => Record<string, Json>)[])()
    if (brick === 'menu') return r.chance(0.6) ? { price: { amount: r.int(100, 4000) } } : { allergens: r.pick([['A'], ['A', 'G'], []]) }
    if (brick === 'contact') return { street: text() }
    if (brick === 'events') return { location: text(), end: '22:00' }
    if (brick === 'seo' || brick === 'gallery') return newFields(brick)
    return newFields(brick)
  }
  const whole = (brick: string): Record<string, Json> => {
    if (brick === 'docs') return { title: { de: text() }, ...(r.chance(0.5) ? { body: { de: markdown() } } : {}), ...(r.chance(0.3) ? { image: { file: r.pick(s.files), alt: { de: text() } } } : {}) }
    if (brick === 'menu') return { category: 'starters', name: { de: text() }, price: { amount: r.int(100, 3000) }, allergens: ['A'], veg: 'none' }
    if (brick === 'events') return { title: { de: text() }, description: { de: markdown() }, when: { from: today(5), to: today(6) } }
    return { text: { de: text() }, until: today(r.int(0, 15)) }
  }

  for (let i = 0; i < steps; i++) {
    const rows = await all((ctx) => ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site)).collect())
    // Sometimes a person still sees what was there some steps ago.
    const stale = r.chance(0.15) && old.length > 0
    const seen = stale ? old : rows
    if (r.chance(0.2)) old = rows
    const bricks = ['docs', 'docs', 'docs', 'menu', 'menu', 'notices', 'events', 'gallery', 'seo', 'contact']
    const brick = r.pick(bricks)
    const of = (list: Doc<'entries'>[]) => { const own = list.filter((e) => e.brick === brick); return r.pick(own.length ? own : list) }
    const alive = seen.filter((e) => e.deletedAt === undefined)
    const e = of(alive.length ? alive : seen)
    // Mostly people act where they may; now and then where they may not.
    const who = r.pick(e.brick === 'menu' || r.chance(0.05) ? ['owner', 'admin', 'cook', 'cook', 'asks'] as const : ['docs', 'notices', 'events'].includes(e.brick) ? ['owner', 'owner', 'admin', 'asks', 'asks'] as const : ['owner', 'admin'] as const)
    const waits = new Set((await all((ctx) => ctx.db.query('pendingChanges').collect())).map((x) => x.entry as string))
    const drafts = alive.filter((x) => x.state === 'draft')
    const held = alive.filter((x) => waits.has(x._id))
    // What waits (a plan, unpublished changes) is where taking away goes wrong first.
    const waitsFor = [...held, ...alive.filter((x) => x.publishAt !== undefined)]
    const leaving = () => (waitsFor.length && r.chance(0.5) ? r.pick(waitsFor) : e)
    const pagesNow = alive.filter((x) => x.brick === 'docs')
    linkable = pagesNow.filter((x) => x.state !== 'draft' || r.chance(0.1)).map((x) => x._id)
    const near = (list: Doc<'entries'>[]) => (list.length && r.chance(0.8) ? r.pick(list) : e)
    const as = s.who[who]
    const op = () => ({ site: SITE, opId: crypto.randomUUID() })
    const day = () => ({ from: today(r.chance(0.1) ? 0 : r.int(1, 6)) })
    const days = () => { const a = r.int(0, 4); return { from: today(a), until: today(a + r.int(0, 4)), ...(r.chance(0.3) ? { yearly: true as const } : {}), ...(r.chance(0.3) ? { name: 'Sommer' } : {}) } }
    /** Set when nothing about this step may change the website. */
    let quiet = who === 'asks'
    const staff = who === 'cook' || who === 'asks'
    /** Staff names the task it acts through; owners and admins need none. */
    const through = (brick: string, ...kinds: string[]) => {
      const tasks = (s.model.bricks[brick]?.tasks ?? []).filter((x) => kinds.includes(x.kind))
      return staff && tasks.length ? { task: `${brick}.${r.pick(tasks).id}` } : {}
    }
    const m = (does: string, fn: unknown, args: Record<string, unknown>) => ({ who: who as string, does, args, run: () => as.mutation(fn as never, args as never) as Promise<unknown> })
    const brickOf = async (c: Doc<'changes'>) => rows.find((x) => x._id === c.entry)?.brick ?? 'docs'
    const changes = () => all((ctx) => ctx.db.query('changes').withIndex('by_site_at', (q) => q.eq('site', s.site)).order('desc').take(15))

    const actions: [number, () => Promise<{ who: string; does: string; args: unknown; run: () => Promise<unknown> } | null>][] = [
      [14, async () => {
        const via = through(e.brick, 'edit')
        // A task that is meant for certain days takes only those; any other takes a day now and then.
        const dates = 'task' in via && (s.model.bricks[e.brick]?.tasks ?? []).some((x) => via.task === `${e.brick}.${x.id}` && 'when' in x)
        const how = dates && r.chance(0.8) ? 'days' : r.pick(['save', 'save', 'publish', 'publish', 'day', 'days'] as const)
        if (how === 'save') quiet ||= e.state !== 'draft' || e.deletedAt === undefined
        return m(`save:${how}`, api.entries.save, { ...op(), ...via, entry: e._id, baseRev: e.rev, fields: how === 'day' || how === 'days' || r.chance(0.35) ? dayFields(e.brick) : newFields(e.brick), ...(how === 'publish' ? { publish: true } : how === 'day' ? day() : how === 'days' ? days() : {}) })
      }],
      [6, async () => {
        const b = r.pick(['docs', 'docs', 'menu', 'notices', 'events'])
        const publish = r.pick([undefined, {}, { at: Date.now() + r.int(1, 60) * HOUR }])
        if (!publish || 'at' in publish) quiet = true
        return m(`create:${publish ? ('at' in publish ? 'plan' : 'live') : 'draft'}`, api.entries.create, { ...op(), ...through(b, 'create'), brick: b, data: whole(b), ...(publish ? { publish } : {}) })
      }],
      [8, async () => {
        const how = r.pick(['now', 'now', 'at', 'from'])
        const x = near(how === 'at' ? drafts : how === 'from' ? held : [...drafts, ...held])
        if (how === 'at') quiet = true
        return m(`publish:${how}`, api.entries.publish, { ...op(), ...through(x.brick, 'edit', 'create'), entry: x._id, lifeRev: x.lifeRev, rev: x.rev, ...(how === 'at' ? { at: Date.now() + r.int(1, 70) * HOUR } : how === 'from' ? day() : {}) })
      }],
      [4, async () => { const x = leaving(); return m('unpublish', api.entries.unpublish, { ...op(), ...through(x.brick, 'edit', 'create'), entry: x._id, lifeRev: x.lifeRev }) }],
      [3, async () => { quiet = true; const x = near(held); return m('discard', api.entries.discard, { ...op(), entry: x._id, ...(r.chance(0.5) ? { rev: x.rev } : {}) }) }],
      [5, async () => { const some = await changes(); const saves = some.filter((x) => x.kind === 'save' && x.entry); const c = r.pick(saves.length && r.chance(0.9) ? saves : some); return c ? m('undo', api.entries.undo, { ...op(), ...through(await brickOf(c), 'edit'), change: c._id }) : null }],
      [3, async () => { const c = r.pick((await changes()).filter((x) => x.entry)); return c ? m('revert', api.entries.revert, { ...op(), ...through(await brickOf(c), 'edit'), entry: c.entry, change: c._id }) : null }],
      [3, async () => { const x = leaving(); return m('remove', api.entries.remove, { ...op(), ...through(x.brick, 'remove'), entry: x._id, lifeRev: x.lifeRev }) }],
      [4, async () => { const gone = seen.filter((x) => x.deletedAt !== undefined); const x = gone.length ? r.pick(gone) : null; return x ? m('restore', api.entries.restore, { ...op(), entry: x._id, lifeRev: x.lifeRev }) : null }],
      [1, async () => { const gone = seen.filter((x) => x.deletedAt !== undefined); quiet = true; const x = gone.length ? r.pick(gone) : null; return x ? m('purge', api.entries.purge, { ...op(), entry: x._id, lifeRev: x.lifeRev }) : null }],
      [2, async () => m('duplicate', api.entries.duplicate, { ...op(), ...through(e.brick, 'create'), entry: e._id })],
      [2, async () => m('changeSlug', api.entries.changeSlug, { ...op(), entry: (r.chance(0.7) && drafts.length ? r.pick(drafts) : e)._id, locale: r.pick(['de', 'en']), slug: r.pick(['eins', 'zwei', 'drei', `s-${r.int(1, 99)}`]) })],
      [2, async () => m('reorder', api.entries.move, { ...op(), entry: e._id, direction: r.pick(['up', 'down']) })],
      [4, async () => {
        const pages = alive.filter((x) => x.brick === 'docs')
        if (pages.length < 2) return null
        const [a, b] = [r.pick(pages), r.pick(pages)]
        return m('tree', api.navigation.move, { ...op(), entry: a._id, baseRev: a.rev, place: r.pick([{ parent: b._id }, { after: b._id }, { before: b._id }]) })
      }],
      [2, async () => { const page = pagesNow.length ? r.pick(pagesNow) : e; return m('heading', api.navigation.heading, { ...op(), entry: page._id, baseRev: page.rev, field: r.pick(['section', 'tab']), locale: 'de', text: r.chance(0.3) ? '' : text().slice(0, 20) }) }],
      [4, async () => {
        const d = await all((ctx) => ctx.db.query('datedChanges').collect())
        if (!d.length) return null
        const x = r.pick(d)
        if (r.chance(0.4)) return m('dated:cancel', api.datedChanges.cancel, { ...op(), change: x._id })
        return m('dated:move', api.datedChanges.setDay, { ...op(), change: x._id, ...(x.until === undefined ? day() : (({ from, until }) => ({ from, until }))(days())) })
      }],
      [9, async () => {
        const open = (await all((ctx) => ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', s.site).eq('status', 'open')).collect()))
        if (!open.length) return null
        const p = r.pick(open)
        const how = r.pick(['approve', 'approve', 'approve', 'reject', 'withdraw'] as const)
        if (how === 'withdraw') return { who: 'asks', does: 'withdraw', args: { proposal: p._id }, run: () => s.who.asks.mutation(api.proposals.withdraw, { proposal: p._id }) }
        if (how !== 'approve') quiet = true
        if (how === 'approve') return { ...m('approve', null, { proposal: p._id, op: p.op }), run: async () => {
          const { seen: token } = await as.query(api.proposals.get, { site: SITE, proposal: p._id }) as { seen?: string }
          return as.mutation(api.proposals.approve, { proposal: p._id, ...(token ? { seen: token } : {}) })
        } }
        return m('reject', api.proposals.reject, { proposal: p._id, reason: 'Nein.' })
      }],
      [7, async () => {
        const key = r.pick(['owner', 'owner', 'owner', 'cook'] as const)
        quiet = true
        const tool = r.pick(['write', 'write', 'create', 'draft', 'undo', 'revert', 'propose'])
        const c = r.pick(await changes())
        const row = c && rows.find((x) => x._id === c.entry)
        const byKey = row && bundleIdOf(row)
        const values = { title: text(), body: text() }
        const pages = alive.filter((x) => x.brick === 'docs')
        const page = pages.length ? await all((ctx) => idOf(ctx, r.pick(pages))) : ''
        const call = { write: ['ginko_write', { brick: 'docs', entry: page, fields: values, ...(r.chance(0.6) ? { publish: true } : {}) }], propose: ['ginko_write', { brick: 'docs', entry: page, fields: values, propose: true }], create: ['ginko_create', { brick: 'docs', fields: values, ...(r.chance(0.5) ? { publish: true } : {}) }], draft: ['ginko_draft', key === 'cook' ? { brick: 'menu', fields: { name: text() } } : { brick: 'docs', fields: values }], undo: ['ginko_undo', { change: c?._id ?? '' }], revert: ['ginko_revert', { entry: byKey ?? '', change: c?._id ?? '' }] }[tool] as [string, Record<string, unknown>]
        return { who: `ai-${key}`, does: `ai:${tool}`, args: call, run: () => s.t.mutation(internal.agent.call, { key: s.keys[key], name: call[0], args: call[1] }) }
      }],
      [4, async () => {
        const there = await all((ctx) => ctx.db.query('uploads').withIndex('by_site', (q) => q.eq('site', s.site)).collect())
        const file = r.pick(there)._id
        if (r.chance(0.3)) {
          // A newer version of a file: every place that uses it follows.
          const fresh = await s.t.run(async (ctx) => {
            const old = (await ctx.db.get(file))!
            const { _id, _creationTime, trashedAt: _t, kept: _k, ...rest } = old
            const bytes = `version ${marks}`
            const storageId = await ctx.storage.store(new Blob([bytes]))
            return ctx.db.insert('uploads', { ...rest, storageId, size: bytes.length, ...(rest.processedId ? { processedId: storageId } : {}), sha256: `v${marks++}${Date.now()}` })
          })
          return m('file:replace', api.files.replace, { site: SITE, file, upload: fresh })
        }
        if (r.chance(0.6)) { quiet = true; return m('file:trash', api.files.trash, { site: SITE, files: [file] }) }
        quiet = true
        return m('file:restore', api.files.restore, { site: SITE, files: [file] })
      }],
    ]

    let next: Awaited<ReturnType<(typeof actions)[number][1]>> = null
    let passes = false
    if (r.chance(0.08)) {
      passes = true
      const by = r.pick([HOUR, 5 * HOUR, DAY, 3 * DAY, 8 * DAY])
      next = { who: 'clock', does: 'time', args: by / HOUR, run: async () => {
        // In parts, as real time: a job that plans the next one still gets it in the same stretch.
        const end = Date.now() + by
        while (Date.now() < end) {
          vi.advanceTimersByTime(Math.min(6 * HOUR, end - Date.now()))
          await s.t.finishInProgressScheduledFunctions()
        }
        await s.t.mutation(internal.retention.daily, {})
        await s.t.mutation(internal.uploads.sweep, {})
        for (let n = 0; n < 6; n++) { vi.advanceTimersByTime(0); await s.t.finishInProgressScheduledFunctions() }
        for (const p of ['admin', 'owner', 'cook'] as const) await renewSession(s.t, p)
        await renewNeu(s)
      } }
    } else {
      const total = actions.reduce((sum, [w]) => sum + w, 0)
      let at = r.int(1, total)
      for (const [weight, make] of actions) { at -= weight; if (at <= 0) { next = await make(); break } }
    }
    if (!next) continue

    const before = await all(async (ctx) => ({ web: await website(ctx, s.site), site: (await ctx.db.get(s.site))! }))
    const step: Step = { who: next.who, does: next.does, args: next.args }
    log.push(step)
    let ok = true
    let result: unknown
    try {
      result = await next.run()
      step.result = result
    } catch (error) {
      ok = false
      const data = error instanceof ConvexError ? error.data as { code?: string; key?: string } : undefined
      // A refusal is an answer; anything else is a crash the person sees as "something went wrong".
      if (!data?.code) return { log, problems: [`crash: ${String((error as Error).stack ?? error).slice(0, 900)}`] }
      step.result = `${data.code} ${data.key ?? ''}`
      if (process.env.GINKO_FUZZ) refusals[`${next.does} | ${next.who} | ${JSON.stringify(data).replace(/"[a-z0-9;]{20,}"/g, 'ID').slice(0, 170)}`] = (refusals[`${next.does} | ${next.who} | ${JSON.stringify(data).replace(/"[a-z0-9;]{20,}"/g, 'ID').slice(0, 170)}`] ?? 0) + 1
    }
    tally[`${next.does} ${ok ? ((result as { proposal?: string } | null)?.proposal && !/approve|reject|withdraw/.test(next.does) ? 'asked' : 'ok') : 'refused'}`] = (tally[`${next.does} ${ok ? ((result as { proposal?: string } | null)?.proposal && !/approve|reject|withdraw/.test(next.does) ? 'asked' : 'ok') : 'refused'}`] ?? 0) + 1
    const after = await all(async (ctx) => ({ web: await website(ctx, s.site), site: (await ctx.db.get(s.site))!, problems: await broken(ctx, s.site) }))
    const problems = [...after.problems]
    const changed = before.web !== after.web
    if (changed && !passes && after.site.contentRev === before.site.contentRev) problems.push('the website changed, but contentRev did not: visitors keep the old page')
    if (changed && quiet && !passes) problems.push(`${next.who} changed the website with ${next.does}, which may not`)
    if (after.site.contentRev < before.site.contentRev) problems.push('contentRev went back')

    // There and back: undone, restored or put online again at once, the website is what it was.
    const target = rows.find((x) => x._id === (next!.args as { entry?: string }).entry)
    const wrote = result as { change?: string; lifeRev?: number; rev?: number } | null
    if (!problems.length && ok && target?.state === 'live' && target.deletedAt === undefined && ['save:publish', 'remove', 'unpublish'].includes(next.does) && r.chance(0.3)
      && !waits.has(target._id) && !(await all((ctx) => ctx.db.query('datedChanges').collect())).some((d) => d.entry === target._id)
      && !(wrote as { proposal?: string } | null)?.proposal) {
      const back = next.does === 'save:publish'
        ? wrote?.change ? () => s.who.owner.mutation(api.entries.undo, { ...op(), change: wrote.change! }) : undefined
        : next.does === 'remove'
          ? () => s.who.owner.mutation(api.entries.restore, { ...op(), entry: target._id, lifeRev: wrote!.lifeRev! })
          : () => s.who.owner.mutation(api.entries.publish, { ...op(), entry: target._id, lifeRev: wrote!.lifeRev!, rev: wrote!.rev! })
      if (back) {
        const refused = await back().then(() => undefined, (error: Error) => (error instanceof ConvexError ? (error.data as { key?: string }).key : String(error)) ?? 'unknown')
        const now = await all(async (ctx) => ({ web: await website(ctx, s.site), problems: await broken(ctx, s.site) }))
        problems.push(...now.problems)
        if (refused) problems.push(`${next.does} cannot be taken back at once: ${refused}`)
        else if (now.web !== before.web) problems.push(`${next.does} and back gives another website\n${firstDifference(before.web, now.web)}`)
        const n = `there and back: ${next.does}`
        tally[n] = (tally[n] ?? 0) + 1
        if (problems.length) return { log, problems }
        continue
      }
    }

    // The same call again (a lost answer, a double click) writes nothing and gives the same answer.
    if (!problems.length && ok && !passes && (next.args as { opId?: string }).opId && r.chance(0.25)) {
      const again = await next.run().then((x) => stableJson(x as Json), (error: Error) => `refused ${error.message.slice(0, 200)}`)
      if (again !== stableJson(result as Json)) problems.push(`the same call again answered ${again}`)
      const twice = await all(async (ctx) => ({ web: await website(ctx, s.site), rev: (await ctx.db.get(s.site))!.contentRev }))
      if (twice.web !== after.web || twice.rev !== after.site.contentRev) problems.push('the same call again wrote something')
    }
    if (problems.length) return { log, problems }
  }
  if (seed % 2) {
    const problems = await remodelled(s)
    if (problems.length) return { log, problems }
  }
  return { log, problems: await restored(s) }
}

/**
 * A release changes the model while all kinds of changes wait: two fields of `docs` get a new name, one goes, the
 * description of `menu` goes, and the brick `notices` goes. Every value has to follow, in every place that holds one.
 */
async function remodelled(s: Site): Promise<string[]> {
  const read = () => s.t.run(async (ctx) => ({
    site: (await ctx.db.get(s.site))!,
    entries: await ctx.db.query('entries').collect(),
    pending: await ctx.db.query('pendingChanges').collect(),
    dated: await ctx.db.query('datedChanges').collect(),
  }))
  const before = await read()
  const schema = JSON.parse(JSON.stringify(before.site.schema)) as Schema
  const page = schema.bricks.docs!
  const { image, version, paper: _paper, ...rest } = page.fields
  page.fields = { ...rest, picture: image!, edition: version! }
  ;(page as { timeline?: unknown }).timeline = { public: ['edition'] }
  page.tasks = JSON.parse(JSON.stringify(page.tasks).replaceAll('"image"', '"picture"')) as typeof page.tasks
  delete schema.bricks.menu!.fields.description
  schema.bricks.menu!.tasks = JSON.parse(JSON.stringify(schema.bricks.menu!.tasks).replaceAll('"description",', '').replaceAll(',"description"', '')) as typeof page.tasks
  delete schema.bricks.notices
  schema.roles = JSON.parse(JSON.stringify(schema.roles, (_key, x: unknown) => (Array.isArray(x) ? x.filter((task) => !String(task).startsWith('notices.')) : x))) as typeof schema.roles
  schema.migrations.push({ id: '2026-12-01-new-model', rename: [{ from: 'docs.image', to: 'picture' }, { from: 'docs.version', to: 'edition' }], remove: ['docs.paper', 'menu.description', 'notices'], fill: [], keepOld: 5 })
  await s.t.mutation(internal.release.release, { site: s.site, actor: 'pushkey:test', commit: crypto.randomUUID().replaceAll('-', ''), expectedSchemaRev: before.site.schemaRev, expectedContentRev: before.site.contentRev, schema, writes: [] })
  const after = await read()

  const problems: string[] = []
  const follow = (brick: string, values: object) => Object.fromEntries(Object.entries(values)
    .filter(([key]) => !(brick === 'docs' && key === 'paper') && !(brick === 'menu' && key === 'description'))
    .map(([key, value]) => [brick === 'docs' ? { image: 'picture', version: 'edition' }[key] ?? key : key, value as Json]))
  const compare = (what: string, was: [string, object][], now: [string, object][]) => {
    const [a, b] = [was, now].map((list) => stableJson(Object.fromEntries(list.filter(([, values]) => Object.keys(values).length)) as Json))
    if (a !== b) problems.push(`after the new model ${what} differ\n${firstDifference(a!, b!)}`)
  }
  const stays = <T extends { brick: string }>(rows: T[]) => rows.filter((row) => row.brick !== 'notices')
  compare('entries', stays(before.entries).map((x) => [x._id, follow(x.brick, x.data as object)]), after.entries.map((x) => [x._id, x.data as object]))
  compare('unpublished changes', stays(before.pending).map((x) => [x.entry, follow(x.brick, x.fields as object)]), after.pending.map((x) => [x.entry, x.fields as object]))
  compare('dated changes', stays(before.dated).map((x) => [x._id, follow(x.brick, x.fields as object)]), after.dated.map((x) => [x._id, x.fields as object]))
  const rules = () => s.t.run((ctx: MutationCtx) => broken(ctx as unknown as QueryCtx, s.site))
  problems.push(...(await rules()).map((x) => `after the new model: ${x}`))
  // The planned days still come, now under the new names.
  for (let hours = 0; hours < 8 * 24; hours += 6) { vi.advanceTimersByTime(6 * HOUR); await s.t.finishInProgressScheduledFunctions() }
  for (const person of ['admin', 'owner', 'cook'] as const) await renewSession(s.t, person)
  problems.push(...(await rules()).map((x) => `days after the new model: ${x}`))
  return problems
}

/**
 * The site after its random life goes through `ginko export` and `ginko import` into a second platform. There it must be the
 * same website, give the same backup again and keep every rule. A restored entry and file has a new id.
 */
async function restored(s: Setup): Promise<string[]> {
  vi.stubEnv('GINKO_LOCAL', '1')
  const second = await setup()
  const dir = await tempDir()
  await exportOf(s, dir)
  await importSite({ dir, ...localOf(second), log: () => undefined, batchBytes: 20_000 })
  const backup = (of: Setup) => of.t.query(internal.backup.snapshot, { site: of.site })
  const [was, now] = [await backup(s), await backup(second)]
  const problems: string[] = []
  const inside = new Set(was.files.map((file) => file.id as string))
  for (const { _id, name } of await s.t.run((ctx) => ctx.db.query('uploads').collect())) {
    if (!inside.has(_id) && JSON.stringify(was.entries).includes(_id)) problems.push(`the backup names ${name} and does not hold it`)
  }
  // Both lists come in the same order, so the new id of each row is at its place.
  const ids = new Map<string, string>()
  for (const list of ['entries', 'files', 'folders'] as const) {
    if (was[list].length !== now[list].length) return [`the backup holds ${was[list].length} ${list}, the restored site ${now[list].length}`]
    for (const [i, row] of was[list].entries()) ids.set(now[list][i]!.id, row.id)
  }
  const asBefore = (json: string) => json.replace(/[a-z0-9;]{20,}/g, (id) => ids.get(id) ?? id)
  // The stored copy of a file and the schema's revision are new, too.
  const sameForm = (json: string) => json.replace(/\/[a-z0-9;]+_storage/g, '').replace(/"schemaRev":\d+/g, '')
  for (const list of ['entries', 'files', 'folders'] as const) {
    for (const [i, row] of was[list].entries()) {
      const plain = (value: object) => stableJson(JSON.parse(JSON.stringify(value, (key, x: unknown) => (['url', 'rev', 'contentAt'].includes(key) || (key === 'state' && x === 'live') ? undefined : x))) as Json)
      const [a, b] = [plain(row), asBefore(plain(now[list][i]!))]
      if (a !== b) problems.push(`restored ${list} ${i} differ\n${firstDifference(a, b)}`)
    }
  }
  const [web, webNow] = await Promise.all([s, second].map((of) => of.t.run((ctx: MutationCtx) => website(ctx as unknown as QueryCtx, of.site))))
  const [page, pageNow] = [sameForm(web!), asBefore(sameForm(webNow!))]
  if (page !== pageNow) problems.push(`the restored website differs\n${firstDifference(page, pageNow)}`)
  problems.push(...(await second.t.run((ctx: MutationCtx) => broken(ctx as unknown as QueryCtx, second.site))).map((x) => `restored: ${x}`))
  return problems
}

async function renewNeu(s: Site) {
  const { components } = await import('../convex/_generated/api')
  const now = Date.now()
  await s.t.mutation(components.betterAuth.adapter.deleteOne, { model: 'session', where: [{ field: 'id', value: 's-u-neu' }] })
  await s.t.mutation(components.betterAuth.adapter.create, { model: 'session', data: { id: 's-u-neu', token: `token-neu-${now}`, userId: 'u-neu', expiresAt: now + 24 * HOUR, createdAt: now, updatedAt: now, ipAddress: null, userAgent: null } })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
  vi.stubEnv('GINKO_MAIL', 'outbox')
  vi.stubEnv('SITE_URL', 'https://ginko.test')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  return removeTempDirs()
})

it.each(Array.from({ length: count }, (_, i) => first + i))('random use, seed %i', async (seed) => {
  const { log, problems } = await play(seed, steps, tally)
  if (process.env.GINKO_FUZZ) process.stdout.write(`TALLY ${JSON.stringify(tally)}\nREF ${JSON.stringify(refusals)}\n`)
  expect(problems, `seed ${seed}, step ${log.length}: ${problems.join(' ; ')}\n${log.slice(-8).map((x) => JSON.stringify(x).slice(0, 700)).join('\n')}`).toEqual([])
}, 110_000)
