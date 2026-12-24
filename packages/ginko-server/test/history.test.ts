// changes.get, changes.list filters, entries.versionAt and entries.revert against SPEC 3 and 4.2 "Verlauf".
import type { Json } from '@lupinum/ginko'
import type { Schema } from '@lupinum/ginko/internal'
import { describe, expect, it, vi } from 'vitest'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { historyText, type HistoryMsg } from '../convex/lib/history'
import { approveSeen, errorOf, firstPage, kitchen, opId, setRoles, setup } from './setup'

type Backend = Awaited<ReturnType<typeof setup>>
type Diff = { field: string; label: string; kind: string; before: Json; after: Json; locales?: { locale: string; before: Json; after: Json }[]; rows?: { id: string; change: string; fields?: string[] }[] }

/** The owner saves `fields` of an entry at its current revision and returns the new change. */
async function save(s: Backend, entry: Id<'entries'>, fields: Record<string, Json>, extra: { locale?: string } = {}) {
  const rev = (await s.t.run((ctx) => ctx.db.get(entry)))!.rev
  const result = (await s.as.owner.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), entry, baseRev: rev, fields, sentence: 'Test', ...extra })) as { change: Id<'changes'> }
  return result.change
}

const diffOf = async (s: Backend, change: Id<'changes'>) => ((await s.as.owner.query(api.changes.get, { site: 'restaurant', change })) as unknown as { diff: Diff[] }).diff
const changeRows = (s: Backend) => s.t.run((ctx) => ctx.db.query('changes').collect())

describe('changes.get diff', () => {
  it('a plain field shows its kind, label and both values', async () => {
    const s = await setup()
    const change = await save(s, s.entries['menu-saibling']!, { price: { amount: 1450 } })
    expect(await diffOf(s, change)).toEqual([{ field: 'price', label: 'Preis', kind: 'money', before: { amount: 1350 }, after: { amount: 1450 } }])
  })

  it('a localized text names only the locale that changed', async () => {
    const s = await setup()
    const entry = s.entries['menu-saibling']!
    const name = ((await s.t.run((ctx) => ctx.db.get(entry)))!.data as { name: { de: string; en: string } }).name
    const change = await save(s, entry, { name: { en: 'Smoked char' } }, { locale: 'en' })
    expect(await diffOf(s, change)).toMatchObject([{
      field: 'name', kind: 'text', before: name, after: { ...name, en: 'Smoked char' },
      locales: [{ locale: 'en', before: name.en, after: 'Smoked char' }],
    }])
  })

  it('a rows field shows its changed rows by row key', async () => {
    const s = await setup()
    const entry = s.entries['week-2026-10-12']!
    const days = ((await s.t.run((ctx) => ctx.db.get(entry)))!.data as { days: Record<string, Record<string, Json>> }).days
    const next = { ...days, mo: { ...days.mo!, price: { amount: 1200 } } }
    const diff = await diffOf(s, await save(s, entry, { days: next }))
    expect(diff).toHaveLength(1)
    expect(diff[0]!.field).toBe('days')
    expect(diff[0]!.rows).toEqual([{ id: 'mo', change: 'changed', fields: ['price'], before: days.mo, after: next.mo }])
  })

  it('a change of another site does not exist', async () => {
    const s = await setup()
    const change = await save(s, s.entries['menu-saibling']!, { price: { amount: 1450 } })
    expect((await errorOf(s.as.stranger.query(api.changes.get, { site: 'andere', change }))).code).toBe('NOT_FOUND')
  })
})

