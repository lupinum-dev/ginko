// The agent door (SPEC 16): what a person's assistant can do with their key, and what it must not.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Schema } from '@lupinum/ginko/internal'
import type { Id } from '../convex/_generated/dataModel'
import { suggest } from '../convex/lib/agentTools'
import { entryByBundleId } from '../convex/lib/access'
import { bundleId, errorOf, firstPage, opId, setRoles, setup, upload, withFacts } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>
type ToolAnswer = { content: { type: 'text'; text: string }[]; isError: boolean }

let rpcId = 0
// The door names an entry by its bundle id (checkpoint 5, D1); `s.entries` holds the stored Convex ids.
const ID = {
  'menu-schnitzel': 'menu/wiener-schnitzel-vom-kalb', 'menu-saibling': 'menu/gebeizter-saibling', 'week-2026-10-05': 'lunch/2026-10-05',
  'week-2026-10-12': 'lunch/2026-10-12', weinabend: 'events/weinabend-ebner', martinigans: 'events/martini-gansl', legal: 'legal',
} as const

async function rpc(s: Setup, key: string, method: string, params?: Record<string, unknown>) {
  const response = await s.t.fetch('/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, ...(params ? { params } : {}) }),
  })
  return { status: response.status, body: (await response.json()) as { result?: any; error?: { message: string } } }
}

async function call(s: Setup, key: string, name: string, args: Record<string, unknown> = {}) {
  const answer = (await rpc(s, key, 'tools/call', { name, arguments: args })).body.result as ToolAnswer
  const data = answer.content[1] ? JSON.parse(answer.content[1].text) : undefined
  return { text: answer.content[0]!.text, data, isError: answer.isError }
}

/** A key of `person`; its switch off unless `review` (a new key has it on, D145), so writes go online as the person's own. */
async function keyOf(s: Setup, person: 'owner' | 'cook', review = false) {
  const made = await s.as[person].mutation(api.agent.createKey, { site: 'restaurant', label: 'Claude Code' })
  if (!review) await s.t.run((ctx) => ctx.db.patch(made.id, { review: false }))
  return made.key
}

async function notices(s: Setup) {
  const bundle = await (await s.t.fetch('/bundle/restaurant?format=4')).json() as { bricks: { notices: { items: { id: string; data: { text: string } }[] } } }
  return bundle.bricks.notices.items.map((i) => i.data.text)
}

describe('agent door', () => {
  it('the owner sets "Heute ausgebucht" with no arguments; the history says "via agent"; ginko_undo takes it back', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    expect((await rpc(s, key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).body.result.protocolVersion).toBe('2025-06-18')

    const before = await notices(s)
    const done = await call(s, key, 'task_notices_soldOut', { publish: true })
    expect(done.isError).toBe(false)
    expect(await notices(s)).toHaveLength(before.length + 1)

    const history = await call(s, key, 'ginko_history', { limit: 1 })
    expect(history.data[0]).toMatchObject({ kind: 'create', via: 'agent', undoable: true })
    const undone = await call(s, key, 'ginko_undo', { change: history.data[0].change })
    expect(undone.isError).toBe(false)
    expect(await notices(s)).toEqual(before)
    // The answer of the task already names the change to undo, and history stops offering it once undone.
    expect(done.data.change).toBe(history.data[0].change)
    expect((await call(s, key, 'ginko_history', { limit: 2 })).data[1]).toMatchObject({ kind: 'create', undoable: false })
  })

  // Wrong behaviour caught: a host that retries a write after a lost answer makes a second entry.
  it('the same request_id sent twice creates one entry and answers the same', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const before = await notices(s)
    const first = await call(s, key, 'task_notices_soldOut', { publish: true, request_id: 'retry-1' })
    const again = await call(s, key, 'task_notices_soldOut', { publish: true, request_id: 'retry-1' })
    expect(first.isError).toBe(false)
    expect(again).toEqual(first)
    expect(await notices(s)).toHaveLength(before.length + 1)
  })

  // Wrong behaviour caught: a German field name (a key Convex refuses) failed inside runMutation, and the assistant
  // was told "Try again later", so it retried the same call forever.
  it('a name Convex refuses is named in the answer', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    expect(await call(s, key, 'task_notices_soldOut', { publish: true, 'Überschrift': 'x' })).toEqual({
      text: 'The name “Überschrift” is not allowed: names use ASCII letters, digits and signs and do not start with $.',
      data: undefined,
      isError: true,
    })
  })

  // Wrong behaviour caught: an assistant's change goes online although the person never asked for it (SPEC 15, D60),
  // or the answer claims the website shows it.
  it('without publish a new entry is a draft and a change waits unpublished, and the answers say so', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const before = await notices(s)
    const made = await call(s, key, 'task_notices_soldOut')
    expect(made.text).toContain('Saved as a draft, not on the website yet.')
    const price = await call(s, key, 'task_menu_price', { entry: ID['menu-schnitzel'], price: 25 })
    expect(price.text).toContain('Not on the website yet')
    expect(await notices(s)).toEqual(before)
    expect((await s.t.run((ctx) => ctx.db.get(s.entries['menu-schnitzel']!)))!.data.price).toEqual({ amount: 2190 })
  })

  // Wrong behaviour caught: an assistant asked for "from 1 November" puts the price online at once, or the day is
  // offered on a task whose form does not ask one.
  it('a task that asks a day takes from: the price waits as a dated change and the answer says from when', async () => {
    const s = await setup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      for (const task of schema.bricks.menu!.tasks ?? []) if (task.id === 'price') (task as { when?: { from: 'ask' } }).when = { from: 'ask' }
      await ctx.db.patch(s.site, { schema })
    })
    const key = await keyOf(s, 'owner')
    const tools = (await rpc(s, key, 'tools/list')).body.result.tools as { name: string; inputSchema: { properties: Record<string, unknown> } }[]
    expect(Object.keys(tools.find((t) => t.name === 'task_menu_price')!.inputSchema.properties)).toContain('from')
    expect(Object.keys(tools.find((t) => t.name === 'task_menu_edit')!.inputSchema.properties)).not.toContain('from')
    const done = await call(s, key, 'task_menu_price', { entry: ID['menu-schnitzel'], price: 25, from: '2026-11-01' })
    expect(done.text).toContain('On the website from 2026-11-01')
    expect((await s.t.run((ctx) => ctx.db.get(s.entries['menu-schnitzel']!)))!.data.price).toEqual({ amount: 2190 })
    const dated = await s.t.run((ctx) => ctx.db.query('datedChanges').collect())
    expect(dated).toMatchObject([{ from: '2026-11-01', fields: { price: { amount: 2500 } } }])
    // Wrong behaviour caught: the online price for that day takes the change away, but the answer said "Planned".
    const removed = await call(s, key, 'task_menu_price', { entry: ID['menu-schnitzel'], price: 21.9, from: '2026-11-01' })
    expect(removed.text).toContain('Removed the planned change from 2026-11-01')
    expect(await s.t.run((ctx) => ctx.db.query('datedChanges').collect())).toEqual([])
  })

  it('a price in euros is stored in cents and the change names the key', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const done = await call(s, key, 'task_menu_price', { publish: true, entry: ID['menu-schnitzel'], price: 19.9 })
    expect(done.isError).toBe(false)
    const [entry, change] = await s.t.run(async (ctx) => [
      await ctx.db.get(s.entries['menu-schnitzel']!),
      (await ctx.db.query('changes').order('desc').first())!,
    ])
    expect(entry!.data.price).toEqual({ amount: 1990 })
    expect(change).toMatchObject({ via: 'agent', actor: 'u-wirtin' })
    const listed = await s.as.owner.query(api.changes.list, { site: 'restaurant', paginationOpts: firstPage })
    expect(listed.page[0]).toMatchObject({ who: { self: true }, agent: 'Claude Code' })
  })

  // Wrong behaviour caught: a task with an end is offered without its days (the assistant writes a closure that never
  // ends), a today-only task asks a day it must not choose, a period task lacks the day of its week, or a dated task
  // offers `publish`, which its save refuses.
  it('offers the tasks with an end with both days required, today-only tasks without a day, and period tasks with a day', async () => {
    const s = await setup()
    const tools = (await rpc(s, await keyOf(s, 'owner'), 'tools/list')).body.result.tools as { name: string; inputSchema: { properties: Record<string, unknown>; required: string[] } }[]
    const input = (name: string) => {
      const tool = tools.find((t) => t.name === name)!
      const days = ['from', 'until', 'yearly', 'name', 'day', 'publish']
      return { days: Object.keys(tool.inputSchema.properties).filter((k) => days.includes(k)).sort(), required: tool.inputSchema.required.filter((k) => days.includes(k)).sort() }
    }
    expect(input('task_hours_closure')).toEqual({ days: expect.arrayContaining(['from', 'until']), required: ['from', 'until'] })
    expect(input('task_hours_closure').days).not.toContain('publish')
    expect(input('task_menu_season')).toEqual({ days: ['from', 'name', 'until', 'yearly'], required: ['from', 'until'] })
    expect(input('task_menu_soldOut')).toEqual({ days: [], required: [] })
    expect(input('task_lunch_nextWeek')).toEqual({ days: ['day'], required: ['day'] })
    expect(input('task_hours_newHours').days).toContain('publish')
  })

  // Wrong behaviour caught: an assistant sends only the day it changed ({ mo: … }), and the lunch week is stored without
  // the other days, or the answer does not say which row is missing.
  it('a lunch week with only Monday is refused with the missing-row sentence, and nothing is stored', async () => {
    const s = await setup()
    const week = s.entries['week-2026-10-12']!
    const before = (await s.t.run((ctx) => ctx.db.get(week)))!
    const refused = await call(s, await keyOf(s, 'owner'), 'ginko_write', { brick: 'lunch', entry: ID['week-2026-10-12'], fields: { days: { mo: { dish: 'Kürbissuppe', allergens: [] } } } })
    expect(refused.isError).toBe(true)
    expect(refused.text).toContain('days.tu: “Tage”: the row “tu” is missing.')
    const after = (await s.t.run((ctx) => ctx.db.get(week)))!
    expect([after.rev, after.data]).toEqual([before.rev, before.data])
  })

  it('the cook\'s key sees only the menu and lunch tasks and cannot run another task', async () => {
    const s = await setup()
    const key = await keyOf(s, 'cook')
    const tools = (await rpc(s, key, 'tools/list')).body.result.tools as { name: string }[]
    const taskTools = tools.map((t) => t.name).filter((n) => n.startsWith('task_'))
    expect(taskTools.length).toBeGreaterThan(0)
    expect(taskTools.every((n) => n.startsWith('task_menu_') || n.startsWith('task_lunch_'))).toBe(true)
    const before = await notices(s)
    const refused = await call(s, key, 'task_notices_soldOut', { publish: true })
    expect(refused.isError).toBe(true)
    expect(await notices(s)).toEqual(before)
  })

  it('removing needs confirm: true, so an assistant cannot delete by guessing', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const refused = await call(s, key, 'task_menu_remove', { entry: ID['menu-schnitzel'] })
    expect(refused).toMatchObject({ isError: true })
    const entry = await s.t.run(async (ctx) => ctx.db.get(s.entries['menu-schnitzel']!))
    expect(entry!.deletedAt).toBeUndefined()
  })

  it('a revoked key, a key of someone who left, and a wrong key all get 401', async () => {
    const s = await setup()
    const revoked = await s.as.owner.mutation(api.agent.createKey, { site: 'restaurant', label: 'alt' })
    await s.as.owner.mutation(api.agent.revokeKey, { site: 'restaurant', key: revoked.id })
    expect((await rpc(s, revoked.key, 'tools/list')).status).toBe(401)

    const cook = await keyOf(s, 'cook')
    await s.t.run(async (ctx) => {
      const member = await ctx.db.query('memberships').withIndex('by_user_site', (q) => q.eq('user', 'u-koch').eq('site', s.site)).unique()
      await ctx.db.delete(member!._id)
    })
    expect((await rpc(s, cook, 'tools/list')).status).toBe(401)
    expect((await rpc(s, `ginko_agent_${'a'.repeat(32)}`, 'tools/list')).status).toBe(401)
  })

  it('the 61st call in a minute is RATE_LIMITED', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    for (let i = 0; i < 60; i++) expect((await rpc(s, key, 'ping')).status).toBe(200)
    expect((await rpc(s, key, 'ping')).status).toBe(429)
  })
})

