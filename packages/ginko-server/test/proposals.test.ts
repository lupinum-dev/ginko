// Approvals against SPEC 17: when a write becomes a proposal, how it is decided and
// applied through the normal path, and the digest mail. The menu tasks of the restaurant are
// put under `withYes` of the cook's role; the owner and admin stay direct.
import type { Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { OPEN_BYTES, OPEN_MAX, proposalBytes } from '../convex/lib/policy'
import { tick } from './clock'
import { bundleId, approveSeen, errorOf, firstPage, kitchen, opId, people, setRoles, setup } from './setup'

const NOW = Date.parse('2026-10-08T10:00:00Z')
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const YEAR = 365 * 24 * HOUR

type Setup = Awaited<ReturnType<typeof setup>>
type Proposed = { proposal: Id<'proposals'>; status: 'open' }

/** The restaurant with every menu task of the cook under withYes. Fake timers run first: the scheduler of convex-test uses setTimeout. */
async function approvalSetup(opts: { withYes?: boolean; transactionLimits?: boolean } = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('GINKO_MAIL', 'outbox')
  vi.stubEnv('SITE_URL', 'https://ginko.test')
  const s = await setup({ transactionLimits: opts.transactionLimits })
  if (opts.withYes ?? true) await setRoles(s, { kitchen: { withYes: [...kitchen.alone, ...kitchen.withYes] } })
  const saibling = s.entries['menu-saibling']!
  const frittaten = s.entries['menu-frittaten']!
  /** The cook changes a price: a proposal when the task needs approval. */
  const cookPrice = (entry: Id<'entries'>, amount: number) =>
    s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry, baseRev: 1, fields: { price: { amount } } })
  const ownerPrice = (entry: Id<'entries'>, amount: number, baseRev = 1) =>
    s.as.owner.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), entry, baseRev, fields: { price: { amount } } })
  const row = (id: Id<'entries'>) => s.t.run((ctx) => ctx.db.get(id))
  const proposalRow = (id: Id<'proposals'>) => s.t.run((ctx) => ctx.db.get(id))
  const rows = (table: 'proposals' | 'changes' | 'outbox' | 'entries') => s.t.run((ctx) => ctx.db.query(table).collect())
  const advanceTo = async (time: number) => {
    vi.advanceTimersByTime(time - Date.now())
    await s.t.finishInProgressScheduledFunctions()
  }
  const bundlePrice = async (entry: Id<'entries'>) => {
    const bundle = await (await s.t.fetch('/bundle/restaurant?format=4&locale=de')).json() as { bricks: { menu: { items: { id: string; data: { price: { amount: number } } }[] } } }
    const id = await bundleId(s, entry)
    return bundle.bricks.menu.items.find((i) => i.id === id)?.data.price.amount
  }
  return { ...s, saibling, frittaten, cookPrice, ownerPrice, row, proposalRow, rows, advanceTo, bundlePrice }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('when a write needs a yes', () => {
  it('without the flag a staff save writes directly and no proposal exists', async () => {
    const s = await approvalSetup({ withYes: false })
    expect(await s.cookPrice(s.saibling, 1450)).toMatchObject({ rev: 2, contentRev: 2 })
    expect((await s.row(s.saibling))!.data.price).toEqual({ amount: 1450 })
    expect(await s.rows('proposals')).toHaveLength(0)
  })

  it('under withYes a staff save returns the proposal and writes nothing', async () => {
    const s = await approvalSetup()
    const result = await s.cookPrice(s.saibling, 1450)
    expect(result).toEqual({ proposal: expect.any(String), status: 'open' })
    expect(await s.row(s.saibling)).toMatchObject({ rev: 1, data: { price: { amount: 1350 } } })
    expect(await s.bundlePrice(s.saibling)).toBe(1350)
    expect(await s.rows('changes')).toHaveLength(0)
    expect((await s.t.run((ctx) => ctx.db.get(s.site)))!.contentRev).toBe(1)
    expect(await s.proposalRow((result as Proposed).proposal)).toMatchObject({
      op: 'save', status: 'open', author: 'u-koch', via: 'ui', sentence: 'Preis von „Gebeizter Saibling“ geändert', msg: { key: 'history.changedEntry', params: { title: 'Gebeizter Saibling' } }, before: { price: { amount: 1350 } }, after: { price: { amount: 1450 } },
    })
  })

  it('an owner in the platform is always direct, even on a task that needs approval', async () => {
    const s = await approvalSetup()
    expect(await s.ownerPrice(s.saibling, 1500)).toMatchObject({ rev: 2 })
    expect(await s.rows('proposals')).toHaveLength(0)
  })

  it('editing a draft by such staff is direct: a draft is not live', async () => {
    const s = await approvalSetup()
    const draft = await s.as.owner.mutation(api.entries.create, {
      site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' },
    })
    expect(draft).toMatchObject({ state: 'draft' })
    const saved = await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry: draft.entry as Id<'entries'>, baseRev: 1, fields: { price: { amount: 950 } }, sentence: 'x' })
    expect(saved).toMatchObject({ rev: 2 })
    expect(await s.rows('proposals')).toHaveLength(0)

    // Publishing it is live content: that one waits for a yes.
    const publish = await s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.price', entry: draft.entry as Id<'entries'>, lifeRev: 1 })
    expect(publish).toMatchObject({ status: 'open' })
    expect((await s.row(draft.entry as Id<'entries'>))!.state).toBe('draft')
    // The approver reads the state change in their own language.
    await s.t.run((ctx) => ctx.db.insert('userSettings', { user: people.owner, remindByMail: false, locale: 'en' }))
    const detail = await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal: (publish as Proposed).proposal })
    expect(detail.diff[0]).toEqual({ field: 'state', label: 'Status', kind: 'state', before: 'Draft', after: 'Online' })
    await approveSeen(s, (publish as Proposed).proposal)
    expect((await s.row(draft.entry as Id<'entries'>))!.state).toBe('live')
  })

  // Wrong behaviour caught (D105): a yes before the time checked the asker's own later edits against the rev they asked
  // with and refused the plan, naming the asker as the one who changed it; a plan does not freeze the text. The yes is
  // for the draft as the owner looked at it, with the asker's edit (A1).
  it('a plan asked with a time, edited by the asker, and approved before the time is made with the draft the owner saw', async () => {
    const s = await approvalSetup()
    const draft = await s.as.owner.mutation(api.entries.create, {
      site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' },
    })
    const entry = draft.entry as Id<'entries'>
    const at = Date.now() + 2 * 60 * 60 * 1000
    const asked = await s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, lifeRev: 1, at, rev: 1 })
    expect(asked).toMatchObject({ status: 'open' })
    await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, baseRev: 1, fields: { price: { amount: 950 } }, sentence: 'x' })
    const detail = await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal: (asked as Proposed).proposal })
    expect(detail.diff.find((d) => d.field === 'price')?.after).toEqual({ amount: 950 })
    await approveSeen(s, (asked as Proposed).proposal)
    const row = (await s.row(entry))!
    expect({ state: row.state, publishAt: row.publishAt, price: (row.data as { price?: unknown }).price }).toEqual({ state: 'draft', publishAt: at, price: { amount: 950 } })
  })

  // Slice 4, A1. Wrong behaviour caught: a yes puts a draft online that the owner never saw (it changed after the detail
  // loaded, by the asker or by anybody), a yes without the token goes through, or a correction leaves a dead request.
  it('a yes to publish a draft is for the draft the owner looked at; a corrected draft is shown anew and needs a new look', async () => {
    const s = await approvalSetup()
    const draft = await s.as.owner.mutation(api.entries.create, {
      site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' },
    })
    const entry = draft.entry as Id<'entries'>
    const { proposal } = await s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, lifeRev: 1 }) as Proposed
    const looked = await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal })
    expect(looked.diff.find((d) => d.field === 'price')).toMatchObject({ before: null, after: { amount: 900 } })
    // Without the token, or with a wrong one: refused, and the request stays open.
    for (const seen of [undefined, 'not-what-was-shown']) {
      expect(await errorOf(s.as.owner.mutation(api.proposals.approve, { proposal, ...(seen ? { seen } : {}) }))).toMatchObject({ code: 'CHANGED_SINCE', key: 'errors.draftChangedLookAgain' })
    }
    // The asker corrects the price after sending: the open detail shows the correction; the yes to the older look is refused.
    await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry, baseRev: 1, fields: { price: { amount: 950 } }, sentence: 'x' })
    const corrected = await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal })
    expect([corrected.diff.find((d) => d.field === 'price')?.after, corrected.seen === looked.seen, corrected.conflict]).toEqual([{ amount: 950 }, false, null])
    expect((await errorOf(s.as.owner.mutation(api.proposals.approve, { proposal, seen: looked.seen! }))).code).toBe('CHANGED_SINCE')
    expect((await s.proposalRow(proposal))!.status).toBe('open')
    // The owner fixes the price as well, looks again and says yes: what the owner saw goes online.
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry, baseRev: 2, fields: { price: { amount: 990 } } })
    await approveSeen(s, proposal)
    const row = (await s.row(entry))!
    expect({ state: row.state, price: (row.data as { price?: unknown }).price, status: (await s.proposalRow(proposal))!.status }).toEqual({ state: 'live', price: { amount: 990 }, status: 'applied' })
  })

  it('an invalid change is refused when it is proposed, not at approval', async () => {
    const s = await approvalSetup()
    const error = await errorOf(s.cookPrice(s.saibling, -5))
    expect(error.code).toBe('INVALID')
    expect(await s.rows('proposals')).toHaveLength(0)
  })

  it('a retry with the same opId returns the same proposal', async () => {
    const s = await approvalSetup()
    const args = { site: 'restaurant', opId: opId(), publish: true as const, task: 'menu.price', entry: s.saibling, baseRev: 1, fields: { price: { amount: 1450 } }, sentence: 'x' }
    const first = await s.as.cook.mutation(api.entries.save, args)
    expect(await s.as.cook.mutation(api.entries.save, args)).toEqual(first)
    expect(await s.rows('proposals')).toHaveLength(1)
  })
})

