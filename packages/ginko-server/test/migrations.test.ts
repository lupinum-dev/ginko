// The data migrations that run by themselves after a deploy (convex/lib/migrations.ts): `migrations:runPending` starts
// what is pending, the steps run one after another, and a stopped one starts again from where it stopped.
import { checkSchema, diffSchema, entryBytes, serializeSchema, type Schema } from '@lupinum/ginko/internal'
import { statusRules } from '@lupinum/ginko/patterns'
import { convexTest } from 'convex-test'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { MIGRATIONS } from '../convex/lib/migrations'
import schema from '../convex/schema'
import restaurant from '../../../sites/restaurant/ginko.config.ts'
import { bundleId, kitchen, opId, people, setRoles, setup } from './setup'

type Backend = Awaited<ReturnType<typeof setup>>['t']

const modules = import.meta.glob(['../convex/**/*.*s', '!../convex/**/*.test.ts', '!../convex/betterAuth/**'])

const runs = (t: Backend) => t.run((ctx) => ctx.db.query('serverMigrations').collect())
const jobs = (t: Backend, name?: string) => t.run(async (ctx) => (await ctx.db.system.query('_scheduled_functions').collect())
  .filter((job) => name === undefined || job.name === name))
const pending = async (t: Backend, name: string) => (await jobs(t, name)).filter((job) => job.state.kind === 'pending')

/** One scheduled step and nothing after it (the clock stays before later timers such as sign-in expiry). */
async function oneStep(t: Backend) {
  vi.advanceTimersByTime(1)
  await t.finishInProgressScheduledFunctions()
}

/** The cook asks for a new description of `entry`: a request, because "Gericht bearbeiten" needs approval here. */
async function cookAsks(s: Awaited<ReturnType<typeof setup>>, entry: Id<'entries'>) {
  await setRoles(s, { kitchen: { alone: kitchen.alone.filter((item) => item !== 'menu.edit'), withYes: ['menu.edit', ...kitchen.withYes] } })
  return (await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.edit', entry, baseRev: 1, fields: { description: { de: 'Neu' } } }) as { proposal: Id<'proposals'> }).proposal
}

describe('migrations.runPending', () => {
  // Wrong behaviour caught: after a deploy a migration never starts, the chain stops after the first page or the first
  // migration, or a deployment with old rows keeps them (budget counters off, `orderRevs` left on the site row).
  it('runs every listed migration once, in order, on a deployment with old data', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const entry = s.entries.legal!
    await s.t.run(async (ctx) => {
      await ctx.db.patch(entry, { trees: '{}', bytes: 99_999, treeBytes: undefined, contentAt: undefined })
      await ctx.db.patch(s.site, { bytes: 1, trashBytes: undefined, treeBytes: undefined, orderRevs: { menu: 3 } })
    })
    expect(await s.t.mutation(internal.migrations.runPending, {})).toBe(`Migrations: started ${MIGRATIONS[0]!.name} (10 pending). Progress: npx convex run ops:status`)
    await s.t.finishAllScheduledFunctions(vi.runAllTimers)

    expect((await runs(s.t)).map((r) => [r.name, r.state])).toEqual(MIGRATIONS.map((m) => [m.name, 'done']))
    const site = (await s.t.run((ctx) => ctx.db.get(s.site)))!
    expect(site.orderRevs).toBeUndefined()
    expect((await s.t.run((ctx) => ctx.db.get(entry)))!.trees).toBeUndefined()
    // The recount ran after the entry migration: the counters are the sums over the migrated entries.
    const status = await s.t.query(internal.entries.storageStatus, { cursor: null })
    expect(status.sites).toMatchObject([{ site: 'restaurant', legacyRows: 0, countersMatch: true }])
    expect((await s.t.query(internal.ops.status, {}))!.migrations).toEqual({ done: 10, pending: [], running: null, stopped: null, skipped: [] })
  })

  // Wrong behaviour caught: every deploy runs the finished migrations again.
  it('starts nothing once all are done', async () => {
    vi.useFakeTimers()
    const s = await setup()
    await s.t.mutation(internal.migrations.runPending, {})
    await s.t.finishAllScheduledFunctions(vi.runAllTimers)
    const before = (await jobs(s.t)).length
    expect(await s.t.mutation(internal.migrations.runPending, {})).toBe('Migrations: all 10 done.')
    expect(await jobs(s.t)).toHaveLength(before)
  })

  // Wrong behaviour caught: two deploys in quick succession start the same migration twice.
  it('leaves a running migration alone', async () => {
    vi.useFakeTimers()
    const s = await setup()
    await s.t.mutation(internal.migrations.runPending, {})
    expect(await s.t.mutation(internal.migrations.runPending, {})).toBe(`Migrations: ${MIGRATIONS[0]!.name} still running (page 1).`)
    expect(await pending(s.t, 'entries:migrateStorage')).toHaveLength(1)
    expect(await runs(s.t)).toHaveLength(1)
  })

  // Wrong behaviour caught: a fresh install starts the chain over empty tables or reports work that does not exist.
  it('records every migration as done on a fresh deployment without running any', async () => {
    const t = convexTest(schema, modules)
    expect(await t.mutation(internal.migrations.runPending, {})).toBe('Migrations: fresh deployment, 10 recorded as done.')
    expect((await runs(t)).map((r) => [r.name, r.state, r.baseline])).toEqual(MIGRATIONS.map((m) => [m.name, 'done', true]))
    expect(await jobs(t)).toEqual([])
  })

  // Wrong behaviour caught: a stopped migration goes unnoticed (nothing in ops:status), never starts again, or starts
  // again from the first page instead of where it stopped.
  it('shows a stopped migration and starts it again from its saved cursor', async () => {
    vi.useFakeTimers()
    const s = await setup()
    await s.t.mutation(internal.migrations.runPending, {})
    await oneStep(s.t) // the first page of the entries (the fixture has more than one page)
    const [row] = await runs(s.t)
    expect(row).toMatchObject({ pages: 1, state: 'running' })
    // Canceled in the dashboard; a page that throws ends the same way, as `failed`.
    await s.t.run((ctx) => ctx.scheduler.cancel(row!.job!))
    expect((await s.t.query(internal.ops.status, {}))!.migrations).toMatchObject({
      running: null, stopped: { name: MIGRATIONS[0]!.name, pages: 1, error: 'canceled' },
    })

    expect(await s.t.mutation(internal.migrations.runPending, {})).toBe(`Migrations: ${MIGRATIONS[0]!.name} stopped at page 2: canceled. Restarted from there.`)
    const [restarted] = await pending(s.t, 'entries:migrateStorage')
    expect(restarted!.args[0]).toEqual({ run: row!._id, cursor: row!.cursor })
    expect(row!.cursor).not.toBeNull()
    expect((await runs(s.t))[0]).toMatchObject({ attempts: 2 })
    await s.t.finishAllScheduledFunctions(vi.runAllTimers)
    expect((await s.t.query(internal.ops.status, {}))!.migrations).toMatchObject({ done: 10, stopped: null })
  })
})