// ---- The tool catalog beyond the task tools: search, drafts, translation, files, links, versions, proposals. ----

const names = async (s: Setup, key: string) => ((await rpc(s, key, 'tools/list')).body.result.tools as { name: string }[]).map((t) => t.name)
const saveOwner = (s: Setup, entry: Id<'entries'>, fields: Record<string, unknown>, baseRev: number) =>
  s.as.owner.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), entry, baseRev, fields, sentence: 'Test' }) as Promise<{ change: string; rev: number }>
const entryRow = (s: Setup, id: Id<'entries'>) => s.t.run((ctx) => ctx.db.get(id))
/** The stored entry a door id names. */
const rowOf = (s: Setup, id: string) => s.t.run(async (ctx) => entryByBundleId(ctx, (await ctx.db.get(s.site))!, id))
/** The cook's role holds exactly these items alone (no yes needed). */
const grantCook = (s: Setup, items: string[]) => setRoles(s, { kitchen: items })
const patchSchema = (s: Setup, edit: (schema: Schema) => void) => s.t.run(async (ctx) => {
  const schema = (await ctx.db.get(s.site))!.schema as Schema
  edit(schema)
  await ctx.db.patch(s.site, { schema })
})

describe('agent door: tool catalog', () => {
  it('a staff key lists only the tools it may use: no draft without a create task, no revert or translate without an edit or create task', async () => {
    const s = await setup()
    const cook = await keyOf(s, 'cook')
    const plain = await names(s, cook)
    expect(plain).toContain('ginko_revert')

    // Only "Gericht hinzufügen" is left. Revert and translate stay for the dishes the cook adds.
    await grantCook(s, ['menu.add'])
    const narrow = await names(s, cook)
    expect(narrow).toContain('ginko_draft')
    expect(narrow).toContain('ginko_revert')
    expect(narrow).toContain('ginko_translate')
    expect(await names(s, await keyOf(s, 'owner'))).toContain('ginko_draft')

    // Only "Gericht entfernen": nothing to change.
    await grantCook(s, ['menu.remove'])
    const removeOnly = await names(s, cook)
    expect(removeOnly).not.toContain('ginko_revert')
    expect(removeOnly).not.toContain('ginko_translate')
  })

  // Wrong behaviour caught: the door decides the creator rule on its own (or not at all), so an assistant translates
  // the events of others with the cook's key, or cannot translate the event the cook just added.
  it("a key translates the entries its person created with a create task, never other people's", async () => {
    const s = await setup()
    await grantCook(s, ['events.add'])
    const key = await keyOf(s, 'cook')
    const made = await call(s, key, 'task_events_add', { publish: true, title: 'Weinabend', when: { from: '2026-10-25', to: '2026-10-25' }, description: 'Mit Musik.' })
    expect(made.isError).toBe(false)
    const own = await call(s, key, 'ginko_translate', { publish: true, entry: made.data.entry, locale: 'en', fields: { title: 'Wine evening' } })
    expect(own.isError).toBe(false)
    expect((await rowOf(s, made.data.entry))!.data.title).toEqual({ de: 'Weinabend', en: 'Wine evening' })
    const others = await call(s, key, 'ginko_translate', { publish: true, entry: ID.weinabend, locale: 'en', fields: { title: 'Wine evening' } })
    expect(others.isError).toBe(true)
  })

  // Wrong behaviour caught: the host cannot tell a read from a write, or takes an overwrite or undo for an additive change
  // and skips asking (MCP: destructiveHint false means only additive updates); or a write offers no retry key.
  it('marks reads read-only, only create tasks and drafts additive, every other write destructive, and offers request_id on every write', async () => {
    const s = await setup()
    const tools = (await rpc(s, await keyOf(s, 'owner'), 'tools/list')).body.result.tools as { name: string; inputSchema: { properties: Record<string, unknown> }; annotations: Record<string, boolean> }[]
    const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations]))
    const read = { readOnlyHint: true, openWorldHint: false }
    const add = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
    const write = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    expect([hints.ginko_overview, hints.ginko_read, hints.ginko_search, hints.ginko_history, hints.ginko_version_at, hints.ginko_proposals]).toEqual(Array(6).fill(read))
    expect([hints.task_notices_soldOut, hints.ginko_draft]).toEqual(Array(2).fill(add))
    expect([hints.ginko_undo, hints.ginko_revert, hints.ginko_translate, hints.task_menu_price, hints.task_menu_remove, hints.ginko_write, hints.ginko_import]).toEqual(Array(7).fill(write))
    expect([hints.ginko_schema, hints.ginko_create]).toEqual([read, add])
    // ginko_upload fetches from outside, and only adds a library file: a retry makes a duplicate the Studio marks, so it takes no request_id.
    expect(hints.ginko_upload).toEqual({ readOnlyHint: false, destructiveHint: false, openWorldHint: true })
    const retryKey = tools.filter((t) => 'request_id' in t.inputSchema.properties).map((t) => t.name)
    expect(retryKey.sort()).toEqual(tools.filter((t) => !t.annotations.readOnlyHint && t.name !== 'ginko_upload').map((t) => t.name).sort())
  })

  it('ginko_search finds a dish by a word spelled without its umlaut and shows a snippet', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const found = await call(s, key, 'ginko_search', { query: 'KUERBISCREMESUPPE' })
    expect(found.isError).toBe(false)
    expect(found.data).toHaveLength(1)
    expect(found.data[0]).toMatchObject({ brick: 'lunch', entry: ID['week-2026-10-05'] })
    expect(found.data[0].snippet).toContain('Kürbiscremesuppe mit Kernöl')
    expect((await call(s, key, 'ginko_search', { query: 'Kuerbiscremesuppe', brick: 'events' })).data).toEqual([])
  })

  // Wrong behaviour caught: "show me first" without publish lands as unpublished changes, so nobody is asked (D60).
  it('propose: true makes an owner\'s task call a proposal and writes nothing', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const entry = s.entries['menu-schnitzel']!
    const changes = (await s.t.run((ctx) => ctx.db.query('changes').collect())).length
    const done = await call(s, key, 'task_menu_price', { entry: ID['menu-schnitzel'], price: 25, propose: true })
    const proposal = (done.data as { proposal: string }).proposal
    expect(done).toMatchObject({ isError: false, text: `Proposed, waiting for approval. To take it back: ginko_undo with proposal ${proposal}.` })
    expect((await entryRow(s, entry))!.data.price).toEqual({ amount: 2190 })
    expect(await s.t.run((ctx) => ctx.db.query('changes').collect())).toHaveLength(changes)
    expect(await s.t.run((ctx) => ctx.db.query('proposals').collect())).toMatchObject([{ status: 'open', via: 'agent', author: 'u-wirtin' }])
    expect((await rpc(s, key, 'tools/list')).body.result.tools.find((t: { name: string }) => t.name === 'task_menu_price').inputSchema.properties.propose.type).toBe('boolean')

    // Wrong behaviour caught (S3 walkthrough): an assistant cannot take back its own proposal, or takes back one made
    // with another key or one already decided.
    const notOpen = { isError: true, text: 'This proposal is not open or was not made with this key.' }
    expect(await call(s, await keyOf(s, 'owner'), 'ginko_undo', { proposal })).toMatchObject(notOpen)
    expect(await call(s, key, 'ginko_undo', { proposal })).toMatchObject({ isError: false, text: 'Taken back: the proposal is gone and the person no longer sees it.' })
    expect(await s.t.run((ctx) => ctx.db.query('proposals').collect())).toMatchObject([{ status: 'withdrawn' }])
    expect(await call(s, key, 'ginko_undo', { proposal })).toMatchObject(notOpen)
  })

  it('ginko_translate refuses the main language and saves a foreign one without touching the main text', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const entry = s.entries['menu-schnitzel']!
    const refused = await call(s, key, 'ginko_translate', { publish: true, entry: ID['menu-schnitzel'], locale: 'de', fields: { name: 'Schnitzel' } })
    expect(refused.isError).toBe(true)
    expect(refused.text).toContain('main language')
    expect((await call(s, key, 'ginko_translate', { publish: true, entry: ID['menu-schnitzel'], locale: 'en', fields: { price: 3 } })).isError).toBe(true)

    const done = await call(s, key, 'ginko_translate', { publish: true, entry: ID['menu-schnitzel'], locale: 'en', fields: { name: 'Veal schnitzel' } })
    expect(done.isError).toBe(false)
    expect((await entryRow(s, entry))!.data.name).toEqual({ de: 'Wiener Schnitzel vom Kalb', en: 'Veal schnitzel' })
    expect((await s.t.run((ctx) => ctx.db.query('changes').order('desc').first()))).toMatchObject({ via: 'agent', fields: ['name'] })
  })

  // Wrong behaviour caught (S3, items 10 and 14): ginko_read leaves out drafts, so an assistant asked to "add the
  // Erntedank" makes a second one; it shows a draft's future address as if it were online; it shows the unpublished
  // values as the website's; or a draft comes without what it still lacks.
  it('ginko_read lists every entry with the Studio\'s status: online with unpublished changes, a draft with its notes, a planned draft, an ended entry', async () => {
    vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const published = (await call(s, key, 'ginko_read', { brick: 'menu' })).data.items.find((i: { id: string }) => i.id === ID['menu-saibling']).data.price
    await call(s, key, 'task_menu_price', { entry: ID['menu-saibling'], price: 99 })
    const menu = (await call(s, key, 'ginko_read', { brick: 'menu' })).data.items.find((i: { id: string }) => i.id === ID['menu-saibling'])
    expect(menu).toMatchObject({ status: 'online', data: { price: published }, waiting: [{ kind: 'unpublished', at: expect.any(String) }] })

    const draft = await call(s, key, 'ginko_draft', { brick: 'events', fields: { title: 'Erntedank', when: { from: '2026-11-20', to: '2026-11-20' } } })
    const planned = await call(s, key, 'ginko_draft', { brick: 'events', fields: { title: 'Herbstfest', when: { from: '2026-11-21', to: '2026-11-21' }, description: 'Mit Musik.' } })
    await s.t.run(async (ctx) => ctx.db.patch((await entryByBundleId(ctx, (await ctx.db.get(s.site))!, planned.data.entry))!._id, { publishAt: Date.parse('2026-11-01T08:00:00Z') }))
    const events = (await call(s, key, 'ginko_read', { brick: 'events' })).data.items as Record<string, unknown>[]
    const byId = (id: string) => events.find((i) => i.id === id)!
    expect(byId('events/erntedank')).toMatchObject({ status: 'draft', notes: [{ path: 'description', message: expect.any(String) }] })
    expect(byId('events/erntedank')).not.toHaveProperty('urls')
    expect(byId('events/herbstfest')).toMatchObject({ status: 'draft', waiting: [{ kind: 'planned', at: '2026-11-01T08:00:00.000Z' }] })
    expect(byId('events/herbstfest')).not.toHaveProperty('notes')
    expect(byId(ID.weinabend)).toMatchObject({ status: 'online' })
    expect(byId(ID.weinabend)).not.toHaveProperty('notes')

    const notices = (await call(s, key, 'ginko_read', { brick: 'notices' })).data.items as Record<string, unknown>[]
    expect(notices.find((i) => i.id === 'notices/heute-sind-wir-ausgebucht')).toMatchObject({ status: 'ended' })
  })

  // Wrong behaviour caught: the assistant reads the outdated English name as missing, or not at all; or a draft is
  // listed without its outdated text, so the assistant takes its English for current.
  it('ginko_read in English marks a translation as stale once the German text changed, and still delivers it', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const entry = s.entries['menu-schnitzel']!
    const id = ID['menu-schnitzel']
    await call(s, key, 'ginko_translate', { publish: true, entry: id, locale: 'en', fields: { name: 'Veal schnitzel' } })
    expect((await call(s, key, 'ginko_read', { brick: 'menu', locale: 'en' })).data.stale?.[id]).toBeUndefined()
    await saveOwner(s, entry, { name: { de: 'Schnitzel Wiener Art', en: 'Veal schnitzel' } }, 2)
    const read = await call(s, key, 'ginko_read', { brick: 'menu', locale: 'en' })
    expect(read.data.stale[id]).toEqual(['name'])
    const item = read.data.items.find((i: { id: string }) => i.id === id)
    expect([item.data.name, item.fallback]).toEqual(['Veal schnitzel', []])

    // Taken back to a draft, it is listed as a draft, still with its outdated text.
    const lifeRev = (await s.t.run((ctx) => ctx.db.get(entry)))!.lifeRev
    await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry, lifeRev })
    const drafted = await call(s, key, 'ginko_read', { brick: 'menu', locale: 'en' })
    expect(drafted.data.items.find((i: { id: string }) => i.id === id)).toMatchObject({ status: 'draft', data: { name: 'Veal schnitzel' } })
    expect(drafted.data.stale[id]).toEqual(['name'])
  })

  // Wrong behaviour caught: an answer limit below the entry limit, so the assistant cannot read an entry the Studio saved.
  it('ginko_read returns a legal text of 280 KB, which the Studio can save', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const schema = site.schema as { bricks: { legal: { fields: { imprint: { max?: number } } } } }
      schema.bricks.legal.fields.imprint.max = 300_000
      await ctx.db.patch(s.site, { schema })
    })
    await s.as.owner.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), entry: s.entries.legal!, baseRev: 1, fields: { imprint: { de: `${'Impressum '.repeat(28_000)}Ende` } } })
    const read = await call(s, key, 'ginko_read', { brick: 'legal' })
    expect(read.isError).toBe(false)
    expect(JSON.stringify(read.data)).toContain('Ende')
  })

  it('ginko_draft creates a draft that is not on the website', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const done = await call(s, key, 'ginko_draft', { brick: 'events', fields: { title: 'Erntedank', when: { from: '2026-11-20', to: '2026-11-20' }, description: 'Mit Musik.' } })
    expect(done.isError).toBe(false)
    expect(done.data.entry).toBe('events/erntedank')
    expect(await rowOf(s, done.data.entry)).toMatchObject({ state: 'draft', data: { title: { de: 'Erntedank' } } })
    const bundle = await (await s.t.fetch('/bundle/restaurant?format=4&locale=de')).json() as { bricks: { events: { items: { id: string }[] } } }
    expect(bundle.bricks.events.items.map((i) => i.id)).not.toContain(done.data.entry)
  })

  // Wrong behaviour caught (D1): the door names an entry by another id than ginko_read, so the assistant cannot write
  // to what it just read.
  it('writes to the entry by the id ginko_read gives it', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const item = (await call(s, key, 'ginko_read', { brick: 'menu' })).data.items.find((i: { data: { name: string } }) => i.data.name === 'Wiener Schnitzel vom Kalb')
    expect(item.id).toBe('menu/wiener-schnitzel-vom-kalb')
    const done = await call(s, key, 'ginko_write', { brick: 'menu', entry: item.id, fields: { price: 23 }, publish: true })
    expect([done.isError, done.data.entry]).toEqual([false, item.id])
    expect((await entryRow(s, s.entries['menu-schnitzel']!))!.data.price).toEqual({ amount: 2300 })
  })

  // Wrong behaviour caught (D1): after a title change the assistant keeps writing to the old id of a draft and the door
  // finds another entry or answers without the new id; or it is not told why the old id fails.
  it('a draft\'s id follows its title: the answer carries the new id and the old one is refused with the reason', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const made = await call(s, key, 'ginko_draft', { brick: 'events', fields: { title: 'Erntedank', when: { from: '2026-11-20', to: '2026-11-20' }, description: 'Mit Musik.' } })
    expect([made.data.entry, made.text]).toEqual(['events/erntedank', expect.stringContaining('New entry events/erntedank.')])
    const renamed = await call(s, key, 'ginko_write', { brick: 'events', entry: 'events/erntedank', fields: { title: 'Erntedankfest' } })
    expect(renamed.data.entry).toBe('events/erntedankfest')
    const old = await call(s, key, 'ginko_write', { brick: 'events', entry: 'events/erntedank', fields: { description: 'Mit Tanz.' } })
    expect(old).toMatchObject({ isError: true, text: 'No entry `events/erntedank`. The id of a draft follows its title until it is first published; search for it.' })
    // Wrong behaviour caught (S3 walkthrough): a write to a draft answers "Live on the website", so the assistant tells
    // the person the entry shows while it stays a draft.
    const written = await call(s, key, 'ginko_write', { brick: 'events', entry: 'events/erntedankfest', fields: { description: 'Mit Tanz.' } })
    expect(written.text).toMatch(/^Done: .*\. The entry is a draft and not on the website; the person publishes it in the platform\. To undo: ginko_undo with change /)
    // The same for a translation and a revert of a draft.
    const translated = await call(s, key, 'ginko_translate', { entry: 'events/erntedankfest', locale: 'en', fields: { title: 'Harvest festival' } })
    expect(translated.text).toMatch(/^Done: .*\. The entry is a draft and not on the website; the person publishes it in the platform\. To undo: /)
    const reverted = await call(s, key, 'ginko_revert', { entry: 'events/erntedankfest', change: renamed.data.change })
    expect(reverted.text).toMatch(/^Done: Back to the earlier state\. The entry is a draft and not on the website; the person publishes it in the platform\. To undo: /)
    expect((await call(s, key, 'ginko_search', { query: 'Erntedankfest', brick: 'events' })).data).toEqual([expect.objectContaining({ entry: 'events/erntedankfest', status: 'draft' })])
  })

  // Wrong behaviour caught (S3, item 10): the search calls a planned draft and an ended entry by other words than the
  // Studio (a planned one "draft: true", an ended one nothing), so the assistant takes an ended notice for one that shows.
  it('ginko_search gives each hit the status of the Studio: online, a planned draft with its time, an ended entry', async () => {
    vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const made = await call(s, key, 'ginko_draft', { brick: 'events', fields: { title: 'Erntedank', when: { from: '2026-11-20', to: '2026-11-20' }, description: 'Mit Musik.' } })
    const at = Date.parse('2026-11-01T08:00:00Z')
    await s.t.run(async (ctx) => ctx.db.patch((await entryByBundleId(ctx, (await ctx.db.query('sites').first())!, made.data.entry))!._id, { publishAt: at }))
    const hits = async (query: string) => (await call(s, key, 'ginko_search', { query })).data.map(({ entry, status, waiting }: Record<string, unknown>) => ({ entry, status, waiting }))
    expect(await hits('Erntedank')).toContainEqual({ entry: 'events/erntedank', status: 'draft', waiting: [{ kind: 'planned', at: '2026-11-01T08:00:00.000Z' }] })
    expect(await hits('ausgebucht')).toContainEqual({ entry: 'notices/heute-sind-wir-ausgebucht', status: 'ended', waiting: undefined })
    expect(await hits('Saibling')).toContainEqual({ entry: ID['menu-saibling'], status: 'online', waiting: undefined })
  })

  // Wrong behaviour caught (D1): a ref written by the id ginko_read shows is stored as that text, so the save refuses
  // it as unknown, or the reference points at nothing.
  it('takes a ref by its bundle id and stores the entry it names', async () => {
    const s = await setup()
    await patchSchema(s, (schema) => {
      ;(schema.bricks.notices!.fields as Record<string, unknown>).related = { type: 'ref', label: 'Gericht', to: 'menu', optional: true }
    })
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_write', { brick: 'notices', entry: 'notices/heute-sind-wir-ausgebucht', fields: { related: ID['menu-saibling'] }, publish: true })
    expect(done.isError).toBe(false)
    expect((await entryRow(s, s.entries['notice-ausgebucht']!))!.data.related).toBe(s.entries['menu-saibling'])
  })

  // Wrong behaviour caught (R3): the door takes the Convex id of a named entry (an assistant never sees one) and stores
  // it, or passes an unknown id on for the save to refuse in other words.
  it.each([
    ['the Convex id of a named entry', (s: Setup) => s.entries['menu-saibling']!],
    ['an unknown id', () => 'menu/gibt-es-nicht'],
    ['an entry of another brick', () => ID.weinabend],
  ])('refuses %s in a ref field with the sentence for an unknown entry', async (_case, idOf) => {
    const s = await setup()
    await patchSchema(s, (schema) => {
      ;(schema.bricks.notices!.fields as Record<string, unknown>).related = { type: 'ref', label: 'Gericht', to: 'menu', optional: true }
    })
    const id = idOf(s)
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_write', { brick: 'notices', entry: 'notices/heute-sind-wir-ausgebucht', fields: { related: id } })
    expect(done).toMatchObject({ isError: true, text: `No entry \`${id}\`. The id of a draft follows its title until it is first published; search for it.` })
    expect((await entryRow(s, s.entries['notice-ausgebucht']!))!.data.related).toBeUndefined()
  })

  // Wrong behaviour caught (D116): an assistant creates or changes a half-filled draft and tells the person it is done,
  // because the answer does not say what the draft still lacks before it can go online.
  it('a draft created or written with a field missing: the answer names the field', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const lacks = 'Before it can go online, these fields still need a value or a fix: description.'
    const made = await call(s, key, 'ginko_draft', { brick: 'events', fields: { title: 'Erntedank', when: { from: '2026-11-20', to: '2026-11-20' } } })
    expect(made.text).toContain(lacks)
    const written = await call(s, key, 'ginko_write', { brick: 'events', entry: made.data.entry, fields: { title: 'Erntedankfest' } })
    expect(written.text).toContain(lacks)
    const created = await call(s, key, 'ginko_create', { brick: 'events', fields: { title: 'Herbst', when: { from: '2026-11-21', to: '2026-11-21' } } })
    expect(created.text).toContain(lacks)
    const filled = await call(s, key, 'ginko_write', { brick: 'events', entry: made.data.entry, fields: { description: 'Mit Musik.' } })
    expect(filled.text).not.toContain('Before it can go online')
  })

  it('ginko_file_usage names the entry that shows the image', async () => {
    const s = await setup()
    const file = await upload(s, { type: 'image/jpeg', content: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), name: 'foto.jpg', ready: false })
    await s.t.run(async (ctx) => ctx.db.patch(file, { status: 'ready', processedId: (await ctx.db.get(file))!.storageId }))
    const created = await s.as.owner.mutation(api.entries.create, {
      site: 'restaurant', opId: opId(), publish: {}, brick: 'events',
      data: { title: { de: 'Weinabend' }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de: 'hi' }, image: { file, alt: { de: 'Wein' } } },
    }) as { entry: Id<'entries'> }
    const usage = await call(s, await keyOf(s, 'owner'), 'ginko_file_usage', { file })
    expect(usage.isError).toBe(false)
    expect(usage.data.usedIn).toEqual([{ entry: await bundleId(s, created.entry), brick: 'events', label: 'Weinabend', paths: ['image'], missingAlt: true }])
  })

  it('ginko_check_links reports a broken internal link and an unsafe one, with entry and field', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const legal = s.entries.legal!
    expect((await call(s, key, 'ginko_check_links')).data).toEqual([])
    await saveOwner(s, legal, { imprint: { de: 'Siehe [Karte](/gibt-es-nicht) und [Start](/).' } }, 1)
    await s.t.run(async (ctx) => {
      const row = (await ctx.db.get(legal))!
      await ctx.db.patch(legal, { data: { ...row.data, privacy: { de: '[Böse](javascript:void)' } } })
    })
    const links = (await call(s, key, 'ginko_check_links', { brick: 'legal' })).data
    expect(links).toMatchObject([
      { entry: 'legal', brick: 'legal', field: 'imprint', link: '/gibt-es-nicht', severity: 'error' },
      { entry: 'legal', brick: 'legal', field: 'privacy', link: 'javascript:void', severity: 'error' },
    ])
    expect((await call(s, key, 'ginko_check_links', { brick: 'menu' })).data).toEqual([])
  })

  // Wrong behaviour caught: an issue names the first entry of its brick instead of the one that holds the link (D1:
  // the bundle names entries by `<brick>/<name>`, which is no Convex id).
  it('ginko_check_links names the collection entry that holds the broken link, not the first of its brick', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const second = s.entries.martinigans!
    await s.t.run(async (ctx) => {
      const site = (await ctx.db.get(s.site))!
      const schema = site.schema as Schema
      const story = schema.bricks.legal!.fields.imprint!
      await ctx.db.patch(s.site, { schema: { ...schema, bricks: { ...schema.bricks, events: { ...schema.bricks.events!, fields: { ...schema.bricks.events!.fields, story } } } } })
      const row = (await ctx.db.get(second))!
      await ctx.db.patch(second, { data: { ...row.data, story: { de: 'Siehe [Anfahrt](/gibt-es-nicht).' } } })
    })
    const links = (await call(s, key, 'ginko_check_links', { brick: 'events' })).data
    expect(links).toMatchObject([{ entry: ID.martinigans, brick: 'events', field: 'story', link: '/gibt-es-nicht', severity: 'error' }])
  })

  it('with review on, ginko_revert becomes a proposal and the overview says so', async () => {
    const s = await setup()
    const entry = s.entries['menu-schnitzel']!
    const first = await saveOwner(s, entry, { price: { amount: 2300 } }, 1)
    await saveOwner(s, entry, { price: { amount: 2500 } }, first.rev)
    const key = await keyOf(s, 'owner', true)
    expect((await call(s, key, 'ginko_overview')).data.hint).toBe('Changes made with this key wait for approval.')

    // Wrong behaviour caught: the agent saw the old values but not what ginko_revert would change, as the Studio does.
    const version = await call(s, key, 'ginko_version_at', { entry: ID['menu-schnitzel'], change: first.change })
    expect(version.data).toMatchObject({ fields: ['price'], data: { price: { amount: 2300 } }, diff: [{ field: 'price', before: { amount: 2500 }, after: { amount: 2300 } }] })
    const done = await call(s, key, 'ginko_revert', { entry: ID['menu-schnitzel'], change: first.change })
    expect(done).toMatchObject({ isError: false, text: expect.stringMatching(/^Proposed, waiting for approval\. To take it back: ginko_undo with proposal /) })
    expect((await entryRow(s, entry))!.data.price).toEqual({ amount: 2500 })
  })

  // Wrong behaviour caught: the agent's preview (ginko_version_at) and its revert disagreed, so a staff key wrote
  // other fields than it showed.
  it('a staff key\'s revert writes exactly the fields of its preview', async () => {
    vi.setSystemTime(new Date('2026-10-16T08:00:00Z'))
    const s = await setup()
    const dish = s.entries['menu-saibling']!
    const first = await s.as.owner.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), entry: dish, baseRev: 1, fields: { description: { de: 'Alt' }, price: { amount: 1400 } } }) as { change: Id<'changes'>; rev: number }
    vi.setSystemTime(new Date('2026-10-17T06:00:00Z'))
    await s.as.owner.mutation(api.entries.save, { publish: true, site: 'restaurant', opId: opId(), entry: dish, baseRev: first.rev, fields: { description: { de: 'Neu' }, price: { amount: 1500 } } })
    const cook = await keyOf(s, 'cook')
    const diff = (await call(s, cook, 'ginko_version_at', { entry: ID['menu-saibling'], change: first.change })).data.diff as { field: string }[]
    expect(diff.map((d) => d.field).sort()).toEqual(['description', 'price'])
    expect((await call(s, cook, 'ginko_revert', { entry: ID['menu-saibling'], change: first.change })).isError).toBe(false)
    const data = (await entryRow(s, dish))!.data
    expect([(data.description as { de: string }).de, data.price]).toEqual(['Alt', { amount: 1400 }])
  })

  it('with review on, ginko_undo cannot take back a live save past the review', async () => {
    const s = await setup()
    const entry = s.entries['menu-schnitzel']!
    const saved = await saveOwner(s, entry, { price: { amount: 2500 } }, 1)
    const undone = await call(s, await keyOf(s, 'owner', true), 'ginko_undo', { change: saved.change })
    expect(undone).toMatchObject({ isError: true, text: expect.stringContaining('ginko_revert') })
    expect((await entryRow(s, entry))!.data.price).toEqual({ amount: 2500 })
  })

  // Wrong behaviour caught: the second call withdrew the first proposal, because both went through "Gericht
  // bearbeiten"; the price proposal was gone and nobody was told. A later call on the same field still replaces it.
  it('with review on, two edits of one dish with different fields both wait; the same field again replaces its proposal', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner', true)
    const entry = s.entries['menu-saibling']!
    const statuses = async () => (await s.t.run((ctx) => ctx.db.query('proposals').collect())).map((p) => p.status)
    await call(s, key, 'task_menu_edit', { publish: true, entry: ID['menu-saibling'], price: 25 })
    await call(s, key, 'task_menu_edit', { publish: true, entry: ID['menu-saibling'], description: 'Mit Erdäpfeln' })
    expect(await statuses()).toEqual(['open', 'open'])
    await call(s, key, 'task_menu_edit', { publish: true, entry: ID['menu-saibling'], description: 'Mit Petersilerdäpfeln' })
    expect(await statuses()).toEqual(['open', 'withdrawn', 'open'])
  })

  it('ginko_proposals lists only the caller\'s own proposals, even for an owner who could see all', async () => {
    const s = await setup()
    const [owner, cook] = [await keyOf(s, 'owner'), await keyOf(s, 'cook')]
    await call(s, owner, 'task_menu_price', { publish: true, entry: ID['menu-schnitzel'], price: 25, propose: true })
    await call(s, cook, 'task_menu_price', { publish: true, entry: ID['menu-saibling'], price: 30, propose: true })
    const mine = await call(s, owner, 'ginko_proposals')
    expect(mine.data).toMatchObject([{ status: 'open', brick: 'menu', entry: ID['menu-schnitzel'], via: 'agent' }])
    expect(mine.text).toBe('1 proposals wait for approval.')
    expect((await call(s, cook, 'ginko_proposals', { status: 'open' })).data).toMatchObject([{ entry: ID['menu-saibling'] }])
    expect((await call(s, owner, 'ginko_proposals', { status: 'applied' })).data).toEqual([])
  })

  // Wrong behaviour caught (S3, item 16): the overview says nothing of what waits, so an assistant tells the person all
  // is done while requests wait for a yes; staff are counted others' requests they cannot see; or a site with many
  // requests reads them all.
  it('ginko_overview counts what waits: own requests for staff, every open one for an owner, unpublished changes, and stops at 50', async () => {
    const s = await setup()
    const [owner, cook] = [await keyOf(s, 'owner'), await keyOf(s, 'cook')]
    await call(s, owner, 'task_menu_price', { publish: true, entry: ID['menu-schnitzel'], price: 25, propose: true })
    await call(s, cook, 'task_menu_price', { publish: true, entry: ID['menu-saibling'], price: 30, propose: true })
    await call(s, owner, 'task_menu_price', { entry: ID['menu-saibling'], price: 31 })
    expect((await call(s, cook, 'ginko_overview')).data.waiting).toEqual({ requests: 1, unpublished: 1 })
    expect((await call(s, owner, 'ginko_overview')).data.waiting).toEqual({ requests: 2, unpublished: 1 })

    await s.t.run(async (ctx) => {
      const p = (await ctx.db.query('proposals').first())!
      for (let i = 0; i < 50; i++) { const { _id, _creationTime, ...row } = p; await ctx.db.insert('proposals', row) }
    })
    expect((await call(s, owner, 'ginko_overview')).data.waiting).toEqual({ requests: 50, unpublished: 1, more: ['requests'] })
  })

  // Wrong behaviour caught (S3, item e): the tool text names a state ("scheduled") that its input and its check refuse,
  // so an assistant that follows the text gets an error.
  it('ginko_proposals takes every state its text names, and its input offers the same list', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const tool = (await rpc(s, key, 'tools/list')).body.result.tools.find((t: { name: string }) => t.name === 'ginko_proposals')
    const named = /\(([^)]+)\)/.exec(tool.description)![1]!.split(', ')
    expect(tool.inputSchema.properties.status.enum).toEqual(named)
    for (const status of named) expect((await call(s, key, 'ginko_proposals', { status })).isError).toBe(false)
    expect(await call(s, key, 'ginko_proposals', { status: 'scheduled' })).toMatchObject({ isError: true })
  })
})