describe('a planned draft changed by a person whose publishing waits for a yes (slice 4, A5)', () => {
  const newDish = (s: Awaited<ReturnType<typeof approvalSetup>>) => s.as.owner.mutation(api.entries.create, {
    site: 'restaurant', opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' },
  }).then((r) => r.entry as Id<'entries'>)
  /** After the cook's change: nothing went online at the time, and one open request publishes the draft at that time. */
  const waitsAgain = async (s: Awaited<ReturnType<typeof approvalSetup>>, entry: Id<'entries'>, at: number) => {
    await s.advanceTo(at + MINUTE)
    const row = (await s.row(entry))!
    expect({ state: row.state, publishAt: row.publishAt, price: (row.data as { price?: unknown }).price }).toEqual({ state: 'draft', publishAt: undefined, price: { amount: 950 } })
    const open = (await s.rows('proposals')).filter((p) => p.status === 'open')
    expect(open.map((p) => [p.op, p.author, (p.args as { at?: number }).at])).toEqual([['publish', 'u-koch', at]])
    return open[0]!._id
  }

  // Wrong behaviour caught: the owner planned a draft, the cook changed it, and at its time the cook's text went online
  // without anybody who may publish having seen it.
  it('the owner\'s plan becomes the cook\'s request for the same time; a yes after the time puts the seen draft online', async () => {
    const s = await approvalSetup()
    const entry = await newDish(s)
    const at = NOW + 2 * HOUR
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry, lifeRev: 1, at })
    const saved = await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, baseRev: 2, fields: { price: { amount: 950 } } })
    const request = await waitsAgain(s, entry, at)
    expect(saved).toMatchObject({ planWaits: at })
    await approveSeen(s, request)
    expect((await s.row(entry))!.state).toBe('live')
  })

  // Wrong behaviour caught: the cook asked for a time, got the yes, then changed the draft; the plan kept the yes.
  it('a plan the cook got a yes for waits again when the cook changes the draft', async () => {
    const s = await approvalSetup()
    const entry = await newDish(s)
    const at = NOW + 2 * HOUR
    const asked = await s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, lifeRev: 1, at }) as Proposed
    await approveSeen(s, asked.proposal)
    expect((await s.row(entry))!.publishAt).toBe(at)
    await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.price', entry, baseRev: 2, fields: { price: { amount: 950 } } })
    await waitsAgain(s, entry, at)
  })

  // D105 stays: a person who may publish alone changes a planned draft and the plan keeps its time.
  it('the owner\'s own change keeps the plan', async () => {
    const s = await approvalSetup()
    const entry = await newDish(s)
    const at = NOW + 2 * HOUR
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry, lifeRev: 1, at })
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry, baseRev: 2, fields: { price: { amount: 950 } } })
    await s.advanceTo(at + MINUTE)
    expect((await s.row(entry))!.state).toBe('live')
    expect(await s.rows('proposals')).toHaveLength(0)
  })
})

describe('approving after the planned publish time', () => {
  const dish = { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' }

  // Wrong behaviour caught: the approval was refused ("time must be in the future") and the cook's dish stayed unpublished,
  // with the proposal marked stale, because the owner took longer to decide than the cook's planned time.
  it('a scheduled publish of an existing draft goes live at once, clamped to now, and the history says why', async () => {
    const s = await approvalSetup()
    const draft = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'menu', data: dish })
    const sent = await s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.add', entry: draft.entry as Id<'entries'>, lifeRev: 1, at: NOW + HOUR })
    expect(sent).toMatchObject({ status: 'open' })

    await s.advanceTo(NOW + 3 * HOUR)
    const now = tick()
    const done = await approveSeen(s, (sent as Proposed).proposal)
    expect(done).toMatchObject({ status: 'applied' })
    const published = (await s.row(draft.entry as Id<'entries'>))!
    expect(published).toMatchObject({ state: 'live', contentAt: now })
    expect(published.publishAt).toBeUndefined()
    const changes = await s.rows('changes')
    expect(changes.filter((c) => c.kind === 'publish')).toEqual([expect.objectContaining({ at: now, msg: { key: 'history.publishedLate', params: { title: 'Neu' } } })])
    // Nothing is left to publish later.
    expect(await s.t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect())).not.toContainEqual(expect.objectContaining({ name: 'entries:publishDue', state: { kind: 'pending' } }))
  })

  it('a scheduled create goes live at once when approved after its time', async () => {
    const s = await approvalSetup()
    const sent = await s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), task: 'menu.add', brick: 'menu', data: dish, publish: { at: NOW + HOUR } })
    // An add that waits for a yes is a draft without a plan, plus the request (slice 4, A2b).
    expect(sent).toMatchObject({ status: 'open', state: 'draft' })
    expect(await s.t.run((ctx) => ctx.db.query('entries').collect()).then((rows) => rows.filter((r) => r.brick === 'menu' && r.data.name?.de === 'Neu').map((r) => [r.state, r.publishAt]))).toEqual([['draft', undefined]])

    await s.advanceTo(NOW + 2 * HOUR)
    expect(await approveSeen(s, (sent as Proposed).proposal)).toMatchObject({ status: 'applied' })
    const rows = (await s.t.run((ctx) => ctx.db.query('entries').collect())).filter((r) => r.brick === 'menu' && (r.data.name as { de?: string })?.de === 'Neu')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.state ?? 'live').toBe('live')
    expect(rows[0]!.publishAt).toBeUndefined()
  })

  it('approved before its time the entry stays a scheduled draft', async () => {
    const s = await approvalSetup()
    const sent = await s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), task: 'menu.add', brick: 'menu', data: dish, publish: { at: NOW + 3 * HOUR } })
    await s.advanceTo(NOW + HOUR)
    expect(await approveSeen(s, (sent as Proposed).proposal)).toMatchObject({ status: 'applied' })
    const rows = (await s.t.run((ctx) => ctx.db.query('entries').collect())).filter((r) => r.brick === 'menu' && (r.data.name as { de?: string })?.de === 'Neu')
    expect(rows).toEqual([expect.objectContaining({ state: 'draft', publishAt: NOW + 3 * HOUR })])
  })

  it('a person calling publish with a time in the past is still refused', async () => {
    const s = await approvalSetup()
    const draft = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'menu', data: dish })
    const error = await errorOf(s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: draft.entry as Id<'entries'>, lifeRev: 1, at: NOW - HOUR }))
    expect(error.code).toBe('INVALID')
  })
})