describe('changes.list filters', () => {
  it('entry and brick narrow the list; without them the list is the whole site', async () => {
    const s = await setup()
    const saibling = await save(s, s.entries['menu-saibling']!, { price: { amount: 1450 } })
    const frittaten = await save(s, s.entries['menu-frittaten']!, { price: { amount: 900 } })
    await save(s, s.entries['week-2026-10-12']!, { note: { de: 'Heute Suppe' } })
    const ids = async (extra: { entry?: string; brick?: string }) =>
      ((await s.as.owner.query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage, ...extra })).page as { _id: string }[]).map((c) => c._id)
    expect(await ids({})).toHaveLength(3)
    expect(await ids({ entry: s.entries['menu-saibling']! })).toEqual([saibling])
    expect((await ids({ brick: 'menu' })).sort()).toEqual([saibling, frittaten].sort())
    expect(await ids({ brick: 'menu', entry: s.entries['menu-frittaten']! })).toEqual([frittaten])
  })

  it('by "me" is the signed-in person\'s changes, by "ai" the agent door\'s; brick narrows both', async () => {
    const s = await setup()
    await save(s, s.entries['menu-saibling']!, { price: { amount: 1450 } })
    await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry: s.entries['menu-frittaten']!, baseRev: 1, fields: { price: { amount: 900 } }, sentence: 'x' })
    const key = (await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })).key
    const draft = await s.t.fetch('/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ginko_draft', arguments: { brick: 'events', fields: { title: 'Erntedank', when: { from: '2026-11-20', to: '2026-11-20' }, description: 'Mit Musik.' } } } }),
    })
    expect(((await draft.json()) as { result: { isError: boolean } }).result.isError).toBe(false)
    /** `actor:brick:via` of each change of the page, sorted. */
    const rows = async (person: 'owner' | 'cook', extra: { by?: 'me' | 'ai'; brick?: string }) =>
      ((await s.as[person].query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage, ...extra })).page as { actor: string; brick: string; via: string }[])
        .map((c) => `${c.actor}:${c.brick}:${c.via ?? 'ui'}`).sort()
    expect(await rows('owner', { by: 'me' })).toEqual(['u-wirtin:events:agent', 'u-wirtin:menu:ui'])
    expect(await rows('owner', { by: 'ai' })).toEqual(['u-wirtin:events:agent'])
    expect(await rows('owner', { by: 'me', brick: 'menu' })).toEqual(['u-wirtin:menu:ui'])
    expect(await rows('owner', { by: 'ai', brick: 'menu' })).toEqual([])
    expect(await rows('cook', { by: 'me' })).toEqual(['u-koch:menu:ui'])
  })

  it('an older save whose field was saved again offers no undo and says why', async () => {
    const s = await setup()
    const c1 = await save(s, s.entries['menu-saibling']!, { price: { amount: 1450 } })
    const c2 = await save(s, s.entries['menu-saibling']!, { price: { amount: 1500 } })
    const page = (await s.as.owner.query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage, entry: s.entries['menu-saibling']! })).page
    expect(page.map((r) => [r._id, r.undoBlocked])).toEqual([[c2, null], [c1, 'changed']])
  })

  // Wrong behaviour caught: after two bad saves, undoing the newer one left the older one "changed since", although its
  // field held exactly what it wrote, so the person could not step back further (R6).
  it('once the newer save is undone, the older one can be undone again, step by step', async () => {
    const s = await setup()
    const entry = s.entries['menu-saibling']!
    const a = await save(s, entry, { price: { amount: 1450 } })
    const b = await save(s, entry, { price: { amount: 1500 } })
    await s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: b })
    const page = (await s.as.owner.query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage, entry })).page
    expect(page.find((r) => r._id === a)!.undoBlocked).toBeNull()
    await s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: a })
    expect((await s.t.run((ctx) => ctx.db.get(entry)))!.data.price).toEqual({ amount: 1350 })
  })

  // Wrong behaviour caught: "Papierkorb öffnen" stayed on a removal after the entry was restored, and led to a trash
  // that no longer held it.
  it('a removal says whether its entry is still in the trash', async () => {
    const s = await setup()
    const entry = s.entries['menu-saibling']!
    const removed = (await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry, lifeRev: 1 })) as { lifeRev: number }
    const inTrash = async () => ((await s.as.owner.query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage, entry })).page as { kind: string; inTrash: boolean }[])
      .filter((r) => r.kind === 'remove').map((r) => r.inTrash)
    expect(await inTrash()).toEqual([true])
    await s.as.owner.mutation(api.entries.restore, { site: 'restaurant', opId: opId(), entry, lifeRev: removed.lifeRev })
    expect(await inTrash()).toEqual([false])
  })
})