describe('agent door: builder tools (owners and admins)', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const schnitzel = (s: Setup) => entryRow(s, s.entries['menu-schnitzel']!)

  it('lists the builder tools for an owner and none for staff, whose call is refused', async () => {
    const s = await setup()
    const builder = ['ginko_schema', 'ginko_write', 'ginko_create', 'ginko_import', 'ginko_upload']
    expect(await names(s, await keyOf(s, 'owner'))).toEqual(expect.arrayContaining(builder))
    const cook = await keyOf(s, 'cook')
    expect((await names(s, cook)).filter((n) => builder.includes(n))).toEqual([])
    const refused = await call(s, cook, 'ginko_write', { publish: true, brick: 'menu', entry: ID['menu-schnitzel'], fields: { description: 'x' } })
    expect(refused).toMatchObject({ isError: true, text: 'The tool “ginko_write” does not exist or is not one of your tasks.' })
    expect((await call(s, cook, 'ginko_schema')).isError).toBe(true)
  })

  it('ginko_schema describes every field in the form ginko_write takes', async () => {
    const s = await setup()
    const [menu] = (await call(s, await keyOf(s, 'owner'), 'ginko_schema', { brick: 'menu' })).data
    expect(menu).toMatchObject({ brick: 'menu', kind: 'collection' })
    expect(menu.input.properties.price.type).toBe('number')
    expect(menu.input.properties.name.type).toBe('string')
    expect(menu.input.required).toContain('name')
  })

  // Wrong behaviour caught: an owner's assistant could only change the fields some task happens to cover.
  it('ginko_write changes any field in euros and names the entry in the Studio', async () => {
    const s = await setup()
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_write', { brick: 'menu', entry: ID['menu-schnitzel'], fields: { price: 21.5, description: 'Mit Preiselbeeren' }, publish: true })
    expect(done.isError).toBe(false)
    expect((await schnitzel(s))!.data).toMatchObject({ price: { amount: 2150 }, description: { de: 'Mit Preiselbeeren' } })
    expect(done.text).toContain('To undo: ginko_undo with change')
    if (process.env.SITE_URL) expect(done.data.studio).toBe(`${process.env.SITE_URL.replace(/\/$/, '')}/s/restaurant/all/menu/${s.entries['menu-schnitzel']}`)
  })

  // Wrong behaviour caught: the assistant guesses field names ("preis") and retries the same wrong call.
  it.each([
    ['ginko_write', { brick: 'menu', entry: 'x', fields: { preis: 3 } }, '“preis” is not a field of “menu”. Did you mean “price”?'],
    ['ginko_write', { brick: 'menu', entry: 'x', fields: { descripton: 'x' } }, '“descripton” is not a field of “menu”. Did you mean “description”?'],
    ['ginko_create', { brick: 'notice', fields: { text: 'x' } }, 'There is no brick “notice”. Did you mean “notices”?'],
    ['ginko_create', { brick: 'menu', fields: { zzz: 1 } }, '“zzz” is not a field of “menu”. The fields are listed in ginko_schema.'],
    // Inside a row too: the row's unknown name was dropped and the save reported success.
    ['ginko_write', { brick: 'lunch', fields: { days: { mo: { gericht: 'Suppe' } } } }, '“days.mo.gericht” is not a field of “lunch”. Did you mean “dish”?'],
    ['ginko_write', { brick: 'hours', fields: { exceptions: [{ grund: 'Urlaub' }] } }, '“exceptions[0].grund” is not a field of “hours”. Did you mean “reason”?'],
  ])('%s %j names the closest key', async (tool, args, text) => {
    const s = await setup()
    expect(await call(s, await keyOf(s, 'owner'), tool, args)).toMatchObject({ isError: true, text })
  })

  it('ginko_create with publish makes a live entry', async () => {
    const s = await setup()
    const before = await notices(s)
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_create', { brick: 'notices', fields: { text: 'Neue Karte ab Montag', until: '2099-01-01' }, publish: true })
    expect(done.isError).toBe(false)
    const after = await notices(s)
    expect(after).toHaveLength(before.length + 1)
    expect(after).toContain('Neue Karte ab Montag')
  })

  // Wrong behaviour caught: half an import saved (item 1 fails after item 0 was written), or a dry run that writes.
  it('ginko_import checks with dry_run, saves all or nothing, and names the failing item', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const before = { notices: await notices(s), schnitzel: (await schnitzel(s))!.data }
    const items = [
      { brick: 'menu', entry: ID['menu-schnitzel'], fields: { description: 'Neu' }, publish: true },
      { brick: 'notices', fields: { text: 'Ruhetag am Montag', until: '2099-01-01' }, publish: true },
    ]
    const dry = await call(s, key, 'ginko_import', { items, dry_run: true })
    expect(dry).toMatchObject({ isError: false, text: 'Dry run: all 2 items would be saved. Nothing was saved.' })
    expect(dry.data.map((r: { op: string }) => r.op)).toEqual(['write', 'create'])
    expect({ notices: await notices(s), schnitzel: (await schnitzel(s))!.data }).toEqual(before)

    const broken = await call(s, key, 'ginko_import', { items: [items[0], { brick: 'notices', fields: { txt: 'x' } }] })
    expect(broken).toMatchObject({ isError: true, text: 'items[1]: “txt” is not a field of “notices”. Did you mean “text”? Nothing of this import was saved.' })
    expect((await schnitzel(s))!.data).toEqual(before.schnitzel)

    const saved = await call(s, key, 'ginko_import', { items })
    expect(saved).toMatchObject({ isError: false, text: 'Saved 2 items (1 new, 1 changed). Each one is in ginko_history and can be undone there.' })
    // The main text changes; the English one stays and counts as outdated, as after a save in the Studio.
    expect((await schnitzel(s))!.data.description).toMatchObject({ de: 'Neu' })
    expect(await notices(s)).toContain('Ruhetag am Montag')
  })

  // Wrong behaviour caught: every item of one import counted from the site as it was before the import, so contentRev
  // rose once for three changes (a cache keyed on it misses two) and the stored size drifted from the entries.
  it('ginko_import counts each item from the site the item before left', async () => {
    const s = await setup()
    const site = () => s.t.run(async (ctx) => (await ctx.db.get(s.site))!)
    const before = await site()
    const saved = await call(s, await keyOf(s, 'owner'), 'ginko_import', { items: [
      { brick: 'notices', fields: { text: 'Eins', until: '2099-01-01' }, publish: true },
      { brick: 'notices', fields: { text: 'Zwei', until: '2099-01-01' }, publish: true },
      { brick: 'menu', entry: ID['menu-schnitzel'], fields: { description: 'Neu' }, publish: true },
    ] })
    expect(saved.isError).toBe(false)
    const after = await site()
    const entries = await s.t.run(async (ctx) => (await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site)).collect()).filter((e) => e.deletedAt === undefined))
    expect({ contentRev: after.contentRev, entryCount: after.entryCount, bytes: after.bytes }).toEqual({ contentRev: before.contentRev + 3, entryCount: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0) })
  })

  // Wrong behaviour caught: with review on, the import said "Saved" while nothing was on the website yet.
  it('ginko_import with review on says the items wait for approval, in the dry run too', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner', true)
    const items = [{ brick: 'menu', entry: ID['menu-schnitzel'], fields: { description: 'Neu' }, publish: true }, { brick: 'notices', fields: { text: 'Ruhetag', until: '2099-01-01' }, publish: true }]
    expect((await call(s, key, 'ginko_import', { items, dry_run: true })).text).toBe('Dry run: all 2 items would become proposals that wait for approval. Nothing was saved.')
    const done = await call(s, key, 'ginko_import', { items })
    expect(done.text).toBe('2 items became proposals that wait for approval; nothing of them is on the website yet (ginko_proposals lists them).')
    expect(await notices(s)).not.toContain('Ruhetag')
  })

  it('ginko_upload without url hands out a one-time address that takes a file once', async () => {
    const s = await setup()
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_upload', { name: 'karte.pdf' })
    expect(done.isError).toBe(false)
    const path = (done.data.upload_url as string).slice((done.data.upload_url as string).indexOf('/upload?'))
    const post = () => s.t.fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: '%PDF-1.4 karte' })
    const first = await post()
    expect(first.status).toBe(200)
    expect((await post()).status).toBe(403)
  })

  it('ginko_upload with url stores a public image and refuses an internal address before fetching', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const fetchMock = vi.fn(async () => new Response(png, { headers: { 'content-type': 'image/png' } }))
    vi.stubGlobal('fetch', fetchMock)
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const done = await call(s, key, 'ginko_upload', { url: 'https://images.example.com/team/foto.png' })
    expect(done).toMatchObject({ isError: false, data: { name: 'foto.png', image_field: { alt: '' } } })
    expect(await s.t.run((ctx) => ctx.db.get(done.data.file as Id<'uploads'>))).toMatchObject({ name: 'foto.png', mime: 'image/png', uploader: 'u-wirtin' })

    fetchMock.mockClear()
    const internalAddress = await call(s, key, 'ginko_upload', { url: 'https://169.254.169.254/latest/meta-data' })
    expect(internalAddress).toMatchObject({ isError: true, text: 'Only public https addresses can be fetched.' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // Wrong behaviour caught: a file host that answers application/octet-stream was refused, and a failed fetch cost a
  // ticket of the person's upload quota or ended in a generic error.
  it('ginko_upload takes the type from the name for a generic answer and counts nothing for a failed fetch', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const fetchMock = vi.fn(async () => new Response(png, { headers: { 'content-type': 'application/octet-stream' } }))
    vi.stubGlobal('fetch', fetchMock)
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const done = await call(s, key, 'ginko_upload', { url: 'https://files.example.com/download?id=7', name: 'fotos/team.png' })
    expect(done).toMatchObject({ isError: false, data: { name: 'team.png' } })
    expect(await s.t.run((ctx) => ctx.db.get(done.data.file as Id<'uploads'>))).toMatchObject({ mime: 'image/png' })

    const counted = async () => (await s.t.run((ctx) => ctx.db.query('rateWindows').collect())).filter((r) => r.kind === 'upload').reduce((sum, r) => sum + r.count, 0)
    const before = await counted()
    expect(before).toBe(1)
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    const failed = await call(s, key, 'ginko_upload', { url: 'https://files.example.com/gone.png' })
    expect(failed).toMatchObject({ isError: true })
    expect(failed.text).toContain('network error')
    expect(await counted()).toBe(before)
  })

  // Wrong behaviour caught: a file name with a quote ended the shell word of the curl line the assistant runs.
  it('ginko_upload without url quotes the local path for the shell and stores only the file name', async () => {
    const s = await setup()
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_upload', { name: "Bilder/Romi's Praxis.jpg" })
    expect(done.data.curl).toContain("--data-binary @'Bilder/Romi'\\''s Praxis.jpg'")
    expect(done.data.curl).toContain("-H 'Content-Type: image/jpeg'")
    expect(done.data.upload_url).toContain(`name=${encodeURIComponent("Romi's Praxis.jpg")}`)
  })

  // Wrong behaviour caught: a body without Content-Length was read whole into memory, however large.
  it('ginko_upload stops reading a streamed image at the size limit and stores nothing', async () => {
    const chunk = new Uint8Array(1024 * 1024)
    chunk.set([0x89, 0x50, 0x4e, 0x47])
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({ pull(controller) { sent++; controller.enqueue(chunk) } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(endless, { headers: { 'content-type': 'image/png' } })))
    const s = await setup()
    const done = await call(s, await keyOf(s, 'owner'), 'ginko_upload', { url: 'https://images.example.com/huge.png' })
    expect(done.isError).toBe(true)
    expect(done.text).toContain('too large')
    expect(sent).toBeLessThan(100)
    expect(await s.t.run((ctx) => ctx.db.query('uploads').collect())).toHaveLength(0)
  })
})