describe('approving', () => {
  // Wrong behaviour caught: a copy through a create task with fields is refused for the carried-over soldOut, which
  // the task does not list. A copy is a draft (D60), so it is written at once; its publish is what needs the yes.
  it('a copy made through a create task with fields is a draft with what the original holds', async () => {
    const s = await approvalSetup()
    await s.t.run(async (ctx) => {
      const entry = (await ctx.db.get(s.saibling))!
      await ctx.db.patch(s.saibling, { data: { ...entry.data, soldOut: true } })
    })
    const made = await s.as.cook.mutation(api.entries.duplicate, { site: 'restaurant', opId: opId(), task: 'menu.add', entry: s.saibling })
    expect(made).toMatchObject({ state: 'draft' })
    const copy = (await s.t.run((ctx) => ctx.db.query('entries').collect())).find((e) => e.brick === 'menu' && e._id !== s.saibling && e.data.soldOut === true)
    expect(copy).toMatchObject({ state: 'draft' })
  })

  it('applies through the normal path: the change names the author and the approver, and it can be undone', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    const done = await s.as.owner.mutation(api.proposals.approve, { proposal })
    expect(done).toMatchObject({ proposal, status: 'applied', change: expect.any(String) })
    expect(await s.row(s.saibling)).toMatchObject({ rev: 2, data: { price: { amount: 1450 } } })
    expect(await s.bundlePrice(s.saibling)).toBe(1450)
    const [change] = await s.rows('changes')
    expect(change).toMatchObject({ kind: 'save', actor: 'u-koch', approvedBy: 'u-wirtin', fields: ['price'], entryRev: 2 })
    expect(await s.proposalRow(proposal)).toMatchObject({ status: 'applied', decidedBy: 'u-wirtin', change: change!._id })
    // Verlauf names both: who made it, who approved it (the reading owner herself: `self`, lib/names.ts).
    expect((await s.as.owner.query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage })).page[0]).toMatchObject({ who: { email: 'koch@example.com' }, approver: { self: true } })

    await s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: change!._id })
    expect((await s.row(s.saibling))!.data.price).toEqual({ amount: 1350 })
  })

  it('staff cannot approve', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    expect((await errorOf(s.as.cook.mutation(api.proposals.approve, { proposal }))).code).toBe('FORBIDDEN')
  })

  it('nobody approves their own proposal: a cook promoted to owner still cannot', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    await s.t.run(async (ctx) => {
      const member = await ctx.db.query('memberships').withIndex('by_user_site', (q) => q.eq('user', 'u-koch').eq('site', s.site)).unique()
      await ctx.db.patch(member!._id, { role: 'owner' })
    })
    expect((await errorOf(s.as.cook.mutation(api.proposals.approve, { proposal }))).code).toBe('FORBIDDEN')
    expect(await s.row(s.saibling)).toMatchObject({ rev: 1 })
  })

  it('becomes stale when the field changed meanwhile, and writes nothing', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    await s.ownerPrice(s.saibling, 1500)
    const done = await s.as.owner.mutation(api.proposals.approve, { proposal })
    expect(done).toMatchObject({ status: 'stale', reason: expect.stringContaining('Inzwischen hat jemand das geändert') })
    expect(await s.proposalRow(proposal)).toMatchObject({ status: 'stale' })
    expect((await s.row(s.saibling))!.data.price).toEqual({ amount: 1500 })
    expect(await s.rows('changes')).toHaveLength(1)
  })

  // Slice 4, ruling 11 (traced in step 0, now proven). Wrong behaviour caught: the same field was saved as an unpublished
  // change after the request was sent, by the asker or by anybody, and the yes still puts the request's value online.
  it.each([['the asker', 'cook'], ['another person', 'owner']] as const)('becomes stale when %s saved the field as an unpublished change meanwhile', async (_, who) => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    const pending = await s.as[who].mutation(api.entries.save, { site: 'restaurant', opId: opId(), ...(who === 'cook' ? { task: 'menu.price' } : {}), entry: s.saibling, baseRev: 1, fields: { price: { amount: 1500 } } })
    expect(pending).toMatchObject({ pending: true })
    expect(await s.as.owner.mutation(api.proposals.approve, { proposal })).toMatchObject({ status: 'stale', reasonMsg: { key: 'history.staleChanged' } })
    expect((await s.row(s.saibling))!.data.price).toEqual({ amount: 1350 })
  })

  it('a stale proposal keeps the catalog message of its reason beside the German text', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    await s.ownerPrice(s.saibling, 1500)
    await s.as.owner.mutation(api.proposals.approve, { proposal })
    expect(await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal })).toMatchObject({
      status: 'stale', reason: 'Inzwischen hat jemand das geändert. Bitte stell die Anfrage neu.', reasonMsg: { key: 'history.staleChanged' },
    })
  })

  // Slice 4, A2b. Wrong behaviour caught: an add that waits for a yes leaves its asker nothing to correct (only to take
  // back and send again), the yes puts the values of the first send online instead of the corrected draft, or after a no
  // the asker keeps a draft they cannot delete.
  it('an add that waits for a yes is a draft its asker corrects; the yes is for the corrected draft, a no leaves it removable', async () => {
    const s = await approvalSetup()
    const add = (name: string) => s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: name }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } }) as Promise<Proposed & { entry: Id<'entries'>; state: string }>
    const first = await add('Neu')
    expect(first).toMatchObject({ status: 'open', state: 'draft' })
    expect((await s.proposalRow(first.proposal))).toMatchObject({ op: 'publish', entry: first.entry })
    await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.add', entry: first.entry, baseRev: 1, fields: { price: { amount: 990 } } })
    expect(await approveSeen(s, first.proposal)).toMatchObject({ status: 'applied' })
    expect((await s.row(first.entry))).toMatchObject({ state: 'live', data: expect.objectContaining({ price: { amount: 990 } }) })
    const second = await add('Zweit')
    await s.as.owner.mutation(api.proposals.reject, { proposal: second.proposal, reason: 'Nicht diese Woche.' })
    await s.as.cook.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), task: 'menu.add', entry: second.entry, lifeRev: 1 })
    expect((await s.row(second.entry))!.deletedAt).toBeDefined()
  })

  // R1 (Part B). Wrong behaviour caught: a second press on a draft that already waits makes a second request, so the
  // owner sees the same post twice and a yes to one leaves the other open.
  it('a second press to publish the same draft replaces the asker\'s open request', async () => {
    const s = await approvalSetup()
    const first = await s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } }) as Proposed & { entry: Id<'entries'> }
    const again = await s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.add', entry: first.entry, lifeRev: 1, at: NOW + 24 * HOUR }) as Proposed
    expect((await s.rows('proposals')).map((p) => [p._id, p.status])).toEqual([[first.proposal, 'withdrawn'], [again.proposal, 'open']])
  })

  // F2. Wrong behaviour caught: the owner publishes the cook's draft herself and the cook's request stays open (the digest
  // mails it, Today offers a second yes); a snapshot request is called approved though its values never went online; or a
  // publisher who needs a yes answers a request; or the owner plans the cook's draft and his request stays beside the plan.
  it.each([
    ['the owner publishes a draft the cook asked to publish', 'owner', 'publish', { status: 'applied', decidedBy: 'u-wirtin' }],
    ['the owner plans a draft the cook asked to publish', 'owner', 'plan', { status: 'applied', decidedBy: 'u-wirtin' }],
    ['the owner publishes a draft with a waiting snapshot request', 'owner', 'save', { status: 'open' }],
    ['the cook, who needs a yes, publishes the draft he asked for', 'cook', 'publish', { status: 'withdrawn' }],
  ] as const)('%s', async (_, who, op, expected) => {
    const s = await approvalSetup()
    let entry: Id<'entries'>
    if (op !== 'save') {
      entry = (await s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } }) as Proposed & { entry: Id<'entries'> }).entry
    } else {
      // A request on the online dish, then the owner takes it offline: a draft with a snapshot request on it.
      entry = s.frittaten
      await s.cookPrice(entry, 590)
      await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry, lifeRev: 1 })
    }
    const asked = (await s.rows('proposals')).find((p) => p.status === 'open')!
    const lifeRev = (await s.row(entry))!.lifeRev
    await s.as[who].mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'menu.add', entry, lifeRev, ...(op === 'plan' ? { at: Date.now() + 86_400_000 } : {}) })
    expect(await s.proposalRow(asked._id)).toMatchObject(expected)
    const published = (await s.rows('changes')).filter((c) => c.entry === entry && c.kind === (op === 'plan' ? 'schedule' : 'publish'))
    expect(published.map((c) => c.actor)).toEqual(who === 'owner' ? ['u-wirtin'] : [])
    // The snapshot keeps its own pins: the price was not changed since, so the next yes still applies it.
    if (op === 'save') expect(await s.as.owner.mutation(api.proposals.approve, { proposal: asked._id })).toMatchObject({ status: 'applied' })
  })

  // Round T2. Wrong behaviour caught: the owner says yes to one cook's request to publish a draft, and another member's
  // request to publish the same draft stays open, to go stale later for something that is online.
  it('a yes to one request to publish a draft answers the other open requests to publish it', async () => {
    const s = await approvalSetup()
    const first = await s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } }) as Proposed & { entry: Id<'entries'> }
    const other = await s.t.run(async (ctx) => {
      await ctx.db.insert('memberships', { site: s.site, user: 'u-koch2', email: 'koch2@example.com', role: 'kitchen' })
      return ctx.db.insert('proposals', {
        site: s.site, op: 'publish', brick: 'menu', entry: first.entry, args: {}, base: {}, before: { state: 'draft' }, after: { state: 'live' },
        sentence: 'Test', author: 'u-koch2', via: 'ui', status: 'open', createdAt: NOW,
      })
    })
    await approveSeen(s, first.proposal)
    expect(await s.proposalRow(other)).toMatchObject({ status: 'applied', decidedBy: people.owner })
  })

  it('create and remove proposals apply through their own operations', async () => {
    const s = await approvalSetup()
    const created = await s.as.cook.mutation(api.entries.create, {
      site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' },
    }) as Proposed
    const removed = await s.as.cook.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), task: 'menu.remove', entry: s.frittaten, lifeRev: 1 }) as Proposed
    expect(created.status).toBe('open')
    expect(removed.status).toBe('open')
    const count = (await s.t.run((ctx) => ctx.db.get(s.site)))!.entryCount

    await approveSeen(s, created.proposal)
    await s.as.owner.mutation(api.proposals.approve, { proposal: removed.proposal })
    // The add made its draft at once (one entry more); the yes put it online and the other yes removed one.
    expect((await s.t.run((ctx) => ctx.db.get(s.site)))!.entryCount).toBe(count - 1)
    expect((await s.row(s.frittaten))!.deletedAt).toBeDefined()
    const changes = await s.rows('changes')
    expect(changes.map((c) => [c.kind, c.actor, c.approvedBy])).toEqual([['create', 'u-koch', undefined], ['publish', 'u-koch', 'u-wirtin'], ['remove', 'u-koch', 'u-wirtin']])
  })

  it('staff cannot undo a change on a task that needs approval to get around the proposal', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    await s.as.owner.mutation(api.proposals.approve, { proposal })
    const [change] = await s.rows('changes')
    expect((await errorOf(s.as.cook.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), task: 'menu.price', change: change!._id }))).code).toBe('FORBIDDEN')
  })
})

