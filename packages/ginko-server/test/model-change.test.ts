// A release with a migration file that renames and removes (D4 part 3): the entries, their unpublished and dated
// changes, open proposals, saved views and file references follow in the same transaction; history, ops and the
// ledger keep what they said. A removed brick goes for good, by the trash's purge path.
import type { Json } from '@lupinum/ginko'
import type { MigrationDescriptor, Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { waitingSum } from '../convex/lib/waiting'
import { approveSeen, errorOf, opId, people, setup, upload } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>

const commit = () => crypto.randomUUID().replaceAll('-', '')
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const site = (s: Setup) => s.t.run(async (ctx) => (await ctx.db.get(s.site))!)

async function release(s: Setup, schema: Schema) {
  const now = await site(s)
  return s.t.mutation(internal.release.release, { site: s.site, actor: 'pushkey:test', commit: commit(), expectedSchemaRev: now.schemaRev, expectedContentRev: now.contentRev, schema, writes: [] })
}

const migration = (id: string, m: Partial<MigrationDescriptor>): MigrationDescriptor => ({ id, rename: [], remove: [], fill: [], keepOld: 30, ...m })

/** The restaurant after `events.image` became `photo` and `events.booking` went. */
function photoSchema(stored: Schema): Schema {
  const schema = copy(stored)
  const events = schema.bricks.events!
  events.fields.photo = events.fields.image!
  delete events.fields.image
  delete events.fields.booking
  if (events.kind === 'collection' && events.listing) events.listing = { ...events.listing, image: 'photo' }
  schema.migrations.push(migration('2026-12-01-events-photo', { rename: [{ from: 'events.image', to: 'photo' }], remove: ['events.booking'] }))
  return schema
}

describe('a release that renames and removes a field', () => {
  // Wrong behaviour caught: a row beside the entry keeps the old name (a publish writes a field the schema lacks, a dated
  // change fails on its day, a view filters on nothing, a file looks unused and is swept), a renamed field counts as
  // changed so every waiting row of it is a conflict, a row left empty stays, an undo of an older save goes through, or
  // the waiting counter keeps the bytes of a removed value.
  it('moves the field and drops the removed one in the entry and every row that holds its values', async () => {
    const s = await setup()
    const [wine, goose] = [s.entries.weinabend!, s.entries.martinigans!]
    const file = await upload(s)
    const image = { file, alt: { de: 'Ein Bild' } }
    // The seed's image is no upload of the site: the entry shows a real one, with its file reference.
    await s.t.run(async (ctx) => {
      const entry = (await ctx.db.get(wine))!
      await ctx.db.patch(wine, { data: { ...entry.data, image } })
      await ctx.db.insert('fileRefs', { site: s.site, file, holder: 'entry', holderId: wine, uses: [{ path: 'image', missingAlt: false }], missingAlt: false })
    })
    const titleSave = await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: wine, baseRev: 1, fields: { title: { de: 'Weinabend im Hof' } }, publish: true }) as { change: Id<'changes'> }
    const bookingSave = await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: goose, baseRev: 1, fields: { booking: 'https://alt.example' }, publish: true }) as { change: Id<'changes'> }
    const now = Date.now()
    const ids = await s.t.run(async (ctx) => {
      const waiting = { site: s.site, brick: 'events', prints: {}, by: people.owner, since: now, at: now }
      await ctx.db.insert('pendingChanges', { ...waiting, entry: wine, fields: { image, booking: 'https://neu.example' }, revs: { image: 2, booking: 2 } })
      await ctx.db.insert('fileRefs', { site: s.site, file, holder: 'pending', holderId: wine })
      await ctx.db.insert('pendingChanges', { ...waiting, entry: goose, fields: { booking: 'https://neu.example' }, revs: { booking: 1 } })
      const dated = { site: s.site, brick: 'events', from: '2027-01-15', prints: {}, revs: {}, at: now }
      await ctx.db.insert('datedChanges', { ...dated, entry: wine, fields: { soldOut: true, booking: 'https://neu.example' } })
      const emptied = await ctx.db.insert('datedChanges', { ...dated, entry: goose, fields: { booking: 'https://neu.example' } })
      const job = await ctx.scheduler.runAt(Date.parse('2027-01-15T00:00:00Z'), internal.datedChanges.applyDue, { change: emptied, from: '2027-01-15' })
      await ctx.db.patch(emptied, { job })
      const proposal = { site: s.site, op: 'save' as const, brick: 'events', sentence: 'Anfrage', author: people.owner, via: 'ui' as const, status: 'open' as const, createdAt: now }
      const kept = await ctx.db.insert('proposals', { ...proposal, entry: wine, args: { site: 'restaurant', opId: 'a', entry: wine, baseRev: 2, fields: { image } }, base: { rev: 2, fieldRevs: { image: 2 } }, before: { image: null }, after: { image } })
      const stale = await ctx.db.insert('proposals', { ...proposal, entry: goose, args: { site: 'restaurant', opId: 'b', entry: goose, baseRev: 1, fields: { booking: 'https://neu.example' } }, base: { rev: 1, fieldRevs: { booking: 1 } } })
      const view = await ctx.db.insert('views', { site: s.site, user: people.owner, brick: 'events', name: 'Mit Bild', query: { text: 'wein', filters: { image: true, booking: 'x' }, sort: { field: 'image', dir: 'asc' } } })
      // The rows above went in directly: the waiting counter starts from their sum, as the recount sets it.
      await ctx.db.patch(s.site, { waitingBytes: await waitingSum(ctx, s.site) })
      return { job, kept, stale, view }
    })

    await release(s, photoSchema((await site(s)).schema as Schema))

    const after = await s.t.run(async (ctx) => ({
      wine: (await ctx.db.get(wine))!,
      pending: await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', s.site)).collect(),
      dated: await ctx.db.query('datedChanges').withIndex('by_site_brick', (q) => q.eq('site', s.site).eq('brick', 'events')).collect(),
      job: await ctx.db.system.get(ids.job),
      kept: (await ctx.db.get(ids.kept))!,
      stale: (await ctx.db.get(ids.stale))!,
      view: (await ctx.db.get(ids.view))!,
      refs: await ctx.db.query('fileRefs').withIndex('by_file', (q) => q.eq('file', file)).collect(),
      waiting: [(await ctx.db.get(s.site))!.waitingBytes, await waitingSum(ctx, s.site)],
    }))
    const data = after.wine.data as Record<string, Json>
    expect([data.photo, 'image' in data, 'booking' in data]).toEqual([image, false, false])
    // The rename moves the field rev (1, from the seed); it is no new value, so it does not take the release's rev.
    expect([after.wine.rev, after.wine.fieldRevs.photo, 'image' in after.wine.fieldRevs, 'booking' in after.wine.fieldRevs]).toEqual([3, 1, false, false])
    expect(after.pending.map((p) => [p.entry, p.fields, p.revs])).toEqual([[wine, { photo: image }, { photo: 2 }]])
    expect(after.dated.map((d) => [d.entry, d.fields])).toEqual([[wine, { soldOut: true }]])
    expect(after.job?.state.kind).toBe('canceled')
    expect([after.kept.status, (after.kept.args as { fields: unknown }).fields, (after.kept.base as { fieldRevs: unknown }).fieldRevs, after.kept.after]).toEqual(['open', { photo: image }, { photo: 2 }, { photo: image }])
    expect([after.stale.status, after.stale.reasonMsg?.key]).toEqual(['stale', 'history.staleModelChanged'])
    expect(after.view.query).toEqual({ text: 'wein', filters: { photo: true }, sort: { field: 'photo', dir: 'asc' } })
    expect(after.refs.map((r) => [r.holder, r.uses?.map((u) => u.path.split('.')[0])])).toEqual(expect.arrayContaining([['entry', ['photo']], ['pending', undefined]]))
    // The waiting counter follows the rows the release shrank, not only the ones it dropped.
    expect(after.waiting[0]).toBe(after.waiting[1])

    // History keeps the old keys: the change still opens, the removed field under its stored name.
    const diff = (await s.as.owner.query(api.changes.get, { site: 'restaurant', change: bookingSave.change })) as unknown as { diff: { field: string; label: string; kind: string; after: Json }[] }
    expect(diff.diff.find((d) => d.field === 'booking')).toMatchObject({ label: 'booking', kind: 'unknown', after: 'https://alt.example' })
    // An undo of the save before the release is refused with the sentence for a changed schema.
    expect(await errorOf(s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: titleSave.change }))).toMatchObject({ code: 'NOT_UNDOABLE', key: 'errors.schemaChangedSinceChange' })
    // The approved proposal writes the renamed field: it is still fresh.
    expect(await approveSeen(s, ids.kept, 'admin')).toMatchObject({ status: 'applied' })
  })
})