describe('agent door: facts', () => {
  const PHONE = 'Telefon: +43 662 000 000'
  /** withFacts, with the imprint a `page` text: only such a text can quote a fact. */
  const note = (where: string) => `Note: these texts copy values the site keeps as facts: “+43 662 000 000” in ${where} → :fact{name="contact.phone"}. Quote the fact instead, so the text stays right when the value changes.`

  // Wrong behaviour caught: the assistant did not know which values the site keeps as facts, so it typed them into texts.
  it('ginko_overview lists every fact with its quote and what the website shows, for any member', async () => {
    const s = await setup()
    await withFacts(s)
    expect((await call(s, await keyOf(s, 'cook'), 'ginko_overview')).data.facts).toEqual([
      { quote: ':fact{name="contact.phone"}', label: 'Telefon', shows: '+43 662 000 000' },
      { quote: ':fact{name="contact.email"}', label: 'E-Mail', shows: 'office@gasthaus-linde.example' },
    ])
  })

  // Wrong behaviour caught: a text written through the door kept a copy of the phone number, which went stale on the next change.
  it('a write that copies a fact value says which fact to quote; a quote gets no note', async () => {
    const s = await setup()
    await withFacts(s)
    const key = await keyOf(s, 'owner')
    // A `basic` text cannot hold a fact, so the assistant is not told to quote one there.
    expect((await call(s, key, 'ginko_write', { publish: true, brick: 'legal', fields: { privacy: PHONE } })).text).not.toContain('Note:')
    const copied = await call(s, key, 'ginko_write', { publish: true, brick: 'legal', fields: { imprint: PHONE } })
    expect(copied.isError).toBe(false)
    expect(copied.text).toContain(note('imprint'))
    // A quote, or the value shown as code, is no copy.
    const quoted = await call(s, key, 'ginko_write', { publish: true, brick: 'legal', fields: { imprint: 'Telefon: :fact{name="contact.phone"}, als Text `+43 662 000 000`' } })
    expect(quoted.text).not.toContain('Note:')
  })

  it('ginko_import names the item that copies a fact value, in the dry run too', async () => {
    const s = await setup()
    await withFacts(s)
    const key = await keyOf(s, 'owner')
    const items = [{ brick: 'notices', fields: { text: 'Ruhetag', until: '2099-01-01' }, publish: true }, { brick: 'legal', fields: { imprint: PHONE }, publish: true }]
    expect((await call(s, key, 'ginko_import', { items, dry_run: true })).text).toBe(`Dry run: all 2 items would be saved. Nothing was saved. ${note('items[1] imprint')}`)
    expect((await call(s, key, 'ginko_import', { items })).text).toContain(note('items[1] imprint'))
  })
})