describe('a yes that the operation refuses after its first writes', () => {
  // Wrong behaviour caught: the operation inserts the entry, then finds a link that leads nowhere; the request is stale,
  // but the entry is online without a history line and the site's counters do not know it.
  it('an older request to add an entry leaves no entry, address, history line or counter behind', async () => {
    const s = await approvalSetup()
    const state = () => s.t.run(async (ctx) => ({
      site: await ctx.db.get(s.site), entries: await ctx.db.query('entries').collect(), slugs: await ctx.db.query('slugs').collect(), trees: await ctx.db.query('entryTrees').collect(),
      changes: await ctx.db.query('changes').collect(), ops: await ctx.db.query('ops').collect(), refs: await ctx.db.query('fileRefs').collect(),
    }))
    // An add makes its draft at once now (A2b); a request with the values in its arguments is from before that.
    const old = await s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'create', brick: 'events', base: {}, sentence: 'Hoffest anlegen', author: people.owner, via: 'ui', status: 'open', createdAt: Date.now(),
      args: { site: 'restaurant', opId: 'old-add', brick: 'events', publish: {}, data: { title: { de: 'Hoffest' }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de: '[Weg]($page.unknown)' } } },
    }))
    const before = await state()
    expect(await s.as.admin.mutation(api.proposals.approve, { proposal: old })).toMatchObject({
      status: 'stale', reasonMsg: { key: 'history.staleRefused', params: { why: { key: 'errors.linkBroken', params: { link: '$page.unknown' } } } },
    })
    expect(await s.proposalRow(old)).toMatchObject({ status: 'stale', decidedBy: people.admin })
    expect(await state()).toEqual(before)
  })
})

describe('an open request from before D130', () => {
  // R4 B. Wrong behaviour caught: a request to take the time off a planned entry ("unpublish", its after is online,
  // asked before times went away) takes the entry offline when an approver says yes now.
  it('to take a time off is stale and leaves the entry online', async () => {
    const s = await approvalSetup()
    const entry = (await s.row(s.saibling))!
    const old = await s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'unpublish', brick: 'menu', entry: s.saibling, args: { site: 'restaurant', opId: 'old-request', task: 'menu.edit', entry: s.saibling, lifeRev: entry.lifeRev },
      base: { lifeRev: entry.lifeRev }, before: { state: 'scheduled' }, after: { state: 'live' }, sentence: 'Zeitplan von „Gebeizter Saibling“ aufheben',
      author: people.cook, via: 'ui', status: 'open', createdAt: Date.now(),
    }))
    expect(await s.as.owner.mutation(api.proposals.approve, { proposal: old })).toMatchObject({ status: 'stale', reasonMsg: { key: 'history.staleTimeGone' } })
    expect((await s.row(s.saibling))!.state ?? 'live').toBe('live')
  })
})

describe('rejecting and withdrawing', () => {
  it('a rejection needs a reason of one to 300 characters; staff cannot reject', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    expect((await errorOf(s.as.owner.mutation(api.proposals.reject, { proposal, reason: '   ' }))).code).toBe('INVALID')
    expect((await errorOf(s.as.owner.mutation(api.proposals.reject, { proposal, reason: 'x'.repeat(301) }))).code).toBe('INVALID')
    expect((await errorOf(s.as.cook.mutation(api.proposals.reject, { proposal, reason: 'Nein.' }))).code).toBe('FORBIDDEN')
    expect(await s.as.owner.mutation(api.proposals.reject, { proposal, reason: 'Der Preis stimmt nicht.' })).toMatchObject({ status: 'rejected' })
    expect(await s.proposalRow(proposal)).toMatchObject({ status: 'rejected', reason: 'Der Preis stimmt nicht.', decidedBy: 'u-wirtin' })
    expect(await s.row(s.saibling)).toMatchObject({ rev: 1 })
  })

  it('only the author withdraws, and only while open', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    expect((await errorOf(s.as.owner.mutation(api.proposals.withdraw, { proposal }))).code).toBe('FORBIDDEN')
    expect(await s.as.cook.mutation(api.proposals.withdraw, { proposal })).toMatchObject({ status: 'withdrawn' })
    expect((await errorOf(s.as.owner.mutation(api.proposals.approve, { proposal }))).code).toBe('CHANGED_SINCE')
    expect((await errorOf(s.as.cook.mutation(api.proposals.withdraw, { proposal }))).code).toBe('CHANGED_SINCE')
  })
})