describe('2026-11-25-dated-changes (D130)', () => {
  /** The other migrations as done, so runPending starts this one alone; then its pages, one step at a time. */
  async function runThisOne(s: Awaited<ReturnType<typeof setup>>) {
    await s.t.run(async (ctx) => {
      for (const m of MIGRATIONS.filter((m) => m.name !== '2026-11-25-dated-changes')) await ctx.db.insert('serverMigrations', { name: m.name, state: 'done', cursor: null, pages: 0, attempts: 0, startedAt: 0, finishedAt: 0 })
    })
    expect(await s.t.mutation(internal.migrations.runPending, {})).toMatch('started 2026-11-25-dated-changes')
    for (let page = 0; page < 5 && (await runs(s.t)).some((r) => r.state === 'running'); page++) await oneStep(s.t)
    expect((await runs(s.t)).every((r) => r.state === 'done')).toBe(true)
  }

  // Wrong behaviour caught: after the upgrade, a time on unpublished changes, a request approved for a time or a
  // `planned` price is lost or runs through code that is gone: the change never goes online, a cancelled job still
  // fires, or the stored schema keeps `planned` and every release of the site is refused.
  it('turns the older plans into dated changes, open requests and a schema with timeline', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const { schnitzel, saibling, risotto, contact } = { schnitzel: s.entries['menu-schnitzel']!, saibling: s.entries['menu-saibling']!, risotto: s.entries['menu-risotto']!, contact: s.entries.contact! }
    const later = Date.parse('2026-10-20T08:00:00Z')
    const proposal = await cookAsks(s, s.entries['menu-frittaten']!)
    const before = (await s.t.run((ctx) => ctx.db.get(s.site)))!
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const stored = structuredClone(site.schema) as { bricks: Record<string, { fields: Record<string, unknown>; tasks: { id: string; fields?: string[]; when?: unknown }[]; timeline?: unknown; planned?: unknown }> }
      const menu = stored.bricks.menu!
      menu.fields.nextPrice = { type: 'money', label: 'Geplanter Preis', optional: true, pos: 7 }
      menu.fields.priceFrom = { type: 'date', label: 'Gilt ab', optional: true, pos: 8 }
      menu.planned = { field: 'price', next: 'nextPrice', from: 'priceFrom' }
      delete menu.timeline
      menu.tasks = menu.tasks.map((task) => (task.id === 'price' ? { id: task.id, label: 'Preis ändern', kind: 'edit', pick: true, fields: ['price', 'nextPrice', 'priceFrom'] } : task.id === 'edit' ? { ...task, fields: [...task.fields!, 'nextPrice', 'priceFrom'] } : task)) as typeof menu.tasks
      await ctx.db.patch(s.site, { schema: stored })
      // The stored model is in the older format: the new check refuses it, and the migration must not need it.
      expect(checkSchema(stored as unknown as Schema, statusRules)).not.toEqual([])
      const plan = async (entry: Id<'entries'>, next: number, from: string) => {
        const row = (await ctx.db.get(entry))!
        await ctx.db.patch(entry, { data: { ...(row.data as object), nextPrice: { amount: next }, priceFrom: from } })
      }
      await plan(schnitzel, 2290, '2026-10-18')
      await plan(saibling, 1590, '2026-10-01')
      const timed = async (entry: Id<'entries'>, brick: string, fields: Record<string, unknown>, at: number) => {
        const id = await ctx.db.insert('pendingChanges', { site: s.site, entry, brick, fields, prints: {}, revs: Object.fromEntries(Object.keys(fields).map((k) => [k, 1])), by: people.owner, since: 0, at: 0, publishAt: at })
        await ctx.db.patch(id, { publishJob: await ctx.scheduler.runAt(at, internal.entries.publishDue, { entry, at }) })
      }
      await timed(risotto, 'menu', { price: { amount: 1500 } }, later)
      await timed(contact, 'contact', { city: 'Graz' }, Date.now() - 60_000)
      await ctx.db.patch(proposal, { status: 'scheduled', at: later, decidedBy: people.owner, decidedAt: Date.now(), job: await ctx.scheduler.runAt(later, internal.entries.publishDue, { entry: s.entries['menu-frittaten']!, at: later }) })
    })

    await runThisOne(s)

    const after = await s.t.run(async (ctx) => ({
      site: (await ctx.db.get(s.site))!,
      dated: await ctx.db.query('datedChanges').collect(),
      pending: await ctx.db.query('pendingChanges').collect(),
      proposal: (await ctx.db.get(proposal))!,
      jobs: (await ctx.db.system.query('_scheduled_functions').collect()).filter((j) => j.name === 'entries:publishDue' && j.state.kind === 'pending'),
      entries: Object.fromEntries(await Promise.all([schnitzel, saibling].map(async (id) => [id, (await ctx.db.get(id))!.data]))),
    }))
    // The risotto's time is a dated change of 20 October by the person who saved it; the contact's had passed: it is
    // online now, in the planner's name. No old job is left.
    expect(after.dated.map((d) => [d.entry, d.from, d.fields, d.by ?? null]).sort()).toEqual([
      [risotto, '2026-10-20', { price: { amount: 1500 } }, people.owner],
      [schnitzel, '2026-10-18', { price: { amount: 2290 } }, null],
    ].sort())
    expect(after.pending).toEqual([])
    expect(await s.t.run(async (ctx) => (await ctx.db.get(contact))!.data)).toMatchObject({ city: 'Graz' })
    expect((await s.t.run((ctx) => ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', contact)).collect())).at(-1)).toMatchObject({ kind: 'save', msg: { key: 'history.publishedChanges' }, plannedBy: people.owner })
    expect(after.jobs).toEqual([])
    // The request is open again for a new decision.
    expect([after.proposal.status, after.proposal.at, after.proposal.job, after.proposal.decidedBy]).toEqual(['open', undefined, undefined, undefined])
    // The planned price whose day had come is in the field; the plan fields are gone from the data.
    expect(after.entries[saibling]).toMatchObject({ price: { amount: 1590 } })
    expect(after.entries[schnitzel]).toMatchObject({ price: { amount: 2190 } })
    for (const data of Object.values(after.entries)) expect(Object.keys(data as object)).not.toEqual(expect.arrayContaining(['nextPrice']))
    // The stored schema: no plan, the coming price public, the price task asks for the day; the edit task cannot.
    const menu = (after.site.schema as { bricks: Record<string, any> }).bricks.menu
    expect([menu.planned, menu.fields.nextPrice, menu.fields.priceFrom, menu.timeline]).toEqual([undefined, undefined, undefined, { public: ['price'] }])
    expect(menu.tasks.find((t: { id: string }) => t.id === 'price')).toEqual({ id: 'price', label: 'Preis ändern', kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask' } })
    expect(menu.tasks.find((t: { id: string }) => t.id === 'edit').when).toBeUndefined()
    expect(checkSchema(after.site.schema as Schema, statusRules)).toEqual([])
    // contentRev rises with the converted model, the risotto's change of a public field and the contact going online.
    expect([after.site.schemaRev, after.site.contentRev]).toEqual([before.schemaRev + 1, before.contentRev + 3])
    // The coming price is on the website's bundle the way a new dated change is.
    const bundle = await (await s.t.fetch('/bundle/restaurant?format=4&locale=de')).json() as { bricks: { menu: { items: { id: string; upcoming?: unknown }[] } } }
    const id = await bundleId(s, schnitzel)
    expect(bundle.bricks.menu.items.find((i) => i.id === id)?.upcoming).toEqual([{ from: '2026-10-18', data: { price: { amount: 2290, currency: 'EUR' } } }])
  })

  /** The menu's stored model as before D129: a `planned` price with its two plan fields. */
  async function withPlanned(s: Awaited<ReturnType<typeof setup>>, site = s.site) {
    await s.t.run(async (ctx) => {
      const stored = structuredClone((await ctx.db.get(site))!.schema) as { bricks: Record<string, { fields: Record<string, unknown>; planned?: unknown; timeline?: unknown }> }
      const menu = stored.bricks.menu!
      menu.fields.nextPrice = { type: 'money', label: 'Geplanter Preis', optional: true, pos: 7 }
      menu.fields.priceFrom = { type: 'date', label: 'Gilt ab', optional: true, pos: 8 }
      menu.planned = { field: 'price', next: 'nextPrice', from: 'priceFrom' }
      delete menu.timeline
      await ctx.db.patch(site, { schema: stored as never })
    })
  }
  const timedRow = (s: Awaited<ReturnType<typeof setup>>, entry: Id<'entries'>, fields: Record<string, unknown>, publishAt: number) =>
    s.t.run((ctx) => ctx.db.insert('pendingChanges', { site: s.site, entry, brick: 'menu', fields, prints: {}, revs: Object.fromEntries(Object.keys(fields).map((k) => [k, 1])), by: people.owner, since: 0, at: 0, publishAt }))
  const datedRows = (s: Awaited<ReturnType<typeof setup>>) => s.t.run(async (ctx) => (await ctx.db.query('datedChanges').collect()).map((d) => [d.entry, d.from, d.fields]))

  // Wrong behaviour caught: the timed changes were converted with the old model, so a plan field in them became a
  // dated change of a field the converted model no longer has (it stops on its day, and no form shows it).
  it('converts the planned rule first, then a timed change with the converted model', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const risotto = s.entries['menu-risotto']!
    await withPlanned(s)
    await timedRow(s, risotto, { price: { amount: 1500 }, nextPrice: { amount: 1600 } }, Date.parse('2026-10-20T08:00:00Z'))
    await runThisOne(s)
    expect(await datedRows(s)).toEqual([[risotto, '2026-10-20', { price: { amount: 1500 } }]])
    expect(await s.t.run((ctx) => ctx.db.query('pendingChanges').collect())).toEqual([])
    // H3.24. Wrong behaviour caught: the unpublished planned price went without a word, so nobody plans it again.
    const lines = (await s.t.run((ctx) => ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', risotto)).collect())).filter((c) => c.kind === 'planDropped')
    expect(lines.map((c) => c.sentence)).toEqual(['„Kürbisrisotto“: Die unveröffentlichte Planung (Geplanter Preis) gibt es nicht mehr. Bitte plane sie neu.'])
  })

  // A4. Wrong behaviour caught: a request approved for a time opened again without a word on its entry (nobody learns
  // why the change did not come), or a release member lost the schedule of its release.
  it('opens a request approved for a time with a history line, and leaves a release member alone', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const dish = s.entries['menu-frittaten']!
    const later = Date.parse('2026-10-20T08:00:00Z')
    const single = await cookAsks(s, dish)
    const member = await s.t.run(async (ctx) => {
      const release = await ctx.db.insert('releases', { site: s.site, name: 'Herbst', at: later, status: 'scheduled', createdBy: people.owner, createdAt: 0, decidedBy: people.owner, decidedAt: 0 })
      const p = (await ctx.db.get(single))!
      const { _id, _creationTime, ...copy } = p
      const id = await ctx.db.insert('proposals', { ...copy, release, status: 'scheduled', at: later, decidedBy: people.owner, decidedAt: 0 })
      await ctx.db.patch(single, { status: 'scheduled', at: later, decidedBy: people.owner, decidedAt: 0 })
      return id
    })
    await runThisOne(s)
    const after = await s.t.run(async (ctx) => ({
      single: (await ctx.db.get(single))!,
      member: (await ctx.db.get(member))!,
      lines: (await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', dish)).collect()).filter((c) => c.kind === 'requestReopened'),
    }))
    expect([after.single.status, after.member.status, after.member.at]).toEqual(['open', 'scheduled', later])
    expect(after.lines).toMatchObject([{ actor: 'system', msg: { key: 'history.requestReopened', params: { at: later } } }])
    expect(after.lines[0]!.sentence).toBe('Anfrage zu „Frittatensuppe“ wieder offen: Sie hatte ein Ja für 20. Okt., 10:00. Wer Ja sagen darf, antwortet neu.')
  })

  // A3. Wrong behaviour caught: a time whose day had come (also one that passed between the deploy and the step) left
  // the changes unpublished, though the person had planned them for then; or the day was read in UTC, not the site's.
  it.each([
    ['later today', '2026-10-08T18:00:00Z', 'online'],
    ['an hour ago', '2026-10-08T09:00:00Z', 'online'],
    ['20 October 01:30 in Vienna, still 19 October in UTC', '2026-10-19T23:30:00Z', '2026-10-20'],
  ])('a time %s', async (_, at, expected) => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
    const s = await setup()
    const risotto = s.entries['menu-risotto']!
    await timedRow(s, risotto, { price: { amount: 1500 } }, Date.parse(at))
    await runThisOne(s)
    const price = (await s.t.run((ctx) => ctx.db.get(risotto)))!.data as { price: unknown }
    if (expected === 'online') {
      expect([price.price, await datedRows(s)]).toEqual([{ amount: 1500 }, []])
    } else {
      expect(await datedRows(s)).toEqual([[risotto, expected, { price: { amount: 1500 } }]])
    }
    expect(await s.t.run((ctx) => ctx.db.query('pendingChanges').collect())).toEqual([])
  })

  // A3. Wrong behaviour caught: a change whose day has come goes online although the check refuses it.
  it('keeps a due change the check refuses unpublished, with a history line', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
    const s = await setup()
    const risotto = s.entries['menu-risotto']!
    await timedRow(s, risotto, { price: { amount: -5 } }, Date.parse('2026-10-08T09:00:00Z'))
    await runThisOne(s)
    expect(((await s.t.run((ctx) => ctx.db.get(risotto)))!.data as { price: unknown }).price).not.toEqual({ amount: -5 })
    expect((await s.t.run((ctx) => ctx.db.query('pendingChanges').collect())).map((p) => [p.fields, p.publishAt ?? null])).toEqual([[{ price: { amount: -5 } }, null]])
    expect((await s.t.run((ctx) => ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', risotto)).collect())).at(-1)).toMatchObject({ kind: 'unschedule' })
  })

  // G1. Wrong behaviour caught: a planned price and another change of the same day became two rows of one day, and every
  // later save into that day was refused ("two changes have the day").
  it.each([
    ['a timed unpublished change', async (s: Awaited<ReturnType<typeof setup>>, entry: Id<'entries'>) => {
      await timedRow(s, entry, { veg: 'vegan' }, Date.parse('2026-10-20T08:00:00Z'))
    }],
    ['a dated change saved since the deploy', async (s: Awaited<ReturnType<typeof setup>>, entry: Id<'entries'>) => {
      await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry, baseRev: 1, fields: { veg: 'vegan' }, from: '2026-10-20' })
    }],
  ])('joins a planned value and %s of the same day into one row', async (_, other) => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
    const s = await setup()
    const schnitzel = s.entries['menu-schnitzel']!
    await withPlanned(s)
    await s.t.run(async (ctx) => {
      const row = (await ctx.db.get(schnitzel))!
      await ctx.db.patch(schnitzel, { data: { ...(row.data as object), nextPrice: { amount: 2290 }, priceFrom: '2026-10-20' } })
    })
    await other(s, schnitzel)
    await runThisOne(s)
    expect(await datedRows(s)).toEqual([[schnitzel, '2026-10-20', { price: { amount: 2290 }, veg: 'vegan' }]])
  })

  /** The schnitzel with a planned price before D129. */
  async function plannedSchnitzel(s: Awaited<ReturnType<typeof setup>>, price: number, from: string) {
    const schnitzel = s.entries['menu-schnitzel']!
    await withPlanned(s)
    await s.t.run(async (ctx) => {
      const row = (await ctx.db.get(schnitzel))!
      await ctx.db.patch(schnitzel, { data: { ...(row.data as object), nextPrice: { amount: price }, priceFrom: from } })
    })
    return schnitzel
  }
  const kept = (s: Awaited<ReturnType<typeof setup>>, entry: Id<'entries'>) => s.t.run(async (ctx) => ({
    pending: (await ctx.db.query('pendingChanges').collect()).map((p) => [p.fields, p.publishAt ?? null]),
    line: (await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry)).collect()).at(-1),
  }))

  // H3.21. Wrong behaviour caught: a planned price and a timed price of the same day became one row, and the timed one
  // silently replaced the planned one (or the other way round).
  it('keeps a timed change unpublished when the row of its day already sets the same field', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
    const s = await setup()
    const schnitzel = await plannedSchnitzel(s, 2290, '2026-10-20')
    await timedRow(s, schnitzel, { price: { amount: 1500 } }, Date.parse('2026-10-20T08:00:00Z'))
    await runThisOne(s)
    expect(await datedRows(s)).toEqual([[schnitzel, '2026-10-20', { price: { amount: 2290 } }]])
    const after = await kept(s, schnitzel)
    expect(after.pending).toEqual([[{ price: { amount: 1500 } }, null]])
    expect(after.line).toMatchObject({ kind: 'unschedule', msg: { key: 'history.changesUnscheduled' } })
  })

  // H3.22. Wrong behaviour caught: a passed plan wrote the price during the migration, and a timed price for a later
  // day, saved before that, became a dated change on top of it without the check "Publish" with a day makes.
  it('keeps a timed change for a later day unpublished when its field changed online since the save', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
    const s = await setup()
    const schnitzel = await plannedSchnitzel(s, 1200, '2026-10-01')
    const rev = await s.t.run(async (ctx) => ((await ctx.db.get(schnitzel))!.fieldRevs as Record<string, number>).price ?? 0)
    await s.t.run((ctx) => ctx.db.insert('pendingChanges', { site: s.site, entry: schnitzel, brick: 'menu', fields: { price: { amount: 1100 } }, prints: {}, revs: { price: rev }, by: people.owner, since: 0, at: 0, publishAt: Date.parse('2026-10-20T08:00:00Z') }))
    await runThisOne(s)
    expect([((await s.t.run((ctx) => ctx.db.get(schnitzel)))!.data as { price: unknown }).price, await datedRows(s)]).toEqual([{ amount: 1200 }, []])
    const after = await kept(s, schnitzel)
    expect(after.pending).toEqual([[{ price: { amount: 1100 } }, null]])
    expect(after.line).toMatchObject({ kind: 'unschedule', msg: { key: 'history.changesUnscheduled' } })
  })

  // H3.23. Wrong behaviour caught: an empty plan day sorts before every day, so the planned price went online at once.
  it('treats a plan day that is no date as no plan', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-08T10:00:00Z'))
    const s = await setup()
    const schnitzel = await plannedSchnitzel(s, 1200, '')
    await runThisOne(s)
    const data = (await s.t.run((ctx) => ctx.db.get(schnitzel)))!.data as Record<string, unknown>
    expect([data.price, Object.hasOwn(data, 'nextPrice'), Object.hasOwn(data, 'priceFrom'), await datedRows(s)]).toEqual([{ amount: 2190 }, false, false, []])
    // I2.7. Wrong behaviour caught: the set plan value went without a word, so nobody plans it again.
    const lines = (await s.t.run((ctx) => ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', schnitzel)).collect())).filter((c) => c.kind === 'planDropped')
    expect(lines.map((c) => [c.msg?.key, c.sentence?.includes('(Geplanter Preis)')])).toEqual([['history.planDropped', true]])
  })

  // Wrong behaviour caught: the migration cancels a job that already ran or failed, which rewrites its record in
  // `_scheduled_functions` (the only place a failed run is remembered) as cancelled. This guards the record under
  // convex-test, which rewrites it; the real backend leaves a finished job as it is.
  it('cancels only a job that still waits', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const at = Date.parse('2026-10-20T08:00:00Z')
    const job = await s.t.run(async (ctx) => {
      // An old run of the time that already ran (it finds another time on the row and does nothing).
      const id = await ctx.scheduler.runAfter(0, internal.entries.publishDue, { entry: s.entries['menu-risotto']!, at: 0 })
      await ctx.db.insert('pendingChanges', { site: s.site, entry: s.entries['menu-risotto']!, brick: 'menu', fields: { price: { amount: 1500 } }, prints: {}, revs: { price: 1 }, by: people.owner, since: 0, at: 0, publishAt: at, publishJob: id })
      return id
    })
    await oneStep(s.t)
    const ran = (await s.t.run((ctx) => ctx.db.system.get(job)))!.state.kind
    expect(ran).not.toBe('pending')
    await runThisOne(s)
    expect((await s.t.run((ctx) => ctx.db.system.get(job)))!.state.kind).toBe(ran)
  })

  // Wrong behaviour caught: the migration touches a site that has none of the older plans (a new schemaRev makes every
  // release look like a model change; a new contentRev empties the website's cache).
  it('leaves a site without older plans as it is', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const read = () => s.t.run(async (ctx) => ({ site: (await ctx.db.get(s.site))!, changes: (await ctx.db.query('changes').collect()).length, dated: (await ctx.db.query('datedChanges').collect()).length }))
    const before = await read()
    await runThisOne(s)
    const after = await read()
    expect([after.site.schema, after.site.schemaRev, after.site.contentRev, after.changes, after.dated]).toEqual([before.site.schema, before.site.schemaRev, before.site.contentRev, before.changes, 0])
  })

  // A8. Wrong behaviour caught: a second run changes a converted site again; a planned value of an entry in the trash
  // comes back as a waiting change; the byte counters keep the bytes of the plan fields; or the site's next release
  // with the gastro preset is refused against the converted model.
  it('runs twice without a second change, leaves the trash without a change, counts bytes, and a release passes', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const [schnitzel, risotto] = [s.entries['menu-schnitzel']!, s.entries['menu-risotto']!]
    await withPlanned(s)
    await s.t.run(async (ctx) => {
      for (const [entry, deleted] of [[schnitzel, false], [risotto, true]] as const) {
        const row = (await ctx.db.get(entry))!
        const data = { ...(row.data as object), nextPrice: { amount: 2290 }, priceFrom: '2026-10-18' }
        const bytes = entryBytes(data, row.prints as never)
        const site = (await ctx.db.get(s.site))!
        await ctx.db.patch(entry, { data, bytes, ...(deleted ? { deletedAt: Date.now() } : {}) })
        await ctx.db.patch(s.site, deleted ? { bytes: site.bytes - row.bytes, trashBytes: (site.trashBytes ?? 0) + bytes } : { bytes: site.bytes - row.bytes + bytes })
      }
    })
    const read = () => s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const entries = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site)).collect()
      const sum = (rows: typeof entries) => rows.reduce((n, e) => n + e.bytes, 0)
      return {
        counters: [site.bytes, site.trashBytes ?? 0], sums: [sum(entries.filter((e) => !e.deletedAt)), sum(entries.filter((e) => e.deletedAt))],
        site: [site.schema, site.schemaRev, site.contentRev], dated: (await ctx.db.query('datedChanges').collect()).map((d) => [d.entry, d.from, d.fields]),
        changes: (await ctx.db.query('changes').collect()).length, data: entries.map((e) => e.data),
      }
    })
    const before = await read()
    expect(before.counters).toEqual(before.sums)
    await runThisOne(s)
    const after = await read()
    expect(after.counters).toEqual(after.sums)
    expect(after.counters[0]).toBeLessThan(before.counters[0]!)
    expect(after.counters[1]).toBeLessThan(before.counters[1]!)
    expect(after.dated).toEqual([[schnitzel, '2026-10-18', { price: { amount: 2290 } }]])
    expect(JSON.stringify(after.data)).not.toContain('nextPrice')

    await s.t.mutation(internal.datedChanges.migrateOneSite, { site: s.site })
    expect(await read()).toEqual(after)
    expect(diffSchema(after.site[0] as Schema, serializeSchema(restaurant)).rejected).toEqual([])
  })

  // A2. Wrong behaviour caught: the migration reads the stored model through code written for the new format, so a site
  // whose model is older (no `listing`, `visible` instead of `showUntil`, format 2) is not converted at all.
  it('converts a site whose stored model is an old format', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const [risotto, schnitzel, saibling] = [s.entries['menu-risotto']!, s.entries['menu-schnitzel']!, s.entries['menu-saibling']!]
    // The restaurant's stored model as the repository had it before `listing` (contracts/restaurant/schema.json at 67821142).
    const old = JSON.parse(readFileSync(new URL('./fixtures/restaurant-schema-before-listing.json', import.meta.url), 'utf8'))
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.site, { schema: old })
      for (const [entry, next, from] of [[schnitzel, 2290, '2026-10-18'], [saibling, 1590, '2026-10-01']] as const) {
        const row = (await ctx.db.get(entry))!
        await ctx.db.patch(entry, { data: { ...(row.data as object), nextPrice: { amount: next }, priceFrom: from } })
      }
    })
    await timedRow(s, risotto, { price: { amount: 1500 } }, Date.parse('2026-10-20T08:00:00Z'))
    await runThisOne(s)
    expect((await s.t.query(internal.ops.status, {}))!.migrations.skipped).toEqual([])
    const menu = ((await s.t.run((ctx) => ctx.db.get(s.site)))!.schema as { bricks: Record<string, any> }).bricks.menu
    expect([menu.planned, menu.fields.nextPrice, menu.fields.priceFrom, menu.timeline]).toEqual([undefined, undefined, undefined, { public: ['price'] }])
    expect(menu.tasks.find((t: { id: string }) => t.id === 'price')).toMatchObject({ fields: ['price'], when: { from: 'ask' } })
    expect((await datedRows(s)).sort()).toEqual([[risotto, '2026-10-20', { price: { amount: 1500 } }], [schnitzel, '2026-10-18', { price: { amount: 2290 } }]].sort())
    expect(((await s.t.run((ctx) => ctx.db.get(saibling)))!.data as { price: unknown }).price).toEqual({ amount: 1590 })
  })

  // A1. Wrong behaviour caught: one timed change the migration cannot convert (here of a brick the stored model no
  // longer has, so even its title cannot be read) stops the whole site.
  it('keeps a timed change it cannot convert unpublished and converts the rest of the site', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const [risotto, schnitzel] = [s.entries['menu-risotto']!, s.entries['menu-schnitzel']!]
    await timedRow(s, risotto, { price: { amount: 1500 } }, Date.parse('2026-10-20T08:00:00Z'))
    await s.t.run((ctx) => ctx.db.insert('pendingChanges', { site: s.site, entry: s.entries.contact!, brick: 'gone', fields: { city: 'Graz' }, prints: {}, revs: { city: 1 }, by: people.owner, since: 0, at: 0, publishAt: Date.parse('2026-10-20T08:00:00Z') }))
    await s.t.run((ctx) => ctx.db.patch(s.entries.contact!, { brick: 'gone' }))
    await withPlanned(s)
    await s.t.run(async (ctx) => {
      const row = (await ctx.db.get(schnitzel))!
      await ctx.db.patch(schnitzel, { data: { ...(row.data as object), nextPrice: { amount: 2290 }, priceFrom: '2026-10-25' } })
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await runThisOne(s)
    expect(log.mock.calls.map((c) => String(c[0]).replace(/changes \S+ stay/, 'changes … stay'))).toEqual(['Migration 2026-11-25-dated-changes: unpublished changes … stay without a time (TypeError).'])
    log.mockRestore()
    expect((await s.t.query(internal.ops.status, {}))!.migrations.skipped).toEqual([])
    expect((await datedRows(s)).sort()).toEqual([[risotto, '2026-10-20', { price: { amount: 1500 } }], [schnitzel, '2026-10-25', { price: { amount: 2290 } }]].sort())
    const kept = await s.t.run(async (ctx) => ({
      held: (await ctx.db.query('pendingChanges').collect()).map((p) => [p.entry, p.publishAt ?? null]),
      line: (await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', s.entries.contact!)).collect()).at(-1)!,
    }))
    expect(kept.held).toEqual([[s.entries.contact!, null]])
    expect(kept.line).toMatchObject({ kind: 'unschedule', msg: { key: 'history.changesUnscheduled', params: { title: 'gone' } } })
  })

  // Wrong behaviour caught: one site the migration cannot convert stops it for every other site, or leaves that site
  // half converted, and nobody learns which site it was.
  it('reports a site it cannot convert by name and converts the others', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const menuFields = structuredClone(((await s.t.run((ctx) => ctx.db.get(s.site)))!.schema as Schema).bricks.menu!.fields)
    const second = await s.t.run(async (ctx) => {
      const { _id, _creationTime, ...site } = (await ctx.db.get(s.site))!
      const stored = structuredClone(site.schema) as { bricks: Record<string, { fields: Record<string, unknown>; planned?: unknown; timeline?: unknown }> }
      stored.bricks.menu!.fields.nextPrice = { type: 'money', label: 'Geplanter Preis', optional: true, pos: 7 }
      stored.bricks.menu!.fields.priceFrom = { type: 'date', label: 'Gilt ab', optional: true, pos: 8 }
      stored.bricks.menu!.planned = { field: 'price', next: 'nextPrice', from: 'priceFrom' }
      return ctx.db.insert('sites', { ...site, slug: 'zweite', schema: stored })
    })
    // The restaurant has a timed unpublished change, and a planned rule on a brick whose stored fields cannot be read.
    await timedRow(s, s.entries['menu-risotto']!, { price: { amount: 1500 } }, Date.parse('2026-10-20T08:00:00Z'))
    await withPlanned(s)
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const stored = structuredClone(site.schema) as { bricks: Record<string, { fields: unknown }> }
      stored.bricks.menu!.fields = null
      await ctx.db.patch(s.site, { schema: stored as unknown as typeof site.schema })
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await runThisOne(s)
    expect(log.mock.calls).toEqual([['Migration 2026-11-25-dated-changes: site restaurant not converted (TypeError); the other sites go on.']])
    log.mockRestore()
    expect((await s.t.query(internal.ops.status, {}))!.migrations.skipped).toEqual([{ migration: '2026-11-25-dated-changes', site: 'restaurant', id: s.site, kind: 'TypeError' }])
    const after = await s.t.run(async (ctx) => ({ restaurant: (await ctx.db.query('pendingChanges').collect())[0]!, second: (await ctx.db.get(second))! }))
    // Nothing of the restaurant is half written: its change keeps its time.
    expect(after.restaurant.publishAt).toBe(Date.parse('2026-10-20T08:00:00Z'))
    // The planned field joins the menu's timeline, next to `soldOut` that the stored schema has already (round Q-2).
    expect((after.second.schema as { bricks: Record<string, { planned?: unknown; timeline?: unknown }> }).bricks.menu).toMatchObject({ timeline: { public: ['price', 'soldOut'] } })
    expect((after.second.schema as { bricks: Record<string, { planned?: unknown }> }).bricks.menu!.planned).toBeUndefined()

    // G2. Wrong behaviour caught: the run is done, so nothing ever converts the skipped site, and the list never empties.
    // Its stored fields are fixed by hand, then the one command of internals/migrations.md runs it again.
    await s.t.run(async (ctx) => {
      const stored = (await ctx.db.get(s.site))!.schema as { bricks: Record<string, { fields: unknown }> }
      stored.bricks.menu!.fields = { ...menuFields, nextPrice: { type: 'money', label: 'Geplanter Preis', optional: true, pos: 7 }, priceFrom: { type: 'date', label: 'Gilt ab', optional: true, pos: 8 } }
      await ctx.db.patch(s.site, { schema: stored as never })
    })
    await s.t.mutation(internal.datedChanges.migrateOneSite, { site: s.site })
    expect((await s.t.query(internal.ops.status, {}))!.migrations.skipped).toEqual([])
    const fixed = (await s.t.run((ctx) => ctx.db.get(s.site)))!.schema as { bricks: Record<string, { planned?: unknown; timeline?: unknown }> }
    expect([fixed.bricks.menu!.planned, fixed.bricks.menu!.timeline]).toEqual([undefined, { public: ['price'] }])
    expect(await datedRows(s)).toEqual([[s.entries['menu-risotto']!, '2026-10-20', { price: { amount: 1500 } }]])
  })
})