/** Three saves touching different fields of one dish, an hour apart. Returns the entry, its first data and the three changes. */
async function threeSaves(s: Backend) {
  const entry = s.entries['menu-saibling']!
  const start = (await s.t.run((ctx) => ctx.db.get(entry)))!.data as Record<string, Json>
  const c1 = await save(s, entry, { name: { ...(start.name as object), de: 'Saibling gebeizt' } })
  vi.setSystemTime(Date.now() + 3600 * 1000)
  const c2 = await save(s, entry, { price: { amount: 1450 } })
  vi.setSystemTime(Date.now() + 3600 * 1000)
  const c3 = await save(s, entry, { veg: 'vegan' })
  return { entry, start, c1, c2, c3 }
}

const versionAt = (s: Backend, entry: Id<'entries'>, change: string) =>
  s.as.owner.query(api.entries.versionAt, { site: 'restaurant', entry, change }) as Promise<{ data: Record<string, Json>; fields: string[]; at: number }>

describe('changes.recent (Today, "Seit gestern")', () => {
  // Wrong behaviour caught: the group shows the reader's own presses or saves into a draft (nothing changed on the
  // website), or it takes the newest rows first and filters after, so a few draft saves hide yesterday's changes; or a
  // request of the reader that got a yes counts as their own press and goes missing.
  // Review R5: a row is the reader's own when the last press of a person on it was theirs: the yes when there is one,
  // else the change itself, unless their agent key made it. So the owner's yes to the cook's change is her press (left
  // out for her), and a change her agent key made without a yes is not (shown to her).
  it('keeps the website changes of others and own requests with a yes, filtered before the limit', async () => {
    const s = await setup()
    const saibling = s.entries['menu-saibling']!
    const frittaten = s.entries['menu-frittaten']!
    const since = Date.now() - 1
    await save(s, frittaten, { price: { amount: 950 } })
    await setRoles(s, { kitchen: { alone: ['menu.edit', 'menu.add', 'menu.remove'], withYes: ['menu.price'] } })
    const asked = await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry: saibling, baseRev: 1, fields: { price: { amount: 1450 } } }) as { proposal: Id<'proposals'> }
    await approveSeen(s, asked.proposal)
    await setRoles(s, { kitchen: kitchen.alone })
    await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry: frittaten, baseRev: 2, fields: { price: { amount: 990 } } })
    const draft = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Entwurf' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } })
    for (const amount of [910, 920, 930]) await save(s, draft.entry, { price: { amount } })
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', 'restaurant')).unique())!
      await ctx.db.insert('changes', { site: site._id, entry: saibling, brick: 'menu', actor: 'u-wirtin', via: 'agent', opId: opId(), kind: 'save', sentence: 'save', contentRev: site.contentRev, at: Date.now() + 1 })
    })
    const recent = async (person: 'owner' | 'cook', limit: number) =>
      ((await s.as[person].query(api.changes.recent, { site: 'restaurant', since, limit, notMine: true })).rows as { actor: string; entry?: string; approvedBy?: string }[])
        .map((c) => `${c.actor}:${c.entry === saibling ? 'saibling' : c.entry === frittaten ? 'frittaten' : c.entry}${c.approvedBy ? `:yes ${c.approvedBy}` : ''}`)
    expect(await recent('cook', 3)).toEqual(['u-wirtin:saibling', 'u-koch:saibling:yes u-wirtin', 'u-wirtin:frittaten'])
    expect(await recent('owner', 5)).toEqual(['u-wirtin:saibling', 'u-koch:frittaten'])
  })

  // Lead ruling on D161: a new order (`reorder`) and a navigation write (`place`) change what the website shows. Wrong
  // behaviour caught: a reorder of an online entry is left out, or either kind counts while the entry is a draft.
  it.each<[string, 'live' | 'draft', boolean]>([
    ['reorder', 'live', true],
    ['reorder', 'draft', false],
    ['place', 'live', true],
    ['place', 'draft', false],
  ])('a %s row of a %s entry shows: %s', async (kind, state, shown) => {
    const s = await setup()
    const since = Date.now() - 1
    const entry = state === 'live'
      ? s.entries['menu-saibling']!
      : (await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Entwurf' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } })).entry
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', 'restaurant')).unique())!
      await ctx.db.insert('changes', { site: site._id, entry, brick: 'menu', actor: 'u-koch', opId: opId(), kind, sentence: kind, contentRev: site.contentRev, at: Date.now() })
    })
    const { rows, more } = await s.as.owner.query(api.changes.recent, { site: 'restaurant', since, limit: 5, notMine: true })
    expect([rows.some((r) => r.kind === kind), more]).toEqual([shown, false])
  })

  // Review R7. Wrong behaviour caught: `limit: NaN` passes the cap (Math.min with NaN is NaN), and every row since comes back.
  it('a limit that is no number is capped like any other', async () => {
    const s = await setup()
    const since = Date.now() - 1
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', 'restaurant')).unique())!
      for (let i = 0; i < 25; i++) await ctx.db.insert('changes', { site: site._id, entry: s.entries['menu-saibling']!, brick: 'menu', actor: 'u-koch', opId: opId(), kind: 'reorder', sentence: 'reorder', contentRev: site.contentRev, at: Date.now() + i })
    })
    expect((await s.as.owner.query(api.changes.recent, { site: 'restaurant', since, limit: Number.NaN, notMine: true })).rows).toHaveLength(20)
  })

  // Review R6. Wrong behaviour caught: an online entry that was removed and then deleted for good reads as a draft, so
  // its removal (which took it off the website) drops out of "Seit gestern" while its publish row still shows.
  it('the removal of an online entry stays after the entry is deleted for good', async () => {
    const s = await setup()
    const since = Date.now() - 1
    const entry = (await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' }, publish: {} })).entry
    const { lifeRev } = (await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry, lifeRev: 1 })) as { lifeRev: number }
    await s.as.owner.mutation(api.entries.purge, { site: 'restaurant', opId: opId(), entry, lifeRev })
    const { rows } = await s.as.cook.query(api.changes.recent, { site: 'restaurant', since, limit: 5, notMine: true })
    expect(rows.filter((r) => r.entry === entry).map((r) => r.kind)).toEqual(['remove', 'create'])
  })

  // Review R3. Wrong behaviour caught: many saves of a long text today fill the page's byte budget before yesterday is
  // reached, and Today says "nothing happened since yesterday" though the page never looked there.
  it('a page cut by its byte budget before `since` says there is more', async () => {
    const s = await setup()
    const since = Date.now() - 1
    const draft = (await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Entwurf' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } })).entry
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', 'restaurant')).unique())!
      // Three saves into the draft of 900 kB each: 2.7 MB, over the page's 2 MiB.
      for (let i = 0; i < 3; i++) await ctx.db.insert('changes', { site: site._id, entry: draft, brick: 'menu', actor: 'u-koch', opId: opId(), kind: 'save', sentence: 'save', after: { name: { de: 'x'.repeat(900_000) } }, contentRev: site.contentRev, at: Date.now() + i + 1 })
    })
    expect(await s.as.owner.query(api.changes.recent, { site: 'restaurant', since, limit: 5, notMine: true })).toEqual({ rows: [], more: true })
  })
})