describe('suggest', () => {
  const fields = [{ key: 'price', label: 'Preis pro Sitzung' }, { key: 'nextPrice', label: 'Neuer Preis' }, { key: 'validUntil', label: 'Preis gültig bis' }, { key: 'minutes', label: 'Dauer einer Sitzung' }]
  // Wrong behaviour caught: several labels contain the word, so the assistant got no hint, or a single wrong one (found on rolfing).
  it.each([
    ['preis', ['price', 'validUntil', 'nextPrice']],
    ['Minutes', ['minutes']],
    ['dauer', ['minutes']],
    ['nextprise', ['nextPrice']],
    ['xyz', []],
  ])('%s → %j', (word, keys) => {
    expect(suggest(word, fields)).toEqual(keys)
  })
})

describe('agent door: local:dev key', () => {
  afterEach(() => vi.unstubAllEnvs())
  const key = 'ginko_agent_' + 'a'.repeat(32)
  const hash = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('')

  // Wrong behaviour caught: the .mcp.json key that local:dev writes is refused, or a deployment that is not local hands out keys.
  it('registers the key of .mcp.json for the local admin once, and only on a local backend', async () => {
    const s = await setup()
    const args = { site: 'restaurant', email: 'Admin@example.com', hash: await hash(key) }
    expect(await errorOf(s.t.mutation(internal.agent.devKey, args))).toMatchObject({ code: 'FORBIDDEN' })
    vi.stubEnv('GINKO_LOCAL', '1')
    expect(await s.t.mutation(internal.agent.devKey, { ...args, email: 'nobody@example.com' })).toEqual({ ok: false, reason: 'signin' })
    expect(await s.t.mutation(internal.agent.devKey, args)).toEqual({ ok: true })
    expect(await s.t.mutation(internal.agent.devKey, args)).toEqual({ ok: true })
    expect((await call(s, key, 'ginko_overview')).data).toMatchObject({ site: 'restaurant', role: 'admin' })
    expect(await s.t.run((ctx) => ctx.db.query('agentKeys').collect())).toHaveLength(1)

    // Wrong behaviour caught: local:dev brought a revoked key back to life by deleting and inserting it again.
    await s.t.run(async (ctx) => { for (const row of await ctx.db.query('agentKeys').collect()) await ctx.db.patch(row._id, { revokedAt: 1 }) })
    expect(await s.t.mutation(internal.agent.devKey, args)).toEqual({ ok: false, reason: 'taken' })
    expect(await s.t.run((ctx) => ctx.db.query('agentKeys').collect())).toMatchObject([{ revokedAt: 1 }])
  })
})