describe('the author follows up on their own proposal', () => {
  /** The cook's price of the Frittatensuppe, through a task that needs approval. */
  const cookNote = (s: Setup, amount: number) => s.cookPrice(s.frittaten, amount) as Promise<Proposed>

  // Wrong behaviour caught: sending the price again left two open proposals of the cook for the same entry, and approving
  // one made the other stale.
  it('a second save through the same task replaces the author\'s open proposal on that entry, and only that one', async () => {
    const s = await approvalSetup()
    const first = await cookNote(s, 450)
    const other = (await s.cookPrice(s.saibling, 1450)) as Proposed
    const second = await cookNote(s, 470)
    expect(await s.proposalRow(first.proposal)).toMatchObject({ status: 'withdrawn', decidedBy: people.cook })
    expect([(await s.proposalRow(second.proposal))!.status, (await s.proposalRow(other.proposal))!.status]).toEqual(['open', 'open'])
  })

  // Wrong behaviour caught: after sending, the cook's sheet showed the old value, so he thought nothing was saved; a
  // rejection was a dead end; an old rejection stayed on top of Verlauf after he sent the fix or the owner changed it.
  it('ownFor gives the open proposal, then the rejection with its reason, until a newer proposal or a change of those fields', async () => {
    const s = await approvalSetup()
    const own = () => s.as.cook.query(api.proposals.ownFor, { site: 'restaurant', entry: s.frittaten })
    const rejected = async () => (await s.as.cook.query(api.proposals.mine, { site: 'restaurant' })).rejected.map((p) => p.proposal)
    const first = await cookNote(s, 450)
    expect(await own()).toMatchObject({ proposal: first.proposal, status: 'open', task: 'menu.price', fields: { price: { amount: 450 } } })
    await s.as.owner.mutation(api.proposals.reject, { proposal: first.proposal, reason: 'Bitte mit Preis.' })
    expect(await own()).toMatchObject({ proposal: first.proposal, status: 'rejected', reason: 'Bitte mit Preis.', decidedBy: { kind: 'member' } })
    expect(await rejected()).toEqual([first.proposal])

    const second = await cookNote(s, 520)
    expect(await own()).toMatchObject({ proposal: second.proposal, status: 'open' })
    expect(await rejected()).toEqual([])

    await s.as.owner.mutation(api.proposals.reject, { proposal: second.proposal, reason: 'Zu teuer.' })
    expect(await rejected()).toEqual([second.proposal])
    await s.ownerPrice(s.frittaten, 490)
    expect(await own()).toBeNull()
    expect(await rejected()).toEqual([])
  })

  // Wrong behaviour caught: the sheet started from a waiting proposal whose field the owner had changed since, so
  // sending it again proposed the old value over the newer one with a fresh base, which no longer goes stale.
  it('ownFor says when an open proposal no longer fits', async () => {
    const s = await approvalSetup()
    const own = () => s.as.cook.query(api.proposals.ownFor, { site: 'restaurant', entry: s.frittaten })
    await cookNote(s, 450)
    expect(await own()).toMatchObject({ status: 'open', fits: true })
    await s.ownerPrice(s.frittaten, 490)
    expect(await own()).toMatchObject({ status: 'open', fits: false })
  })

  // Wrong behaviour caught: the cook was never told that his price was not approved, and found out from the website.
  it('a rejection mails the author at once with the reason and a link that reopens the proposal', async () => {
    const s = await approvalSetup()
    const { proposal } = await cookNote(s, 450)
    await s.as.owner.mutation(api.proposals.reject, { proposal, reason: 'Bitte mit Preis <b>&</b>.' })
    const mails = (await s.rows('outbox')).filter((m) => m.to === 'koch@example.com')
    expect(mails).toHaveLength(1)
    expect(mails[0]!.subject).toContain('Nein zu deiner Änderung')
    expect(mails[0]!.text).toContain('„Bitte mit Preis <b>&</b>.“')
    expect(mails[0]!.text).toContain(`Korrigieren: https://ginko.test/s/restaurant?task=menu.price&reopen=${proposal}`)
    // Wrong behaviour caught: the HTML part lacks the button, or a reason the owner typed becomes markup in the mail.
    expect(mails[0]!.html).toContain(`href="https://ginko.test/s/restaurant?task=menu.price&amp;reopen=${proposal}"`)
    expect(mails[0]!.html).toContain('„Bitte mit Preis &lt;b&gt;&amp;&lt;/b&gt;.“')
  })

  // Wrong behaviour caught: the mail about an assistant's rejected proposal linked to a sheet that cannot reopen it
  // (the Studio follows up only on its own proposals), so "Korrigieren" opened the stored values.
  it('the mail about an assistant\'s rejected proposal links to Changes', async () => {
    const s = await approvalSetup()
    const { proposal } = await cookNote(s, 450)
    await s.t.run((ctx) => ctx.db.patch(proposal, { via: 'agent' }))
    await s.as.owner.mutation(api.proposals.reject, { proposal, reason: 'Bitte mit Preis.' })
    const [mail] = (await s.rows('outbox')).filter((m) => m.to === 'koch@example.com')
    expect(mail!.text).toContain('Korrigieren: https://ginko.test/s/restaurant/changes\n')
  })
})