describe('entries.versionAt', () => {
  it('after three saves of different fields it returns the right mix for each change', async () => {
    const s = await setup()
    const { entry, start, c1, c2, c3 } = await threeSaves(s)
    const now = (await s.t.run((ctx) => ctx.db.get(entry)))!.data as Record<string, Json>
    expect((await versionAt(s, entry, c1)).data).toEqual({ ...start, name: { ...(start.name as object), de: 'Saibling gebeizt' } })
    expect((await versionAt(s, entry, c2)).data).toEqual({ ...start, name: now.name, price: { amount: 1450 } })
    expect((await versionAt(s, entry, c3)).data).toEqual(now)
  })

  // Wrong behaviour caught: "Zurück zu dieser Version" asked only about a date; the person could not see what it changes.
  it('says what going back changes: now before, the version after, only the fields that differ', async () => {
    const s = await setup()
    const { entry, start, c1 } = await threeSaves(s)
    const { diff } = (await versionAt(s, entry, c1)) as unknown as { diff: Diff[] }
    expect(diff).toEqual([
      { field: 'price', label: 'Preis', kind: 'money', before: { amount: 1450 }, after: start.price },
      { field: 'veg', label: expect.any(String), kind: 'choice', before: 'vegan', after: start.veg ?? null },
    ])
  })

  it('a change that is gone, or belongs to another entry, is NOT_FOUND', async () => {
    const s = await setup()
    const { entry, c1, c2 } = await threeSaves(s)
    const other = await save(s, s.entries['menu-frittaten']!, { price: { amount: 900 } })
    expect((await errorOf(s.as.owner.query(api.entries.versionAt, { site: 'restaurant', entry, change: other }))).code).toBe('NOT_FOUND')
    await s.t.run((ctx) => ctx.db.delete(c1)) // as the retention cron does
    expect((await errorOf(s.as.owner.query(api.entries.versionAt, { site: 'restaurant', entry, change: c1 }))).code).toBe('NOT_FOUND')
    expect((await versionAt(s, entry, c2)).fields).toEqual(['veg'])
  })
})