describe('agent door: English for the model', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('ginko_history words a row with msg in English and keeps the German sentence of a row from before msg', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    await call(s, key, 'task_menu_price', { publish: true, entry: ID['menu-schnitzel'], price: 19.9 })
    await call(s, key, 'task_menu_price', { publish: true, entry: ID['menu-schnitzel'], price: 20.5 })
    const [newest, older] = (await call(s, key, 'ginko_history', { limit: 2 })).data as { change: string; sentence: string }[]
    expect(newest!.sentence).toBe('Price changed in “Wiener Schnitzel vom Kalb”')
    // A legacy row has the German sentence only; the model gets it as it is.
    await s.t.run((ctx) => ctx.db.patch(older!.change as Id<'changes'>, { msg: undefined, sentence: 'Preis von „Wiener Schnitzel vom Kalb“ geändert' }))
    const history = (await call(s, key, 'ginko_history', { limit: 2 })).data as { sentence: string }[]
    expect(history.map((h) => h.sentence)).toEqual(['Price changed in “Wiener Schnitzel vom Kalb”', 'Preis von „Wiener Schnitzel vom Kalb“ geändert'])
  })

  it('the digest mail lists a proposal in the language of its recipient', async () => {
    vi.stubEnv('GINKO_MAIL', 'outbox')
    vi.stubEnv('SITE_URL', 'https://ginko.test')
    const s = await setup()
    await s.t.run((ctx) => ctx.db.insert('userSettings', { user: 'u-wirtin', remindByMail: false, locale: 'en' }))
    await call(s, await keyOf(s, 'owner'), 'task_menu_price', { entry: ID['menu-schnitzel'], price: 25, propose: true, publish: true })
    await s.t.mutation(internal.proposals.sendDigest, { site: s.site })
    const [mail] = await s.t.run((ctx) => ctx.db.query('outbox').collect())
    expect(mail!.text).toContain('Price changed in “Wiener Schnitzel vom Kalb”')
    expect(mail!.text).not.toContain('geändert')
  })
})