describe('2026-11-29-key-review (D145, ruling 8)', () => {
  // Wrong behaviour caught: after the upgrade an existing key's writes change behaviour (they suddenly wait, or stop
  // waiting) because the site and config settings no longer count; or the site row keeps its old setting.
  it.each<[string, boolean | undefined, boolean | undefined, boolean | undefined, boolean]>([
    ['nothing set: off', undefined, undefined, undefined, false],
    ['the config on', undefined, undefined, true, true],
    ['the site off beats the config on', undefined, false, true, false],
    ['the site on', undefined, true, undefined, true],
    ['the key keeps its own value', false, true, true, false],
  ])('each key gets the value that held for it: %s', async (_name, keyReview, siteReview, configReview, expected) => {
    vi.useFakeTimers()
    const s = await setup()
    const key = await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const schema = structuredClone(site.schema) as Schema & { agents?: { review?: boolean } }
      if (configReview !== undefined) schema.agents = { review: configReview }
      await ctx.db.patch(s.site, { schema, agentReview: siteReview })
      await ctx.db.patch(key.id, { review: keyReview })
      for (const m of MIGRATIONS) if (m.name !== '2026-11-29-key-review') await ctx.db.insert('serverMigrations', { name: m.name, state: 'done', cursor: null, pages: 0, attempts: 0, startedAt: 0, finishedAt: 0 })
    })
    expect(await s.t.mutation(internal.migrations.runPending, {})).toMatch('started 2026-11-29-key-review')
    await s.t.finishAllScheduledFunctions(vi.runAllTimers)
    expect((await runs(s.t)).every((r) => r.state === 'done')).toBe(true)
    expect((await s.t.run((ctx) => ctx.db.get(key.id)))!.review).toBe(expected)
    expect((await s.t.run((ctx) => ctx.db.get(s.site)))!.agentReview).toBeUndefined()
    vi.useRealTimers()
  })
})