describe('reading', () => {
  it('approvers see every proposal, authors only their own; get returns before and after per field; count is what waits for this person\'s yes', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    await s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'save', brick: 'menu', args: {}, base: {}, sentence: 'Fremd', author: 'u-anderer', via: 'ui', status: 'open', createdAt: NOW,
    }))
    const all = await s.as.owner.query(api.proposals.list, { site: 'restaurant', paginationOpts: firstPage })
    expect(all.page.map((p) => p.sentence).sort()).toEqual(['Fremd', 'Preis von „Gebeizter Saibling“ geändert'])
    expect((await s.as.cook.query(api.proposals.list, { site: 'restaurant', paginationOpts: firstPage })).page.map((p) => p.sentence)).toEqual(['Preis von „Gebeizter Saibling“ geändert'])
    expect((await s.as.owner.query(api.proposals.list, { site: 'restaurant', status: 'applied', paginationOpts: firstPage })).page).toEqual([])
    expect(await s.as.owner.query(api.proposals.count, { site: 'restaurant' })).toBe(2)
    expect(await s.as.cook.query(api.proposals.count, { site: 'restaurant' })).toBe(0)

    const detail = await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal })
    expect(detail).toMatchObject({ diff: [{ field: 'price', before: { amount: 1350 }, after: { amount: 1450 } }], conflict: null, canDecide: true })
    await s.ownerPrice(s.saibling, 1500)
    expect((await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal })).conflict).toEqual(expect.stringContaining('Inzwischen'))
    expect((await errorOf(s.as.stranger.query(api.proposals.list, { site: 'restaurant', paginationOpts: firstPage }))).code).toBe('FORBIDDEN')
  })

  it('a row whose entry changed after the proposal conflicts; newest first, order oldest reverses', async () => {
    const s = await approvalSetup()
    const first = (await s.cookPrice(s.saibling, 1450)) as Proposed
    const second = (await s.cookPrice(s.frittaten, 950)) as Proposed
    await s.ownerPrice(s.saibling, 1500)
    const newest = await s.as.owner.query(api.proposals.list, { site: 'restaurant', paginationOpts: firstPage })
    expect(newest.page.map((p) => [p.proposal, p.conflict, p.conflictMsg?.key ?? null])).toEqual([
      [second.proposal, null, null],
      [first.proposal, 'Inzwischen hat jemand das geändert. Bitte stell die Anfrage neu.', 'history.staleChanged'],
    ])
    expect((await s.as.owner.query(api.proposals.list, { site: 'restaurant', order: 'oldest', paginationOpts: firstPage })).page.map((p) => p.proposal)).toEqual([first.proposal, second.proposal])
  })

  // Wrong behaviour caught: History hides the approver's own waiting proposal once 50 newer ones of others exist.
  it('mine shows an approver their own older open proposal behind more than 50 newer ones', async () => {
    const s = await approvalSetup()
    const base = { site: s.site, op: 'save' as const, brick: 'menu', args: {}, base: {}, via: 'agent' as const, status: 'open' as const, createdAt: NOW }
    await s.t.run(async (ctx) => {
      // The owner's own agent proposed first ("show me first"); then the cook sent 51 more.
      await ctx.db.insert('proposals', { ...base, sentence: 'Meins', author: people.owner })
      for (let i = 0; i < 51; i++) await ctx.db.insert('proposals', { ...base, sentence: `P${i}`, author: people.cook })
    })
    const mine = await s.as.owner.query(api.proposals.mine, { site: 'restaurant' })
    expect(mine.open.map((p) => p.sentence)).toEqual(['Meins'])
  })

  // Wrong behaviour caught: an old proposal rejected today is hidden behind 50 newer-created ones decided long ago.
  it('mine finds what was decided in the last two weeks, however long ago it was created', async () => {
    const s = await approvalSetup()
    const base = { site: s.site, op: 'save' as const, brick: 'menu', args: {}, base: {}, via: 'ui' as const, author: people.owner, createdAt: NOW }
    const longAgo = NOW - 20 * 24 * HOUR
    await s.t.run(async (ctx) => {
      await ctx.db.insert('proposals', { ...base, sentence: 'Abgelehnt', status: 'rejected', decidedAt: NOW - HOUR })
      for (let i = 0; i < 50; i++) {
        await ctx.db.insert('proposals', { ...base, sentence: `R${i}`, status: 'rejected', decidedAt: longAgo })
      }
    })
    const mine = await s.as.owner.query(api.proposals.mine, { site: 'restaurant' })
    expect(mine.rejected.map((p) => p.sentence)).toEqual(['Abgelehnt'])
  })
})

describe('the agent door', () => {
  let rpcId = 0
  async function call(s: Setup, key: string, name: string, args: Record<string, unknown> = {}) {
    const response = await s.t.fetch('/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }),
    })
    const answer = ((await response.json()) as { result: { content: { text: string }[]; isError: boolean } }).result
    return { text: answer.content[0]!.text, isError: answer.isError }
  }
  const PROPOSED = 'Proposed, waiting for approval.'

  // Ruling 8 (D145): the key's own switch alone decides; a new key waits. The old site and config settings, still on
  // a stored row until the migration clears them, no longer count. Wrong behaviour caught: a new key writes online
  // at once, or a site setting lifts the review the key holds.
  // Each row sets the old site and config settings to the opposite of the expected result.
  it.each<[string, boolean | 'new', boolean]>([
    ['a new key waits, though the old settings say off', 'new', true],
    ['the key on, though the old settings say off', true, true],
    ['the key off, though the old settings say on', false, false],
  ])('review comes from the key alone: %s', async (_name, keySetting, expected) => {
    const s = await approvalSetup()
    const key = await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const schema = structuredClone(site.schema) as Schema & { agents?: { review?: boolean } }
      schema.agents = { review: !expected }
      await ctx.db.patch(s.site, { schema, agentReview: !expected })
      if (keySetting !== 'new') await ctx.db.patch(key.id, { review: keySetting })
    })
    const done = await call(s, key.key, 'task_notices_soldOut', { publish: true })
    expect(done.isError).toBe(false)
    expect(done.text.startsWith(PROPOSED)).toBe(expected)
    expect((await s.rows('proposals')).length).toBe(expected ? 1 : 0)
    // Under review the add is a draft that waits for the yes (A2b); without, it is online.
    expect((await s.rows('entries')).filter((e) => e.brick === 'notices' && e.createdBy === undefined && (e.state ?? 'live') === (expected ? 'draft' : 'live')).length).toBeGreaterThan(0)
    expect((await s.rows('changes')).map((c) => c.kind)).toEqual(['create'])
  })

  it('the owner approves a proposal of their own agent ("show me first")', async () => {
    const s = await approvalSetup()
    const key = await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })
    expect(await call(s, key.key, 'task_notices_soldOut', { publish: true })).toEqual({ text: expect.stringMatching(/^Proposed, waiting for approval\. To take it back: ginko_undo with proposal /), isError: false })
    const [proposal] = await s.rows('proposals')
    expect(proposal).toMatchObject({ via: 'agent', agentKey: key.id, author: 'u-wirtin', status: 'open' })
    expect(await approveSeen(s, proposal!._id)).toMatchObject({ status: 'applied' })
    expect(await s.rows('changes')).toMatchObject([{ kind: 'create', actor: 'u-wirtin', via: 'agent', agentKey: key.id }, { kind: 'publish', actor: 'u-wirtin', via: 'agent', agentKey: key.id, approvedBy: 'u-wirtin' }])
  })

  // The rule the add relies on (D157): when an add waits for a yes, so does the publish of its draft, for every kind of
  // actor that gets a request. Wrong behaviour caught: some actor's add goes online without a yes because the publish
  // after the draft answered directly.
  it.each<[string, (s: Awaited<ReturnType<typeof approvalSetup>>) => Promise<unknown>]>([
    ['a person whose add task is under withYes', (s) => s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } })],
    ['a key with review on', async (s) => call(s, (await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })).key, 'task_notices_soldOut', { publish: true })],
    ['a key with review off that asks with propose: true', async (s) => {
      const key = await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })
      await s.as.owner.mutation(api.agent.setKeyReview, { site: 'restaurant', key: key.id, review: false })
      return call(s, key.key, 'task_notices_soldOut', { publish: true, propose: true })
    }],
  ])('an add by %s is a draft and an open request to publish it; nothing goes online', async (_name, add) => {
    const s = await approvalSetup()
    const before = new Set((await s.rows('entries')).map((e) => e._id))
    await add(s)
    const made = (await s.rows('entries')).filter((e) => !before.has(e._id))
    expect(made.map((e) => e.state ?? 'live')).toEqual(['draft'])
    expect((await s.rows('proposals')).map((p) => [p.op, p.entry, p.status])).toEqual([['publish', made[0]!._id, 'open']])
    expect((await s.rows('changes')).map((c) => c.kind)).toEqual(['create'])
  })

  // Wrong behaviour caught: staff switch off the review on their own key, or the owner cannot; a revoked key takes a
  // switch that looks as if it did something.
  it('staff switch their key on but not off; the owner switches it off; a revoked key is refused', async () => {
    const s = await approvalSetup()
    const key = await s.as.cook.mutation(api.agent.createKey, { site: 'restaurant', label: 'Koch' })
    await expect(s.as.cook.mutation(api.agent.setKeyReview, { site: 'restaurant', key: key.id, review: true })).resolves.toMatchObject({ review: true })
    expect(await errorOf(s.as.cook.mutation(api.agent.setKeyReview, { site: 'restaurant', key: key.id, review: false }))).toMatchObject({ code: 'FORBIDDEN', key: 'errors.onlyOwnersCanDisableReview' })
    await expect(s.as.owner.mutation(api.agent.setKeyReview, { site: 'restaurant', key: key.id, review: false })).resolves.toMatchObject({ review: false })
    expect((await s.t.run((ctx) => ctx.db.get(key.id)))!.review).toBe(false)
    await s.as.owner.mutation(api.agent.revokeKey, { site: 'restaurant', key: key.id })
    expect(await errorOf(s.as.owner.mutation(api.agent.setKeyReview, { site: 'restaurant', key: key.id, review: true }))).toMatchObject({ code: 'INVALID', key: 'errors.keyNoLongerValid' })
  })
})