describe('sites.create: site settings', () => {
  const create = (s: Setup, args: Record<string, unknown>) => s.as.admin.mutation(api.sites.create, { slug: 'neue-seite', name: 'Neue Seite', url: 'https://neu.example', ...args })
  const code = async (call: Promise<unknown>) => ((await call.catch((e: { data?: { code?: string } }) => e)) as { data?: { code?: string } }).data?.code

  it('refuses an invalid currency, language or time zone and creates nothing', async () => {
    const s = await setup()
    expect(await code(create(s, { currency: 'EURO' }))).toBe('INVALID')
    expect(await code(create(s, { locales: ['de', 'DE'] }))).toBe('INVALID')
    expect(await code(create(s, { timeZone: 'Mars/Olympus' }))).toBe('INVALID')
    expect(await s.t.run((ctx) => ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', 'neue-seite')).unique())).toBeNull()
  })

  it('takes timeZone, locales and currency, and keeps the defaults without them', async () => {
    const s = await setup()
    await create(s, { slug: 'schweiz', timeZone: 'Europe/Zurich', locales: ['en', 'de'], currency: 'CHF' })
    await create(s, { slug: 'standard' })
    const schemaOf = async (slug: string) => (await s.t.run((ctx) => ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', slug)).unique()))!.schema as Schema
    expect(await schemaOf('schweiz')).toMatchObject({ timeZone: 'Europe/Zurich', locales: ['en', 'de'], currency: 'CHF' })
    expect(await schemaOf('standard')).toMatchObject({ timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR' })
  })
})

// A task with an end (`when.until`) lies over the entry for its days only (round L1); through the door it goes through
// the same save as the Studio's sheet, with both days, or with today for a today-only task (S3 b).
describe('a task with an end through the door', () => {
  async function withTaskWithEnd() {
    const s = await setup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      ;(schema.bricks.menu!.tasks as unknown[]).push(
        { id: 'offer', label: 'Aktionspreis', kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask', until: 'ask' } },
        { id: 'offToday', label: 'Heute nicht auf der Karte', kind: 'edit', pick: true, fields: [], when: { from: '@today', until: '@today' }, set: { onMenu: false } },
      )
      await ctx.db.patch(s.site, { schema })
    })
    return s
  }

  const datedOf = (s: Setup, entry: Id<'entries'>) => s.t.run((ctx) => ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).collect())

  // Wrong behaviour caught: the door writes the offer's price into the entry for good, or takes one day without the
  // other, so the offer never ends.
  it('takes both days, refuses one alone, and leaves the entry\'s own values as they are', async () => {
    const s = await withTaskWithEnd()
    const key = await keyOf(s, 'owner')
    const entry = s.entries['menu-saibling']!
    const before = (await entryRow(s, entry))!.data
    const alone = await call(s, key, 'task_menu_offer', { entry: ID['menu-saibling'], price: 9.9, from: '2026-10-10' })
    expect(alone).toMatchObject({ isError: true, text: expect.stringContaining('Give the first and the last day.') })
    expect(await datedOf(s, entry)).toEqual([])

    const done = await call(s, key, 'task_menu_offer', { entry: ID['menu-saibling'], price: 9.9, from: '2026-10-10', until: '2026-10-10' })
    expect(done.isError).toBe(false)
    expect(done.text).toContain('on 2026-10-10. After that the entry has its normal values again.')
    expect((await datedOf(s, entry)).map((r) => [r.from, r.until, Object.keys(r.fields as object)])).toEqual([['2026-10-10', '2026-10-10', ['price']]])
    expect((await entryRow(s, entry))!.data).toEqual(before)
  })

  // Wrong behaviour caught: the today-only press needs a day from the assistant, which could pick another one, or it
  // fails because the task asks no field (it only sets `onMenu: false`).
  it('a today-only task takes no day: the door gives today, and the answer says it holds now', async () => {
    const s = await withTaskWithEnd()
    const entry = s.entries['menu-saibling']!
    const done = await call(s, await keyOf(s, 'owner'), 'task_menu_offToday', { entry: ID['menu-saibling'] })
    expect(done.isError).toBe(false)
    expect(done.text).toContain('on 2026-10-08. Live on the website in about a minute.')
    expect((await datedOf(s, entry)).map((r) => [r.from, r.until, r.fields])).toEqual([['2026-10-08', '2026-10-08', { onMenu: false }]])
  })
})

// A period task (`repeats`) through the door: the same press as the Studio's sheet; the assistant names the week by a
// day inside it (S3 b).
describe('a period task through the door', () => {
  // Wrong behaviour caught: the door writes the week of today (or of the day given) when the task writes another one,
  // or does not say which week it wrote.
  it('writes the week of the day it is given, names that week, and refuses a day outside it', async () => {
    const s = await setup()
    const key = await keyOf(s, 'owner')
    const week = s.entries['week-2026-10-12']!
    const before = (await entryRow(s, week))!
    const outside = await call(s, key, 'task_lunch_nextWeek', { day: '2026-10-20', note: 'Mit Suppe' })
    expect(outside).toMatchObject({ isError: true, text: expect.stringContaining('This task writes the week from') })
    expect((await entryRow(s, week))!.rev).toBe(before.rev)

    const done = await call(s, key, 'task_lunch_nextWeek', { day: '2026-10-14', note: 'Mit Suppe' })
    expect(done.isError).toBe(false)
    expect(done.text).toContain('the week from 2026-10-12 to 2026-10-18.')
    expect(done.data.period).toEqual({ from: '2026-10-12', until: '2026-10-18' })
    expect(((await entryRow(s, week))!.data as { note?: unknown }).note).toEqual({ de: 'Mit Suppe' })
  })
})