describe('2026-11-29-no-groups (D155)', () => {
  // Wrong behaviour caught: after the upgrade a request that had a yes for its group's time stays "scheduled", a state no
  // code reads any more, so it never goes online and nobody can decide it again; its old run still fires; it opens
  // without a word on its entry; or a member keeps pointing at a group that is gone.
  it('opens a member with a yes for the group\'s time with a history line, frees every member and removes the group', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const dish = s.entries['menu-frittaten']!
    const later = Date.parse('2026-10-20T08:00:00Z')
    const planned = await cookAsks(s, dish)
    const waiting = await cookAsks(s, s.entries['menu-saibling']!)
    const job = await s.t.run(async (ctx) => {
      const job = await ctx.scheduler.runAt(later, internal.migrations.runPending, {})
      const group = await ctx.db.insert('releases', { site: s.site, name: 'Herbst', at: later, job, status: 'scheduled', createdBy: people.owner, createdAt: 0, decidedBy: people.owner, decidedAt: 0 })
      await ctx.db.patch(planned, { release: group, status: 'scheduled', at: later, decidedBy: people.owner, decidedAt: 0 })
      await ctx.db.patch(waiting, { release: group })
      for (const m of MIGRATIONS) if (m.name !== '2026-11-29-no-groups') await ctx.db.insert('serverMigrations', { name: m.name, state: 'done', cursor: null, pages: 0, attempts: 0, startedAt: 0, finishedAt: 0 })
      return job
    })
    expect(await s.t.mutation(internal.migrations.runPending, {})).toMatch('started 2026-11-29-no-groups')
    for (let page = 0; page < 3 && (await runs(s.t)).some((r) => r.state === 'running'); page++) await oneStep(s.t)
    const after = await s.t.run(async (ctx) => ({
      planned: (await ctx.db.get(planned))!,
      waiting: (await ctx.db.get(waiting))!,
      groups: await ctx.db.query('releases').collect(),
      job: (await ctx.db.system.get(job))!.state.kind,
      lines: (await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', dish)).collect()).filter((c) => c.kind === 'requestReopened'),
    }))
    expect((await runs(s.t)).every((r) => r.state === 'done')).toBe(true)
    expect([after.planned.status, after.planned.at, after.planned.decidedBy, after.planned.release]).toEqual(['open', undefined, undefined, undefined])
    expect([after.waiting.status, after.waiting.release]).toEqual(['open', undefined])
    expect([after.groups, after.job]).toEqual([[], 'canceled'])
    expect(after.lines.map((c) => c.sentence)).toEqual(['Anfrage zu „Frittatensuppe“ wieder offen: Sie hatte ein Ja für 20. Okt., 10:00. Wer Ja sagen darf, antwortet neu.'])
    // Open again means an owner decides it anew.
    expect(await s.as.owner.mutation(api.proposals.approve, { proposal: planned })).toMatchObject({ status: 'applied' })
    vi.useRealTimers()
  })
})