describe('entries.revert', () => {
  const revert = (s: Backend, entry: Id<'entries'>, change: string, task?: string) =>
    s.as.owner.mutation(api.entries.revert, { site: 'restaurant', opId: opId(), entry, change, ...(task ? { task } : {}) })

  it('writes one change with the sentence and only the differing fields, and it can be undone', async () => {
    const s = await setup()
    const { entry, start, c1 } = await threeSaves(s)
    const before = await changeRows(s)
    const after1 = (await s.t.run((ctx) => ctx.db.get(entry)))!.data as Record<string, Json>
    const result = (await revert(s, entry, c1)) as { change: Id<'changes'>; rev: number }
    const rows = await changeRows(s)
    expect(rows).toHaveLength(before.length + 1)
    const row = rows.find((r) => r._id === result.change)!
    // c1 ran at 2026-10-08 10:00 UTC, which is 12:00 in Vienna.
    expect(row).toMatchObject({ kind: 'save', sentence: 'Zurück zur Version vom 08.10.2026 12:00', fields: ['price', 'veg'] })
    expect((await s.t.run((ctx) => ctx.db.get(entry)))!.data).toEqual({ ...after1, price: start.price, veg: start.veg })
    await s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: row._id })
    expect((await s.t.run((ctx) => ctx.db.get(entry)))!.data).toEqual(after1)
  })

  // The Studio offers going back to a creation (the entry as it was made): the server must take it like any change.
  it('a creation can be gone back to', async () => {
    const s = await setup()
    const { entry } = (await s.as.owner.mutation(api.entries.create, { publish: {}, site: 'restaurant', opId: opId(), brick: 'notices', data: { text: { de: 'Heute Ruhetag' } } })) as { entry: Id<'entries'> }
    await save(s, entry, { text: { de: 'Morgen Ruhetag' } })
    const created = (await changeRows(s)).find((r) => r.kind === 'create' && r.entry === entry)!
    expect((await versionAt(s, entry, created._id)).fields).toEqual(['text'])
    await revert(s, entry, created._id)
    expect((await s.t.run((ctx) => ctx.db.get(entry)))!.data.text).toEqual({ de: 'Heute Ruhetag' })
  })

  it('without a difference nothing is written', async () => {
    const s = await setup()
    const { entry, c3 } = await threeSaves(s)
    const rev = (await s.t.run((ctx) => ctx.db.get(entry)))!.rev
    const before = await changeRows(s)
    expect(await revert(s, entry, c3)).toMatchObject({ entry, rev })
    expect(await changeRows(s)).toHaveLength(before.length)
  })

  it('a deleted entry is refused until it is restored', async () => {
    const s = await setup()
    const { entry, c1 } = await threeSaves(s)
    await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry, lifeRev: 1 })
    expect(await errorOf(revert(s, entry, c1))).toMatchObject({ code: 'INVALID', message: expect.stringContaining('wieder her') })
  })

  it('staff on a task that needs approval propose the revert and write nothing', async () => {
    vi.stubEnv('GINKO_MAIL', 'outbox')
    const s = await setup()
    await setRoles(s, { kitchen: { withYes: [...kitchen.alone, ...kitchen.withYes] } })
    const entry = s.entries['menu-saibling']!
    const c1 = await save(s, entry, { price: { amount: 1450 } })
    await save(s, entry, { price: { amount: 1500 } })
    const result = await s.as.cook.mutation(api.entries.revert, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, change: c1 })
    expect(result).toEqual({ proposal: expect.any(String), status: 'open' })
    expect((await s.t.run((ctx) => ctx.db.get(entry)))!.data).toMatchObject({ price: { amount: 1500 } })
    expect(await changeRows(s)).toHaveLength(2)
    const proposal = (await s.t.run((ctx) => ctx.db.query('proposals').collect()))[0]!
    expect(proposal).toMatchObject({ op: 'save', sentence: 'Zurück zur Version vom 08.10.2026 12:00', after: { price: { amount: 1450 } } })
    vi.unstubAllEnvs()
  })
})