describe('open requests are bounded in bytes (OPEN_BYTES)', () => {
  /** Open requests of another person that hold `total` bytes together, in rows below the document limit. */
  async function fillOpen(s: Setup, total: number) {
    const rows = Math.ceil(total / (800 * 1024))
    const part = Math.floor(total / rows)
    const base = { op: 'save' as const, brick: 'menu', base: {}, sentence: 'x', msg: { key: 'history.changedEntry', params: { title: 'x' } }, author: 'u-other', via: 'ui' as const, status: 'open' as const, createdAt: Date.now() }
    await s.t.run(async (ctx) => {
      for (let i = 0; i < rows; i++) {
        const size = proposalBytes({ ...base, args: { pad: '' } })
        const pad = 'x'.repeat(part - size + (i === rows - 1 ? total - part * rows : 0))
        await ctx.db.insert('proposals', { ...base, site: s.site, args: { pad } })
      }
    })
    return rows
  }

  // Wrong behaviour caught: open requests are bounded only by their number (200), each up to 900 KB, so a site can hold
  // far more than the 16 MiB a read of them may load, and the inbox count and the digest stop working.
  it.each([
    { name: 'a request that fits under the bound is taken', left: 20_000, taken: true },
    { name: 'a request that would pass the bound is refused like one over the count', left: 100, taken: false },
  ])('$name', async ({ left, taken }) => {
    const s = await approvalSetup()
    const rows = await fillOpen(s, OPEN_BYTES - left)
    const sent = s.cookPrice(s.saibling, 1450)
    if (taken) expect(await sent).toMatchObject({ status: 'open' })
    else expect(await errorOf(sent)).toMatchObject({ code: 'INVALID', key: 'errors.openProposalsTooLarge' })
    expect((await s.rows('proposals')).length).toBe(rows + (taken ? 1 : 0))
  })

  it('with the bound filled, the count and the digest run within the read limit of Convex', async () => {
    const s = await approvalSetup({ transactionLimits: true })
    const rows = await fillOpen(s, OPEN_BYTES - 20_000)
    expect(await s.as.owner.query(api.proposals.count, { site: 'restaurant' })).toBe(rows)
    await s.t.mutation(internal.proposals.sendDigest, { site: s.site })
    expect((await s.rows('outbox')).map((m) => m.to)).toEqual(['wirtin@example.com'])
  })
})

describe('digest mail', () => {
  it('two proposals within ten minutes make one mail to the owner, listing both', async () => {
    const s = await approvalSetup()
    await s.cookPrice(s.saibling, 1450)
    await s.advanceTo(NOW + 4 * MINUTE)
    await s.cookPrice(s.frittaten, 1100)
    await s.advanceTo(NOW + 9 * MINUTE)
    expect(await s.rows('outbox')).toHaveLength(0)

    await s.advanceTo(NOW + 11 * MINUTE)
    const mails = await s.rows('outbox')
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: 'wirtin@example.com', subject: expect.stringContaining('2 Anfragen') })
    // The text names them as the subject does: requests, not changes.
    expect(mails[0]!.text).toContain('warten 2 Anfragen auf dein Ja')
    expect(mails[0]!.text).toContain('koch@example.com: Preis von „Gebeizter Saibling“ geändert')
    expect(mails[0]!.text).toContain('koch@example.com: Preis von „Frittatensuppe“ geändert')
    expect(mails[0]!.text).toContain('Prüfen: https://ginko.test/s/restaurant/changes\n')

    // The next proposal starts the next digest; the two already mailed are not listed again. The cook has set a name
    // meanwhile: the mail names them as the Studio does, with the address they verified.
    await s.as.cook.mutation(api.account.setName, { name: 'Franz Koch' })
    await s.cookPrice(s.saibling, 1500)
    await s.advanceTo(NOW + 25 * MINUTE)
    const later = await s.rows('outbox')
    expect(later).toHaveLength(2)
    expect(later[1]!.text).toContain('Franz Koch (koch@example.com): Preis von „Gebeizter Saibling“ geändert')
    expect(later[1]!.text).not.toContain('Frittaten')
    // One request: the link opens it.
    const [one] = (await s.rows('proposals')).filter((p) => p.status === 'open' && p.sentence.includes('Saibling')).slice(-1)
    expect(later[1]!.text).toContain(`Prüfen: https://ginko.test/s/restaurant/changes?request=${one!._id}\n`)
  })

  it('a proposal decided within the window is not mailed', async () => {
    const s = await approvalSetup()
    const { proposal } = (await s.cookPrice(s.saibling, 1450)) as Proposed
    await s.as.owner.mutation(api.proposals.reject, { proposal, reason: 'Nein.' })
    await s.advanceTo(NOW + 11 * MINUTE)
    // Only the cook's rejection mail: no digest to the owner.
    expect((await s.rows('outbox')).map((m) => m.to)).toEqual(['koch@example.com'])
  })
})

describe('yes mail', () => {
  const at = NOW + 26 * 60 * MINUTE
  // B4. Wrong behaviour caught: the asker never hears of the yes, also when the owner published or planned the draft
  // herself (F2); a person is mailed about a yes they gave themselves; a request that did not apply is called a yes.
  it.each([
    ['the owner says yes to the cook\'s price', 'price', [['koch@example.com', 'Ja zu deiner Änderung für Gasthaus zur Linde',
      'Hallo,\n\nwirtin@example.com hat Ja gesagt zu deiner Änderung für „Gasthaus zur Linde“:\n\nPreis von „Gebeizter Saibling“ geändert\n\nDas gilt ab jetzt auf der Website.\n\nAnsehen: https://ginko.test/s/restaurant/changes?filter=mine\n']]],
    ['the owner plans the draft the cook asked to publish', 'plan', [['koch@example.com', 'Ja zu deiner Änderung für Gasthaus zur Linde',
      'Hallo,\n\nwirtin@example.com hat Ja gesagt zu deiner Änderung für „Gasthaus zur Linde“:\n\n„Neu“ veröffentlichen\n\nDas gilt ab Freitag, 9. Oktober, 14:00 Uhr auf der Website.\n\nAnsehen: https://ginko.test/s/restaurant/changes?filter=mine\n']]],
    // Round T4: a dated change names its day, never a clock.
    ['the owner says yes to the cook\'s price from a day', 'dated', [['koch@example.com', 'Ja zu deiner Änderung für Gasthaus zur Linde',
      'Hallo,\n\nwirtin@example.com hat Ja gesagt zu deiner Änderung für „Gasthaus zur Linde“:\n\n„Gebeizter Saibling“: Preis ab 9. Oktober ändern\n\nDas gilt ab Freitag, 9. Oktober auf der Website.\n\nAnsehen: https://ginko.test/s/restaurant/changes?filter=mine\n']]],
    // Round T4: a yes that wrote only into a draft does not say it is on the website.
    ['the owner says yes to the cook\'s price on a dish she took offline', 'draft', [['koch@example.com', 'Ja zu deiner Änderung für Gasthaus zur Linde',
      'Hallo,\n\nwirtin@example.com hat Ja gesagt zu deiner Änderung für „Gasthaus zur Linde“:\n\nPreis von „Frittatensuppe“ geändert\n\nAnsehen: https://ginko.test/s/restaurant/changes?filter=mine\n']]],
    ['the owner says yes to her own assistant\'s request', 'own', []],
    ['the owner says yes to a request that no longer fits', 'stale', []],
  ] as const)('%s', async (_, act, expected) => {
    const s = await approvalSetup()
    if (act === 'plan') {
      const { entry } = await s.as.cook.mutation(api.entries.create, { site: 'restaurant', opId: opId(), publish: {}, task: 'menu.add', brick: 'menu', data: { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' } }) as Proposed & { entry: Id<'entries'> }
      await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry, lifeRev: (await s.row(entry))!.lifeRev, at })
    } else if (act === 'dated') {
      const { proposal } = await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.price', entry: s.saibling, baseRev: 1, fields: { price: { amount: 1450 } }, from: '2026-10-09' }) as Proposed
      await s.as.owner.mutation(api.proposals.approve, { proposal })
    } else if (act === 'draft') {
      const { proposal } = await s.cookPrice(s.frittaten, 590) as Proposed
      await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry: s.frittaten, lifeRev: 1 })
      await s.as.owner.mutation(api.proposals.approve, { proposal })
    } else {
      const { proposal } = await s.cookPrice(s.saibling, 1450) as Proposed
      if (act === 'own') await s.t.run((ctx) => ctx.db.patch(proposal, { author: people.owner, via: 'agent' }))
      if (act === 'stale') await s.ownerPrice(s.saibling, 1500)
      await s.as.owner.mutation(api.proposals.approve, { proposal })
    }
    expect((await s.rows('outbox')).map((m) => [m.to, m.subject, m.text])).toEqual(expected)
  })
})