describe('a release that removes a column', () => {
  // Wrong behaviour caught: a removed column stays in the rows of the entry or of a waiting change (a publish writes a
  // column the model no longer has), or a kept column loses its value.
  it('removes a column of a rows field from the entry and every waiting change, and keeps the other columns', async () => {
    const s = await setup()
    const week = s.entries['week-2026-10-12']!
    const stored = await s.t.run(async (ctx) => (await ctx.db.get(week))!.data as { days: Record<string, Record<string, Json>> })
    const now = Date.now()
    const days = { mo: { dish: { de: 'Suppe' }, price: { amount: 900 }, allergens: ['A'] } }
    await s.t.run(async (ctx) => {
      await ctx.db.insert('pendingChanges', { site: s.site, brick: 'lunch', entry: week, fields: { days }, prints: {}, revs: { days: 1 }, by: people.owner, since: now, at: now })
      await ctx.db.insert('datedChanges', { site: s.site, brick: 'lunch', entry: week, from: '2027-01-15', fields: { days }, prints: {}, revs: {}, at: now })
    })
    const schema = copy((await site(s)).schema as Schema)
    delete (schema.bricks.lunch!.fields.days as unknown as { of: Record<string, unknown> }).of.allergens
    schema.migrations.push(migration('2026-12-01-no-allergens', { remove: ['lunch.days.allergens'] }))

    await release(s, schema)

    const after = await s.t.run(async (ctx) => ({
      entry: (await ctx.db.get(week))!.data as { days: Record<string, Record<string, Json>> },
      pending: (await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', s.site)).collect()).filter((p) => p.entry === week),
      dated: (await ctx.db.query('datedChanges').withIndex('by_site_brick', (q) => q.eq('site', s.site).eq('brick', 'lunch')).collect()),
    }))
    const kept = Object.fromEntries(Object.entries(stored.days).map(([day, row]) => [day, { dish: row.dish, price: row.price }]))
    expect(after.entry.days).toEqual(kept)
    expect([...after.pending, ...after.dated].map((r) => r.fields)).toEqual([{ days: { mo: { dish: { de: 'Suppe' }, price: { amount: 900 } } } }, { days: { mo: { dish: { de: 'Suppe' }, price: { amount: 900 } } } }])
  })
})

describe('a release that removes a brick', () => {
  /** The restaurant without `notices`. */
  function withoutNotices(stored: Schema): Schema {
    const schema = copy(stored)
    delete schema.bricks.notices
    schema.migrations.push(migration('2026-12-01-no-notices', { remove: ['notices'] }))
    return schema
  }

  // Wrong behaviour caught: the brick's entries, slugs, waiting rows, views or reminders stay behind as rows nobody can
  // reach, the counters still count them, or the release row does not say what went.
  it('deletes its entries for good with their rows, and the release row names the brick and the count', async () => {
    const s = await setup()
    const before = await site(s)
    const notices = (await s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'notices')).collect()))
    const live = notices.filter((e) => !e.deletedAt).length
    expect(live).toBeGreaterThan(0)
    const now = Date.now()
    const ids = await s.t.run(async (ctx) => ({
      view: await ctx.db.insert('views', { site: s.site, user: people.owner, brick: 'notices', name: 'Alle', query: {} }),
      reminder: await ctx.db.insert('reminders', { site: s.site, brick: 'notices', week: '2026-W49', user: people.owner, at: now }),
      proposal: await ctx.db.insert('proposals', { site: s.site, op: 'create', brick: 'notices', args: { site: 'restaurant', opId: 'c', brick: 'notices', data: {} }, base: {}, sentence: 'Neu', author: people.cook, via: 'ui', status: 'open', createdAt: now }),
      pending: await ctx.db.insert('pendingChanges', { site: s.site, entry: notices[0]!._id, brick: 'notices', fields: { text: { de: 'neu' } }, prints: {}, revs: {}, by: people.owner, since: now, at: now }),
    }))

    await release(s, withoutNotices(before.schema as Schema))

    const after = await s.t.run(async (ctx) => ({
      site: (await ctx.db.get(s.site))!,
      entries: (await ctx.db.query('entries').collect()).filter((e) => e.site === s.site && e.brick === 'notices'),
      slugs: (await ctx.db.query('slugs').collect()).filter((r) => notices.some((e) => e._id === r.entry)),
      view: await ctx.db.get(ids.view),
      reminder: await ctx.db.get(ids.reminder),
      pending: await ctx.db.get(ids.pending),
      proposal: (await ctx.db.get(ids.proposal))!,
      history: (await ctx.db.query('changes').collect()).filter((c) => c.site === s.site && c.kind === 'release'),
    }))
    expect([after.entries, after.slugs, after.view, after.reminder, after.pending]).toEqual([[], [], null, null, null])
    expect([after.proposal.status, after.proposal.reasonMsg?.key]).toEqual(['stale', 'history.staleModelChanged'])
    expect(after.site.entryCount).toBe(before.entryCount - live)
    expect(after.site.contentRev).toBe(before.contentRev + 1)
    expect(after.history.map((c) => c.msg)).toEqual([{ key: 'history.releaseRemoved', params: { commit: expect.any(String), keys: 'notices', bricks: expect.any(String), count: notices.length } }])
  })

  // Wrong behaviour caught: a release that deletes thousands of entries runs past Convex's limits halfway, or fails
  // with a sentence that does not say what to do.
  it('refuses a brick with more entries than one release can delete, with the way out, and changes nothing', async () => {
    const s = await setup()
    const before = await site(s)
    await s.t.run(async (ctx) => {
      for (let i = 0; i < 1001; i++) {
        await ctx.db.insert('entries', { site: s.site, brick: 'notices', kind: 'item', order: 100 + i, data: { text: { de: `Hinweis ${i}` } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, bytes: 10 })
      }
    })
    expect(await errorOf(release(s, withoutNotices(before.schema as Schema)))).toMatchObject({ code: 'RELEASE_TOO_LARGE', key: 'errors.releaseRemovesTooMany' })
    expect((await site(s)).schemaRev).toBe(before.schemaRev)
  })
})