describe('history messages', () => {
  // Wrong behaviour caught: the line is stored as finished German, so an English reader sees German and
  // a date in another zone; or the German `sentence` that agents read drifts from the stored message.
  it('save, revert and undo store a msg: German renders the stored sentence, English reads English with the date in the site zone', async () => {
    const s = await setup()
    const { entry, c1 } = await threeSaves(s)
    const schema = (await s.t.run((ctx) => ctx.db.query('sites').collect())).find((site) => site.slug === 'restaurant')!.schema as Schema
    const row = async (id: Id<'changes'>) => (await changeRows(s)).find((r) => r._id === id)!
    const shows = (r: { msg?: unknown; sentence: string }, de: string, en: string) => {
      expect(historyText(r.msg as HistoryMsg, 'de', schema)).toBe(r.sentence)
      expect(r.sentence).toBe(de)
      expect(historyText(r.msg as HistoryMsg, 'en', schema)).toBe(en)
    }

    const saved = await row(c1)
    expect(saved.msg).toMatchObject({ key: 'history.changedEntry', params: { title: 'Gebeizter Saibling' } })
    shows(saved, 'Name von „Gebeizter Saibling“ geändert', 'Name changed in “Gebeizter Saibling”')

    // c1 ran at 2026-10-08 10:00 UTC, which is 12:00 in Vienna.
    const reverted = await row(((await s.as.owner.mutation(api.entries.revert, { site: 'restaurant', opId: opId(), entry, change: c1 })) as { change: Id<'changes'> }).change)
    expect(reverted.msg).toEqual({ key: 'history.revert', params: { when: (await row(c1)).at } })
    shows(reverted, 'Zurück zur Version vom 08.10.2026 12:00', 'Back to the version of Oct 8, 2026, 12:00')

    await s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: reverted._id })
    const undone = (await changeRows(s)).find((r) => r.kind === 'undo')!
    expect(undone.msg).toEqual({ key: 'history.undo', params: { what: reverted.msg } })
    shows(undone, 'Rückgängig: Zurück zur Version vom 08.10.2026 12:00', 'Undone: Back to the version of Oct 8, 2026, 12:00')
  })

  // Wrong behaviour caught (F12): History named a planned lunch week by its note ("Tage von „Alle Gerichte inklusive
  // Beilagensalat.“ geändert"), while the Studio names the same entry by its week.
  it('a planned week is named by its week, as the Studio names it', async () => {
    const s = await setup()
    const entry = s.entries['week-2026-10-12']!
    const days = ((await s.t.run((ctx) => ctx.db.get(entry)))!.data as { days: Record<string, Record<string, Json>> }).days
    const change = await save(s, entry, { days: { ...days, mo: { ...days.mo!, price: { amount: 1190 } } } })
    expect((await changeRows(s)).find((r) => r._id === change)).toMatchObject({ sentence: 'Tage von „Woche ab 12.10.2026“ geändert' })
  })

  // Wrong behaviour caught: the line of an English-only save read like a change of the German text (romi-16).
  it('a save that changes only another language names it; one that also changes the main language does not', async () => {
    const s = await setup()
    const entry = s.entries['menu-saibling']!
    const english = await save(s, entry, { name: { en: 'Smoked char' } }, { locale: 'en' })
    const both = await save(s, entry, { name: { de: 'Saibling', en: 'Char' }, price: { amount: 1450 } })
    const rows = await changeRows(s)
    expect(rows.find((r) => r._id === english)).toMatchObject({ msg: { key: 'history.changedEntryIn', params: { languages: 'EN' } }, sentence: 'Name von „Gebeizter Saibling“ geändert (EN)' })
    expect(rows.find((r) => r._id === both)).toMatchObject({ msg: { key: 'history.changedEntry' } })
  })

  it('the client sentence is ignored: the server words the line from what changed', async () => {
    const s = await setup()
    const change = await save(s, s.entries['menu-saibling']!, { price: { amount: 1450 } })
    expect((await changeRows(s)).find((r) => r._id === change)).toMatchObject({ sentence: 'Preis von „Gebeizter Saibling“ geändert' })
  })
})