describe('retention', () => {
  it('deletes decided proposals older than a year and keeps the rest', async () => {
    const s = await approvalSetup()
    const base = { site: s.site, op: 'save' as const, brick: 'menu', args: {}, base: {}, author: 'u-koch', via: 'ui' as const, createdAt: NOW - 2 * YEAR }
    const ids = await s.t.run(async (ctx) => ({
      old: await ctx.db.insert('proposals', { ...base, sentence: 'alt', status: 'rejected', decidedAt: NOW - YEAR - HOUR }),
      recent: await ctx.db.insert('proposals', { ...base, sentence: 'neu', status: 'rejected', decidedAt: NOW - 10 * HOUR }),
      open: await ctx.db.insert('proposals', { ...base, sentence: 'offen', status: 'open' }),
    }))
    await s.t.mutation(internal.retention.daily, {})
    const left = (await s.rows('proposals')).map((p) => p._id)
    expect(left.sort()).toEqual([ids.recent, ids.open].sort())
  })
})

describe('a request on the list row (checkpoint 4, R1 to R4)', () => {
  /** A request row as the store keeps it, for states no Studio write reaches in one step. */
  const insertRequest = (s: Setup, fields: { brick: string; entry: Id<'entries'>; status: 'open' | 'withdrawn'; op?: 'save' | 'publish'; args?: Record<string, unknown> }) =>
    s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: fields.op ?? 'publish', brick: fields.brick, entry: fields.entry, args: fields.args ?? {}, base: {}, sentence: 'Test', author: people.cook, via: 'ui',
      status: fields.status, createdAt: NOW,
    }))
  const menuRows = async (client: Setup['as']['owner']) => (await client.query(api.entries.list, { site: 'restaurant', brick: 'menu', limit: 2000 })).rows

  // Wrong behaviour caught: the list leaves open requests out, shows a withdrawn one, reads another brick's request
  // onto a row, or drops a stopped plan (R15).
  it('a row carries the stop and its open requests; decided ones and other bricks are not', async () => {
    const s = await approvalSetup()
    const asked = (await s.cookPrice(s.saibling, 1450)) as Proposed
    const publish = await insertRequest(s, { brick: 'menu', entry: s.frittaten, status: 'open' })
    await insertRequest(s, { brick: 'menu', entry: s.frittaten, status: 'withdrawn' })
    const event = s.entries.weinabend!
    await insertRequest(s, { brick: 'events', entry: event, status: 'open' })
    const stopped = { at: NOW - HOUR, reason: { code: 'link' as const, href: '/menu/fehlt' } }
    await s.t.run((ctx) => ctx.db.patch(s.frittaten, { state: 'draft', stopped }))
    const rows = await menuRows(s.as.owner)
    const askedAt = (await s.proposalRow(asked.proposal))!.createdAt
    expect(rows.find((r) => r._id === s.saibling)?.requests).toEqual([{ id: asked.proposal, op: 'save', by: people.cook, at: askedAt, decide: true }])
    const frittaten = rows.find((r) => r._id === s.frittaten)
    expect(frittaten).toMatchObject({ state: 'draft', stopped, requests: [{ id: publish, op: 'publish', by: people.cook, at: NOW, decide: true }] })
    expect(rows.filter((r) => r.requests).map((r) => r._id).sort()).toEqual([s.saibling, s.frittaten].sort())
  })

  // Wrong behaviour caught (R3, F3, F4, the Keep of slice 1): a staff member who did not ask learns who asked, the
  // request's id or what it changes, through the list, an entry or a single; the opened entry or single does not say a
  // request waits; or the asker is not told the request is theirs.
  it('a staff member who did not ask sees only that a request waits; the asker sees it is theirs', async () => {
    const s = await approvalSetup()
    await setRoles(s, { helper: { withYes: ['menu.price'] } })
    await s.t.run((ctx) => ctx.db.insert('memberships', { site: s.site, user: 'u-anders', email: 'anders@example.com', role: 'helper' }))
    const other = s.t.withIdentity({ subject: 'u-anders', email: 'anders@example.com' })
    const asked = (await s.cookPrice(s.saibling, 1450)) as Proposed
    const onSingle = await insertRequest(s, { brick: 'contact', entry: s.entries.contact!, status: 'open', op: 'save', args: { fields: { phone: '+43 1 999 000' } } })
    const seen = await menuRows(other)
    expect(seen.find((r) => r._id === s.saibling)?.requests).toEqual([{ op: 'save' }])
    expect(JSON.stringify(seen)).not.toContain(people.cook)
    const entry = await other.query(api.entries.get, { site: 'restaurant', entry: s.saibling })
    expect(entry?.requests).toEqual([{ op: 'save' }])
    expect(JSON.stringify(entry)).not.toMatch(new RegExp(`${people.cook}|${asked.proposal}|1450`))
    const single = await other.query(api.entries.single, { site: 'restaurant', brick: 'contact' })
    expect(single?.requests).toEqual([{ op: 'save' }])
    expect(JSON.stringify(single)).not.toMatch(new RegExp(`${people.cook}|${onSingle}|999 000`))
    const askedAt = (await s.proposalRow(asked.proposal))!.createdAt
    const mine = { id: asked.proposal, op: 'save', by: people.cook, at: askedAt, mine: true }
    expect([(await menuRows(s.as.cook)).find((r) => r._id === s.saibling)?.requests, (await s.as.cook.query(api.entries.get, { site: 'restaurant', entry: s.saibling }))?.requests]).toEqual([[mine], [mine]])
  })

  // Slice 5 review R2. Wrong behaviour caught: a request an agent made through the owner's own key is hers to decide on
  // the server (isOwnProposal) but reads as only "mine" in the Studio, so Today offers the draft for publishing beside
  // the review row; or her own press reads as one to decide.
  it('a request carries decide for the person who says yes to it: an agent through the own key, not the own press', async () => {
    const s = await approvalSetup()
    const viaAgent = await insertRequest(s, { brick: 'menu', entry: s.frittaten, status: 'open' })
    const ownPress = await insertRequest(s, { brick: 'menu', entry: s.saibling, status: 'open' })
    await s.t.run(async (ctx) => {
      await ctx.db.patch(viaAgent, { author: people.owner, via: 'agent' })
      await ctx.db.patch(ownPress, { author: people.owner })
    })
    const rows = await menuRows(s.as.owner)
    expect([rows.find((r) => r._id === s.frittaten)?.requests, rows.find((r) => r._id === s.saibling)?.requests]).toEqual([
      [{ id: viaAgent, op: 'publish', by: people.owner, at: NOW, mine: true, decide: true }],
      [{ id: ownPress, op: 'publish', by: people.owner, at: NOW, mine: true }],
    ])
  })
})
