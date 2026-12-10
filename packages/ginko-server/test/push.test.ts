// `ginko pull` and `ginko push` against the platform (spec 5.6, D3): GET /pull, POST /push with a key of scope push.
// A push writes one entry per mutation through the Studio's own paths, and refuses an entry that changed since the
// pull, has unpublished changes or an open proposal, without writing it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SITE_BUDGET as BUDGET, type Schema } from '@lupinum/ginko/internal'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { pushItems } from '../convex/routes/push'
import { kitchen, opId, setRoles, setup } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>
type Result = { brick: string; name: string; status: string; reason?: string; rev?: number; message?: string }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

async function keyOf(s: Setup, scopes: ('release' | 'pull' | 'check' | 'export' | 'push')[]) {
  return (await s.as.owner.mutation(api.release.createPushKey, { site: 'restaurant', label: 'Inhalte', scopes })).key
}

async function push(s: Setup, key: string, items: unknown[]) {
  const response = await s.t.fetch('/push', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ site: 'restaurant', opId: opId(), items }) })
  return { status: response.status, body: await response.json() as { results: Result[]; code?: string; message?: string } }
}

const row = (s: Setup, id: Id<'entries'>) => s.t.run(async (ctx) => (await ctx.db.get(id))!)
const site = (s: Setup) => s.t.run(async (ctx) => (await ctx.db.get(s.site))!)
const eventData = (title: string) => ({ title: { de: title }, when: { from: '2026-11-20', to: '2026-11-20' }, description: { de: 'Test' } })
const byName = (s: Setup, brick: string, name: string) => s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_name', (q) => q.eq('site', s.site).eq('brick', brick).eq('name', name)).unique())

describe('the key', () => {
  // Wrong behaviour caught: a key made to publish and back up writes content, or the refusal does not say which key can.
  it('refuses a key without the push scope and names the purpose that has it', async () => {
    const s = await setup()
    const key = await keyOf(s, ['release', 'check', 'pull', 'export'])
    const saibling = await row(s, s.entries['menu-saibling']!)
    const { status, body } = await push(s, key, [{ brick: 'menu', name: saibling.name!, rev: saibling.rev, fields: { price: { amount: 1 } } }])
    expect(status).toBe(403)
    expect(body.message).toContain('Publish, back up and write content')
    expect((await row(s, saibling._id)).data).toEqual(saibling.data)
  })

  // Wrong behaviour caught: a key made with release:bootstrapKey is refused with "No access to this site.", which does not
  // say why or which key to make instead.
  it('refuses a key that belongs to no person and says which key to make', async () => {
    const s = await setup()
    const { key } = await s.t.mutation(internal.release.bootstrapKey, { site: 'restaurant', label: 'CI', scopes: ['push'] })
    const saibling = await row(s, s.entries['menu-saibling']!)
    const { status, body } = await push(s, key, [{ brick: 'menu', name: saibling.name!, rev: saibling.rev, fields: { price: { amount: 1 } } }])
    expect([status, body.code, body.message]).toEqual([403, 'FORBIDDEN', 'This key belongs to no person of the site, so it cannot write content. Make a key on the Team page with “Publish, back up and write content”.'])
  })

  // Wrong behaviour caught: the key's person loses the right to push in the middle of a call, and the answer drops the
  // results of the entries already written, so the CLI cannot say which went through (its note stays behind the Studio).
  it('keeps the results of the entries written before a refusal of the key, and refuses the rest', async () => {
    const forbidden = Object.assign(new Error('forbidden'), { data: { code: 'FORBIDDEN', key: 'errors.noAccess' } })
    const items = ['a', 'b', 'c'].map((name) => ({ brick: 'menu', name }))
    const run = async (item: { name: string }) => {
      if (item.name !== 'a') throw forbidden
      return { status: 'sent' as const, id: 'id-a' as Id<'entries'>, rev: 2 }
    }
    const results = await pushItems(items, run)
    expect(results).toEqual([
      { brick: 'menu', name: 'a', status: 'sent', id: 'id-a', rev: 2 },
      { brick: 'menu', name: 'b', status: 'failed', code: 'FORBIDDEN', message: expect.any(String) },
      { brick: 'menu', name: 'c', status: 'failed', code: 'FORBIDDEN', message: expect.any(String) },
    ])
    // Before any entry was written, the refusal is the answer of the whole call.
    expect(await pushItems(items.slice(1), run)).toEqual({ error: forbidden })
  })
})