describe('2026-12-26-proposal-file-refs', () => {
  // Wrong behaviour caught: a request that was already open at the deploy holds no file reference, so the daily sweep
  // still purges its picture; or a decided request gets one and keeps its file for ever.
  it('gives the open requests their file references, once', async () => {
    vi.useFakeTimers()
    const s = await setup()
    const entry = s.entries['menu-saibling']!
    const insert = (status: 'open' | 'rejected', file: Id<'uploads'>) => s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'save', brick: 'events', entry, args: { fields: { image: { file } } }, base: {}, after: { image: { file } },
      sentence: 'x', author: people.cook, via: 'ui', status, createdAt: 0,
    }))
    const file = () => s.t.run(async (ctx) => ctx.db.insert('uploads', {
      site: s.site, storageId: await ctx.storage.store(new Blob(['x'])), name: 'a.jpg', mime: 'image/jpeg', size: 1, status: 'ready', attempts: 0, uploader: people.cook,
    }))
    const [waiting, refused] = [await file(), await file()]
    const open = await insert('open', waiting)
    await insert('rejected', refused)
    await s.t.run(async (ctx) => {
      for (const m of MIGRATIONS) if (m.name !== '2026-12-26-proposal-file-refs') await ctx.db.insert('serverMigrations', { name: m.name, state: 'done', cursor: null, pages: 0, attempts: 0, startedAt: 0, finishedAt: 0 })
    })
    const refs = () => s.t.run(async (ctx) => (await ctx.db.query('fileRefs').collect()).map((r) => [r.holder, r.holderId, r.file]))
    expect(await s.t.mutation(internal.migrations.runPending, {})).toMatch('started 2026-12-26-proposal-file-refs')
    await s.t.finishAllScheduledFunctions(vi.runAllTimers)
    expect((await runs(s.t)).every((r) => r.state === 'done')).toBe(true)
    expect(await refs()).toEqual([['proposal', open, waiting]])
    const run = (await runs(s.t)).find((r) => r.name === '2026-12-26-proposal-file-refs')!
    await s.t.mutation(internal.proposals.migrateFileRefs, { run: run._id, cursor: null })
    expect(await refs()).toEqual([['proposal', open, waiting]])
    vi.useRealTimers()
  })
})