describe('an old name after a rename (keepOld)', () => {
  afterEach(() => { vi.useRealTimers() })

  /** The restaurant after `contact.phone` became `telephone`, in a file with keepOld 30. */
  function telephone(stored: Schema): Schema {
    const schema = copy(stored)
    const contact = schema.bricks.contact!
    contact.fields.telephone = contact.fields.phone!
    delete contact.fields.phone
    schema.migrations.push(migration('2026-12-01-telephone', { rename: [{ from: 'contact.phone', to: 'telephone' }] }))
    return schema
  }
  /** The same with a new field that takes the old name. */
  function phoneAgain(stored: Schema): Schema {
    const schema = copy(stored)
    schema.bricks.contact!.fields.phone = { type: 'text', label: 'Telefon 2', pos: 99, optional: true } as never
    return schema
  }
  const at = (iso: string) => vi.setSystemTime(new Date(iso))
  const contact = async (s: Setup) => {
    const bundle = await s.t.query(internal.bundle.build, { slug: 'restaurant', locale: 'de' })
    if (typeof bundle === 'string' || bundle.bricks.contact?.kind !== 'single') throw new Error('no contact')
    return bundle.bricks.contact.data
  }

  // Wrong behaviour caught: a website built before the rename loses the value the day of the release, keeps it a day
  // too long or too short, or a new field takes the name while that website still reads it (two values under one name).
  it('answers the old name until the day keepOld names, refuses a new field with that name until then, and lets it through on that day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 1 Dec 2026, 10:00 in Vienna: the name is free again on 31 Dec.
    at('2026-12-01T09:00:00Z')
    const s = await setup()
    await release(s, telephone((await site(s)).schema as Schema))
    const now = await contact(s)
    expect([now.telephone, now.phone]).toEqual([expect.any(String), now.telephone])

    // 30 Dec, 23:30 in Vienna: still answered, and a new `phone` is refused with the day it is free.
    at('2026-12-30T22:30:00Z')
    expect((await contact(s)).phone).toBe(now.telephone)
    expect(await errorOf(release(s, phoneAgain((await site(s)).schema as Schema)))).toMatchObject({ code: 'SCHEMA_REJECTED', details: { rejected: [{ kind: 'oldNameStillAnswered', key: 'diff.oldNameStillAnswered', params: { path: 'contact.phone', to: 'telephone', until: '2026-12-31' } }] } })

    // 31 Dec, 00:30 in Vienna: nothing answers the old name, and the new field may take it.
    at('2026-12-30T23:30:00Z')
    expect('phone' in await contact(s)).toBe(false)
    await release(s, phoneAgain((await site(s)).schema as Schema))
    expect(((await site(s)).schema as Schema).bricks.contact!.fields.phone).toBeDefined()
  })
})