describe('an entry the pull saw', () => {
  // Wrong behaviour caught: a push writes a whole entry, or writes beside the Studio (no history, no new rev).
  it('writes only the sent fields live, with a history line and the new rev', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const before = await row(s, s.entries['menu-saibling']!)
    const contentRev = (await site(s)).contentRev
    const { body } = await push(s, key, [{ brick: 'menu', name: before.name!, rev: before.rev, fields: { price: { amount: 1490 } } }])
    expect(body.results).toEqual([{ brick: 'menu', name: before.name, status: 'sent', id: before._id, rev: before.rev + 1 }])
    const after = await row(s, before._id)
    expect(after.data).toEqual({ ...before.data as object, price: { amount: 1490 } })
    expect((await site(s)).contentRev).toBe(contentRev + 1)
    const history = await s.t.run((ctx) => ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', before._id)).collect())
    expect(history.at(-1)).toMatchObject({ actor: 'u-wirtin' })
  })

  // Wrong behaviour caught: an edit made in the Studio after the pull is overwritten by the files.
  it('refuses an entry that changed since the pull and writes nothing', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const before = await row(s, s.entries['menu-saibling']!)
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: before._id, baseRev: 1, fields: { price: { amount: 1400 } }, publish: true })
    const { body } = await push(s, key, [{ brick: 'menu', name: before.name!, rev: before.rev, fields: { price: { amount: 1490 } } }])
    expect(body.results).toEqual([{ brick: 'menu', name: before.name, status: 'refused', reason: 'changed' }])
    expect((await row(s, before._id)).data).toMatchObject({ price: { amount: 1400 } })
  })

  // Wrong behaviour caught: a push publishes changes someone saved in the Studio without publishing them.
  it('refuses an entry with unpublished changes', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const made = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'events', data: eventData('Weinabend'), publish: {} }) as { entry: Id<'entries'> }
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: made.entry, baseRev: 1, fields: { title: { de: 'Weinabend neu' } } })
    const event = await row(s, made.entry)
    const { body } = await push(s, key, [{ brick: 'events', name: event.name!, rev: event.rev, fields: { booking: { de: 'Telefon' } } }])
    expect(body.results).toEqual([{ brick: 'events', name: event.name, status: 'refused', reason: 'pending' }])
    expect((await row(s, made.entry)).rev).toBe(event.rev)
  })

  // Wrong behaviour caught: a push decides over a staff member's request that waits for the owner's yes.
  it('refuses an entry with an open proposal', async () => {
    const s = await setup()
    await setRoles(s, { kitchen: { withYes: [...kitchen.alone, ...kitchen.withYes] } })
    const key = await keyOf(s, ['push'])
    const before = await row(s, s.entries['menu-saibling']!)
    await s.as.cook.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), task: 'menu.price', entry: before._id, baseRev: 1, fields: { price: { amount: 1600 } } })
    const { body } = await push(s, key, [{ brick: 'menu', name: before.name!, rev: before.rev, fields: { price: { amount: 1490 } } }])
    expect(body.results).toEqual([{ brick: 'menu', name: before.name, status: 'refused', reason: 'proposal' }])
  })

  // Wrong behaviour caught: one invalid entry stops the others of the call, or is half written.
  it('writes the other entries when one is invalid', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const saibling = await row(s, s.entries['menu-saibling']!)
    const frittaten = await row(s, s.entries['menu-frittaten']!)
    const { body } = await push(s, key, [
      { brick: 'menu', name: saibling.name!, rev: saibling.rev, fields: { price: { amount: 'viel' } } },
      { brick: 'menu', name: frittaten.name!, rev: frittaten.rev, fields: { price: { amount: 700 } } },
    ])
    expect(body.results.map((r) => r.status)).toEqual(['failed', 'sent'])
    expect((await row(s, saibling._id)).rev).toBe(saibling.rev)
    expect((await row(s, frittaten._id)).data).toMatchObject({ price: { amount: 700 } })
  })

  // Wrong behaviour caught: removing a file deletes the entry for good, or leaves it on the website.
  it('removes an entry to the trash', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const before = await row(s, s.entries['menu-saibling']!)
    const { body } = await push(s, key, [{ brick: 'menu', name: before.name!, rev: before.rev, remove: true }])
    expect(body.results[0]).toMatchObject({ status: 'sent' })
    expect((await row(s, before._id)).deletedAt).toEqual(expect.any(Number))
  })

  // Wrong behaviour caught: a new number prefix does not move the entry, or moves it beside the history and the revs.
  it('moves an entry after another in a brick with manual order', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const notices = await Promise.all(['notice-ausgebucht', 'notice-weinabend', 'notice-urlaub'].map((id) => row(s, s.entries[id]!)))
    const [first, second, third] = notices as [typeof notices[0], typeof notices[0], typeof notices[0]]
    const { body } = await push(s, key, [{ brick: 'notices', name: first.name!, rev: first.rev, after: third.name }])
    expect(body.results[0]).toMatchObject({ status: 'sent', rev: first.rev + 1 })
    const order = (await Promise.all(notices.map((n) => row(s, n._id)))).sort((a, b) => a.order - b.order).map((n) => n.name)
    expect(order).toEqual([second.name, third.name, first.name])
  })

  // Wrong behaviour caught: a changed slug drops the old address, or `$redirectFrom` in a file does not reach the platform.
  it('keeps the old address of a changed slug and takes the old paths of the file', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push', 'pull'])
    // An event of its own: the seeded ones point at fixture images that are no uploads.
    const made = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'events', data: { ...eventData('Weinabend'), slug: { de: 'weinabend', en: 'wine-evening' } }, publish: {} }) as { entry: Id<'entries'> }
    const event = await row(s, made.entry)
    const slug = event.data.slug as Record<string, string>
    const contentRev = (await site(s)).contentRev
    const { body } = await push(s, key, [{ brick: 'events', name: event.name!, rev: event.rev, fields: { slug: { ...slug, de: 'weinabend-neu' } }, redirectFrom: ['/en/events/old-wine'] }])
    expect(body.results[0]).toMatchObject({ status: 'sent' })
    // Two writes in one mutation (old paths, then the slug): each counts from the site as the one before left it.
    expect((await site(s)).contentRev).toBe(contentRev + 2)
    const pulled = await (await s.t.fetch('/pull?site=restaurant', { headers: { authorization: `Bearer ${key}` } })).json() as { entries: { id: string; data: { slug?: Record<string, string> }; redirectFrom?: string[] }[] }
    const entry = pulled.entries.find((e) => e.id === event._id)!
    expect(entry.data.slug).toEqual({ ...slug, de: 'weinabend-neu' })
    expect(entry.redirectFrom).toEqual(['/en/events/old-wine', `/veranstaltungen/${slug.de}`])
  })

  // Wrong behaviour caught: a `$changes` list in a file is not the entry's coming changes afterwards (one kept twice, one dropped).
  it('makes the coming dated changes the sent list', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-01T10:00:00Z'))
    const s = await setup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      ;(schema.bricks.menu as { timeline?: { public: string[] } }).timeline = { public: ['price'] }
      await ctx.db.patch(s.site, { schema })
    })
    const key = await keyOf(s, ['push'])
    const saibling = s.entries['menu-saibling']!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: saibling, baseRev: 1, fields: { price: { amount: 1450 } }, from: '2026-10-09' })
    const before = await row(s, saibling)
    const { body } = await push(s, key, [{ brick: 'menu', name: before.name!, rev: before.rev, changes: [{ from: '2026-11-01', set: { price: { amount: 1500 } } }] }])
    expect(body.results[0]).toMatchObject({ status: 'sent' })
    const dated = await s.t.run((ctx) => ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', saibling)).collect())
    expect(dated.filter((d) => !d.cancelled).map((d) => [d.from, d.fields])).toEqual([['2026-11-01', { price: { amount: 1500 } }]])
  })

  // Wrong behaviour caught: a push passes the site's cap for waiting changes (D179), or one item at the cap stops the others.
  it('fails an item whose dated change would pass the waiting cap, writes nothing for it, and writes the others', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-01T10:00:00Z'))
    const s = await setup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      ;(schema.bricks.menu as { timeline?: { public: string[] } }).timeline = { public: ['price'] }
      await ctx.db.patch(s.site, { schema, waitingBytes: BUDGET.waitingBytes - 10 })
    })
    const key = await keyOf(s, ['push'])
    const saibling = await row(s, s.entries['menu-saibling']!)
    const frittaten = await row(s, s.entries['menu-frittaten']!)
    const { body } = await push(s, key, [
      { brick: 'menu', name: saibling.name!, rev: saibling.rev, fields: { price: { amount: 1400 } }, changes: [{ from: '2026-11-01', set: { price: { amount: 1500 } } }] },
      { brick: 'menu', name: frittaten.name!, rev: frittaten.rev, fields: { price: { amount: 700 } } },
    ])
    expect(body.results.map((r) => [r.status, r.message])).toEqual([['failed', 'Too many changes wait on this site. Publish or discard some of them first.'], ['sent', undefined]])
    expect(await row(s, saibling._id)).toMatchObject({ rev: saibling.rev, data: saibling.data })
    expect(await s.t.run((ctx) => ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', saibling._id)).collect())).toEqual([])
    expect((await row(s, frittaten._id)).data).toMatchObject({ price: { amount: 700 } })
  })
})

describe('a new entry', () => {
  // Wrong behaviour caught: the platform renames a file's entry or changes its address (restaurant news: name ≠ slug).
  it('keeps the name of the file and the slugs as given, and takes the state of the file', async () => {
    const s = await setup()
    const key = await keyOf(s, ['push'])
    const data = { ...eventData('Herbstfest'), slug: { de: 'fest-im-herbst' } }
    const { body } = await push(s, key, [{ brick: 'events', name: 'herbstfest', fields: data, state: { draft: true } }])
    expect(body.results[0]).toMatchObject({ status: 'sent' })
    const made = (await byName(s, 'events', 'herbstfest'))!
    expect(made).toMatchObject({ nameFixed: true, state: 'draft', data: { slug: { de: 'fest-im-herbst' } } })
    const slugs = await s.t.run((ctx) => ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', made._id)).collect())
    expect(slugs.map((r) => [r.locale, r.slug])).toEqual([['de', 'fest-im-herbst']])
    // The same name a second time is refused, not a copy.
    expect((await push(s, key, [{ brick: 'events', name: 'herbstfest', fields: data }])).body.results[0]).toMatchObject({ status: 'refused', reason: 'exists' })
  })
})
