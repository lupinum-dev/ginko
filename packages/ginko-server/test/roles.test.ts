// Roles on the server (checkpoint 4 slice 2, D145): what a person may do and what waits for a yes comes from their
// role in the site file, computed from the current model at each call. The state table of the slice paper, on the
// restaurant's own bricks: `menu` (a collection), `lunch` (a collection with `repeats`) and, for the tree, a `docs`
// collection added to the model as in the navigation tests.
import { collection, defineSite, f, runningPeriod, serializeSchema, todayIn, type Repeats, type Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { approveSeen, errorOf, giveRole, opId, people, setRoles, setup } from './setup'

/** Wednesday 25 November 2026, 11:00 in Vienna: no lunch week of the corpus is this week. */
const NOW = Date.parse('2026-11-25T10:00:00Z')
const SITE = { site: 'restaurant' } as const

type Setup = Awaited<ReturnType<typeof setup>>
type Who = 'owner' | 'cook'
type Outcome = 'direct' | 'request' | 'refused' | 'refused, says why'

/** What a call did: wrote, made a request, or was refused (with the sentence "propose it again" as "says why"). */
async function outcome(call: Promise<unknown>): Promise<Outcome> {
  try {
    const result = await call
    return (result as { status?: string } | null)?.status === 'open' ? 'request' : 'direct'
  } catch (error) {
    const data = (error as { data?: { code?: string; key?: string } }).data
    if (data?.code !== 'FORBIDDEN') throw error
    return data.key === 'errors.needsYesProposeAgain' ? 'refused, says why' : 'refused'
  }
}

const dish = { category: 'starters', name: { de: 'Neu' }, price: { amount: 900 }, allergens: ['A'], veg: 'none' }
/** A lunch week: one dish per workday. */
const week = Object.fromEntries(['mo', 'tu', 'we', 'th', 'fr'].map((day) => [day, { dish: { de: 'Gulasch' }, allergens: ['A'] }]))

const docsBrick = serializeSchema(defineSite({
  site: 'x', name: 'x', url: 'https://x.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: {},
  bricks: { docs: collection({ label: 'Doku', max: 100, order: 'manual', listing: { title: 'title' }, tree: { parent: 'parent' }, tasks: [{ id: 'edit', label: 'Seite ändern', kind: 'edit', fields: ['title'] }], fields: { title: f.text('Titel', { translate: false }), parent: f.ref('Übergeordnete Seite', { to: 'docs', optional: true }) } }) },
})).bricks.docs!

/**
 * One operation of the table: the role items its staff rows hold (`items`), what the owner prepares before (`prepare`)
 * and the call of the person (`run`).
 */
interface Operation {
  items: string[]
  prepare?: (s: Setup) => Promise<Record<string, Id<'entries'> | string>>
  run: (s: Setup, who: Who, ready: Record<string, Id<'entries'> | string>) => Promise<unknown>
}

const saibling = (s: Setup) => s.entries['menu-saibling']!
const frittaten = (s: Setup) => s.entries['menu-frittaten']!

const OPERATIONS: Record<string, Operation> = {
  'save live': {
    items: ['menu.price'],
    run: (s, who) => s.as[who].mutation(api.entries.save, { ...SITE, opId: opId(), task: 'menu.price', entry: saibling(s), baseRev: 1, fields: { price: { amount: 1450 } }, publish: true }),
  },
  'create live': {
    items: ['menu.add'],
    run: (s, who) => s.as[who].mutation(api.entries.create, { ...SITE, opId: opId(), task: 'menu.add', brick: 'menu', data: dish, publish: {} }),
  },
  publish: {
    items: ['menu.price'],
    prepare: async (s) => ({ draft: (await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'menu', data: dish })).entry as Id<'entries'> }),
    run: (s, who, ready) => s.as[who].mutation(api.entries.publish, { ...SITE, opId: opId(), task: 'menu.price', entry: ready.draft as Id<'entries'>, lifeRev: 1 }),
  },
  unpublish: {
    items: ['menu.price'],
    run: (s, who) => s.as[who].mutation(api.entries.unpublish, { ...SITE, opId: opId(), task: 'menu.price', entry: saibling(s), lifeRev: 1 }),
  },
  remove: {
    items: ['menu.remove'],
    run: (s, who) => s.as[who].mutation(api.entries.remove, { ...SITE, opId: opId(), task: 'menu.remove', entry: frittaten(s), lifeRev: 1 }),
  },
  'dated change': {
    items: ['menu.offer'],
    run: (s, who) => s.as[who].mutation(api.entries.save, { ...SITE, opId: opId(), task: 'menu.offer', entry: saibling(s), baseRev: 1, fields: { price: { amount: 990 } }, from: '2026-11-27', until: '2026-11-29' }),
  },
  'period press': {
    items: ['lunch.thisWeek'],
    run: async (s, who) => {
      const schema = (await s.t.run((ctx) => ctx.db.get(s.site)))!.schema as Schema
      const lunch = schema.bricks.lunch as { repeats: Repeats }
      const period = runningPeriod(lunch.repeats, schema.week, todayIn(schema.timeZone)).start
      return s.as[who].mutation(api.entries.savePeriod, { ...SITE, opId: opId(), task: 'lunch.thisWeek', period, fields: { days: week }, seen: null })
    },
  },
  undo: {
    items: ['menu.price'],
    prepare: async (s) => {
      await s.as.owner.mutation(api.entries.save, { ...SITE, opId: opId(), entry: saibling(s), baseRev: 1, fields: { price: { amount: 1500 } }, publish: true })
      const change = await s.t.run(async (ctx) => (await ctx.db.query('changes').collect()).find((c) => c.entry === saibling(s))!._id)
      return { change }
    },
    run: (s, who, ready) => s.as[who].mutation(api.entries.undo, { ...SITE, opId: opId(), task: 'menu.price', change: ready.change as string }),
  },
  restore: {
    items: ['menu.remove'],
    prepare: async (s) => {
      await s.as.owner.mutation(api.entries.remove, { ...SITE, opId: opId(), entry: frittaten(s), lifeRev: 1 })
      return {}
    },
    run: (s, who) => s.as[who].mutation(api.entries.restore, { ...SITE, opId: opId(), task: 'menu.remove', entry: frittaten(s), lifeRev: 2 }),
  },
  'move in the tree': {
    items: ['docs.edit'],
    prepare: async (s) => {
      await s.t.run(async (ctx) => {
        const schema = (await ctx.db.get(s.site))!.schema as Schema
        schema.bricks.docs = docsBrick
        await ctx.db.patch(s.site, { schema })
      })
      const intro = (await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'docs', data: { title: 'Einführung' }, publish: {} })).entry as Id<'entries'>
      const setup = (await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'docs', data: { title: 'Einrichten' }, publish: {} })).entry as Id<'entries'>
      return { intro, setup }
    },
    run: async (s, who, ready) => {
      const rev = (await s.t.run((ctx) => ctx.db.get(ready.setup as Id<'entries'>)))!.rev
      return s.as[who].mutation(api.navigation.move, { ...SITE, opId: opId(), entry: ready.setup as Id<'entries'>, baseRev: rev, place: { parent: ready.intro as Id<'entries'> } })
    },
  },
}

/** The people of the table: the owner, and the cook with a role that holds the operation's items in one way. */
const PERSONS = {
  owner: undefined,
  'role, task alone': (items: string[]) => ({ alone: items }),
  'role, task under withYes': (items: string[]) => ({ withYes: items }),
  'role without the task': () => ({ alone: ['notices.add'] }),
  'role key the model does not have': null,
  'the old value staff': 'staff',
} as const

type Person = keyof typeof PERSONS

const TABLE: Record<Person, Record<keyof typeof OPERATIONS, Outcome>> = {
  owner: { 'save live': 'direct', 'create live': 'direct', publish: 'direct', unpublish: 'direct', remove: 'direct', 'dated change': 'direct', 'period press': 'direct', undo: 'direct', restore: 'direct', 'move in the tree': 'direct' },
  'role, task alone': { 'save live': 'direct', 'create live': 'direct', publish: 'direct', unpublish: 'direct', remove: 'direct', 'dated change': 'direct', 'period press': 'direct', undo: 'direct', restore: 'direct', 'move in the tree': 'refused' },
  'role, task under withYes': { 'save live': 'request', 'create live': 'request', publish: 'request', unpublish: 'request', remove: 'request', 'dated change': 'request', 'period press': 'request', undo: 'refused, says why', restore: 'refused, says why', 'move in the tree': 'refused' },
  'role without the task': { 'save live': 'refused', 'create live': 'refused', publish: 'refused', unpublish: 'refused', remove: 'refused', 'dated change': 'refused', 'period press': 'refused', undo: 'refused', restore: 'refused', 'move in the tree': 'refused' },
  'role key the model does not have': { 'save live': 'refused', 'create live': 'refused', publish: 'refused', unpublish: 'refused', remove: 'refused', 'dated change': 'refused', 'period press': 'refused', undo: 'refused', restore: 'refused', 'move in the tree': 'refused' },
  'the old value staff': { 'save live': 'refused', 'create live': 'refused', publish: 'refused', unpublish: 'refused', remove: 'refused', 'dated change': 'refused', 'period press': 'refused', undo: 'refused', restore: 'refused', 'move in the tree': 'refused' },
}

async function rolesSetup() {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('GINKO_MAIL', 'outbox')
  vi.stubEnv('SITE_URL', 'https://ginko.test')
  return setup()
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

/** The cook with a role `r` that holds these items (or with a key the model has no role for). */
async function cookWith(s: Setup, role: { alone?: string[]; withYes?: string[] } | null) {
  if (role === null) return giveRole(s, people.cook, 'gone')
  await setRoles(s, { r: role })
  await giveRole(s, people.cook, 'r')
}

describe('the state table', () => {
  // Wrong behaviour caught: a role's task under `withYes` writes directly (or alone makes a request); a role without
  // the task, a key the model does not have, or the stored value `staff` from before roles can still write; undo or
  // restore gets around the yes; staff with the brick's edit task rearrange the tree, which no task covers.
  const cells = (Object.keys(TABLE) as Person[]).flatMap((person) => (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).map((op) => [person, op, TABLE[person][op]] as const))
  it.each(cells)('%s, %s: %s', async (person, op, expected) => {
    const s = await rolesSetup()
    const operation = OPERATIONS[op]!
    const ready = (await operation.prepare?.(s)) ?? {}
    const rule = PERSONS[person]
    if (typeof rule === 'string') await giveRole(s, people.cook, rule)
    else if (rule !== undefined) await cookWith(s, rule === null ? null : rule(operation.items))
    expect(await outcome(operation.run(s, person === 'owner' ? 'owner' : 'cook', ready))).toBe(expected)
  })
})

describe('combined rows', () => {
  const save = (s: Setup, task: string, fields: Record<string, unknown>, entry = saibling(s), baseRev = 1) =>
    s.as.cook.mutation(api.entries.save, { ...SITE, opId: opId(), task, entry, baseRev, fields, publish: true })
  const draftOf = async (s: Setup, who: Who = 'owner', task?: string) =>
    (await s.as[who].mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'menu', data: dish, ...(task ? { task } : {}) })).entry as Id<'entries'>
  const publish = (s: Setup, task: string, entry: Id<'entries'>) => s.as.cook.mutation(api.entries.publish, { ...SITE, opId: opId(), task, entry, lifeRev: 1 })

  // Wrong behaviour caught: one task under `withYes` makes every task of the brick wait, or none; publish forgets that
  // a held edit task waits.
  it('two edit tasks of one brick, one alone and one under withYes', async () => {
    const s = await rolesSetup()
    await cookWith(s, { alone: ['menu.edit'], withYes: ['menu.price'] })
    expect(await outcome(save(s, 'menu.edit', { onMenu: false }, frittaten(s)))).toBe('direct')
    expect(await outcome(save(s, 'menu.price', { price: { amount: 1450 } }))).toBe('request')
    expect(await outcome(publish(s, 'menu.edit', await draftOf(s)))).toBe('request')
  })

  // Wrong behaviour caught: a remove task under `withYes` makes a plain save or publish wait.
  it('only the remove task under withYes', async () => {
    const s = await rolesSetup()
    await cookWith(s, { alone: ['menu.price'], withYes: ['menu.remove'] })
    expect(await outcome(save(s, 'menu.price', { price: { amount: 1450 } }))).toBe('direct')
    expect(await outcome(publish(s, 'menu.price', await draftOf(s)))).toBe('direct')
    expect(await outcome(s.as.cook.mutation(api.entries.remove, { ...SITE, opId: opId(), task: 'menu.remove', entry: frittaten(s), lifeRev: 1 }))).toBe('request')
  })

  // Wrong behaviour caught: the brick's item wins over the task's, so "the menu alone, the price with a yes" lets the
  // price go out directly, or the reverse lets the rest go out.
  it.each([
    ['brick alone, the price under withYes', { alone: ['menu'], withYes: ['menu.price'] }, 'request', 'direct'],
    ['the price alone, the brick under withYes', { alone: ['menu.price'], withYes: ['menu'] }, 'direct', 'request'],
  ])('%s', async (_, role, price, edit) => {
    const s = await rolesSetup()
    await cookWith(s, role)
    expect(await outcome(save(s, 'menu.price', { price: { amount: 1450 } }))).toBe(price)
    expect(await outcome(save(s, 'menu.edit', { onMenu: false }, frittaten(s)))).toBe(edit)
  })

  // Wrong behaviour caught: a person changes their own entry through the create task directly although that task
  // waits for a yes, or must ask although it does not.
  it.each([
    ['alone', { alone: ['menu.add'] }, 'direct'],
    ['under withYes', { withYes: ['menu.add'] }, 'request'],
  ])('own entry with the create task %s', async (_, role, expected) => {
    const s = await rolesSetup()
    await cookWith(s, role)
    const own = await draftOf(s, 'cook', 'menu.add')
    const asked = await publish(s, 'menu.add', own) as { proposal?: Id<'proposals'> }
    if (asked.proposal) await approveSeen(s, asked.proposal)
    const rev = (await s.t.run((ctx) => ctx.db.get(own)))!.rev
    expect(await outcome(save(s, 'menu.add', { price: { amount: 950 } }, own, rev))).toBe(expected)
  })

  // Slice 4, A2a. Wrong behaviour caught: after a no to their add, the person cannot delete the draft they made with
  // the add task (it needed a remove task); or the add task lets them remove an entry that was online or planned, or
  // one somebody else made.
  it.each([
    ['their own draft that was never online', 'own', 'direct'],
    ['their own entry that was online once', 'ownOnlineOnce', 'refused'],
    ['their own draft with a plan', 'ownPlanned', 'refused'],
    ['a draft somebody else made', 'other', 'refused'],
  ] as const)('the add task removes %s: %s', async (_, which, expected) => {
    const s = await rolesSetup()
    await cookWith(s, { withYes: ['menu.add'] })
    const entry = which === 'other' ? await draftOf(s, 'owner') : await draftOf(s, 'cook', 'menu.add')
    if (which === 'ownOnlineOnce') {
      await s.as.owner.mutation(api.entries.publish, { ...SITE, opId: opId(), entry, lifeRev: 1 })
      await s.as.owner.mutation(api.entries.unpublish, { ...SITE, opId: opId(), entry, lifeRev: 2 })
    }
    if (which === 'ownPlanned') await s.as.owner.mutation(api.entries.publish, { ...SITE, opId: opId(), entry, lifeRev: 1, at: Date.now() + 86_400_000 })
    const lifeRev = (await s.t.run((ctx) => ctx.db.get(entry)))!.lifeRev
    // The editor learns from the read whether to offer its remove action, and with which task (R2).
    expect((await s.as.cook.query(api.entries.get, { ...SITE, entry }))?.removeWith).toBe(expected === 'direct' ? 'menu.add' : undefined)
    expect(await outcome(s.as.cook.mutation(api.entries.remove, { ...SITE, opId: opId(), task: 'menu.add', entry, lifeRev }))).toBe(expected)
  })

  // Wrong behaviour caught: the person removes their own draft with the add task, and the Undo of that removal (a
  // restore) is refused because restoring needed a remove task.
  it('the add task restores the own draft it removed, as an undo', async () => {
    const s = await rolesSetup()
    await cookWith(s, { alone: ['menu.add'] })
    const entry = await draftOf(s, 'cook', 'menu.add')
    const removed = await s.as.cook.mutation(api.entries.remove, { ...SITE, opId: opId(), task: 'menu.add', entry, lifeRev: 1 }) as { lifeRev: number }
    expect(await outcome(s.as.cook.mutation(api.entries.restore, { ...SITE, opId: opId(), task: 'menu.add', entry, lifeRev: removed.lifeRev }))).toBe('direct')
  })

  // Wrong behaviour caught: a role's yes reaches into drafts, which are not on the website.
  it.each([
    ['owner', undefined],
    ['role, task alone', { alone: ['menu.price'] }],
    ['role, task under withYes', { withYes: ['menu.price'] }],
  ] as const)('a draft: %s saves directly', async (person, role) => {
    const s = await rolesSetup()
    const draft = await draftOf(s)
    if (role) await cookWith(s, role)
    const who = person === 'owner' ? 'owner' : 'cook'
    expect(await outcome(s.as[who].mutation(api.entries.save, { ...SITE, opId: opId(), task: 'menu.price', entry: draft, baseRev: 1, fields: { price: { amount: 950 } } }))).toBe('direct')
  })

  // Ruling 5. Wrong behaviour caught: a period task under `withYes` makes a plain publish of the brick wait, although
  // a period task cannot publish outside its own door.
  it('a period task under withYes does not make a plain publish wait', async () => {
    const s = await rolesSetup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      schema.bricks.lunch!.tasks = [...(schema.bricks.lunch!.tasks ?? []), { id: 'note', label: 'Hinweis ändern', kind: 'edit', fields: ['note'] }]
      await ctx.db.patch(s.site, { schema })
    })
    await cookWith(s, { alone: ['lunch.note'], withYes: ['lunch.thisWeek'] })
    const draft = (await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'lunch', data: { weekOf: '2026-12-07', days: week } })).entry as Id<'entries'>
    expect(await outcome(publish(s, 'lunch.note', draft))).toBe('direct')
  })

  // Review R2. Wrong behaviour caught: the period door decides with the named task, then the publish of the week's
  // draft asks again with every held writing task, so a press of a task the person does alone becomes a request.
  it.each([
    ['the other week under withYes', ['lunch.nextWeek']],
    ['an edit task under withYes', ['lunch.edit']],
  ])("a press of this week, done alone, puts the owner's draft of the week online, with %s", async (_, withYes) => {
    const s = await rolesSetup()
    const schema = await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      schema.bricks.lunch!.tasks = [...(schema.bricks.lunch!.tasks ?? []), { id: 'edit', label: 'Woche ändern', kind: 'edit', fields: ['note'] }]
      await ctx.db.patch(s.site, { schema })
      return schema
    })
    await cookWith(s, { alone: ['lunch.thisWeek'], withYes })
    const period = runningPeriod((schema.bricks.lunch as { repeats: Repeats }).repeats, schema.week, todayIn(schema.timeZone)).start
    const draft = (await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'lunch', data: { weekOf: period, days: week } })).entry as Id<'entries'>
    const row = (await s.t.run((ctx) => ctx.db.get(draft)))!
    await s.as.cook.mutation(api.entries.savePeriod, { ...SITE, opId: opId(), task: 'lunch.thisWeek', period, fields: { days: week }, seen: { entry: draft, rev: row.rev, lifeRev: row.lifeRev } })
    const after = await s.t.run(async (ctx) => [(await ctx.db.get(draft))!.state, (await ctx.db.query('proposals').collect()).length])
    expect(after).toEqual(['live', 0])
  })
})

describe('assistant keys', () => {
  let rpcId = 0
  /** A task call through the agent door; true when it made a request. */
  async function asks(s: Setup, key: string, args: Record<string, unknown> = { publish: true, entry: 'menu/gebeizter-saibling', price: 14.5 }): Promise<boolean> {
    const response = await s.t.fetch('/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name: 'task_menu_price', arguments: args } }),
    })
    const answer = ((await response.json()) as { result: { content: { text: string }[]; isError: boolean } }).result
    expect(answer.isError).toBe(false)
    return (await s.t.run((ctx) => ctx.db.query('proposals').collect())).length > 0
  }

  // Wrong behaviour caught: an owner's key ignores its own switch; a key with the switch off lets a person's task under
  // `withYes` go out directly, so the key gets around the role.
  it.each<[string, Who, boolean, boolean]>([
    ['an owner\'s key, switch on', 'owner', true, true],
    ['an owner\'s key, switch off', 'owner', false, false],
    ['the key of a person whose task is under withYes, switch on', 'cook', true, true],
    ['the key of a person whose task is under withYes, switch off', 'cook', false, true],
  ])('%s', async (_, who, review, expected) => {
    const s = await rolesSetup()
    if (who === 'cook') await cookWith(s, { withYes: ['menu.price'] })
    const key = await s.as[who].mutation(api.agent.createKey, { ...SITE, label: 'Claude Code' })
    await s.t.run((ctx) => ctx.db.patch(key.id, { review }))
    expect(await asks(s, key.key)).toBe(expected)
  })

  // Wrong behaviour caught: a draft through a key waits for a yes, so an assistant cannot prepare a new dish for the
  // person to look at; neither the role's `withYes` nor the key's switch asks for a draft.
  it.each([true, false])('a draft through the key of a person whose task is under withYes saves directly, switch on: %s', async (review) => {
    const s = await rolesSetup()
    await cookWith(s, { withYes: ['menu.price'] })
    const draft = (await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'menu', data: dish })).entry as Id<'entries'>
    const key = await s.as.cook.mutation(api.agent.createKey, { ...SITE, label: 'Claude Code' })
    await s.t.run((ctx) => ctx.db.patch(key.id, { review }))
    expect(await asks(s, key.key, { entry: 'menu/neu', price: 14.5 })).toBe(false)
    expect((await s.t.run((ctx) => ctx.db.get(draft)))!.data).toMatchObject({ price: { amount: 1450 } })
  })
})

describe('a release that removes a role', () => {
  afterEach(() => vi.unstubAllEnvs())

  /** The cook holds `kitchen`; one open invitation too. An expired and an accepted invitation do not count. */
  async function held() {
    const s = await setup()
    await setRoles(s, { service: ['menu.soldOut'] })
    const invite = (email: string, over: { expiresAt?: number; acceptedAt?: number } = {}) => s.t.run((ctx) => ctx.db.insert('invites', {
      site: s.site, email, role: 'kitchen', tokenHash: crypto.randomUUID(), invitedBy: people.owner, expiresAt: Date.now() + 86_400_000, ...over,
    }))
    await invite('neu@example.com')
    await invite('alt@example.com', { expiresAt: Date.now() - 1000 })
    await invite('da@example.com', { acceptedAt: Date.now() - 1000 })
    const site = (await s.t.run((ctx) => ctx.db.get(s.site)))!
    const without = (key: string): Schema => {
      const next = structuredClone(site.schema as Schema)
      delete next.roles![key]
      return next
    }
    return { s, site, without }
  }

  // Wrong behaviour caught: a release dropped the role the cook and an invited person hold; both then held nothing,
  // silently, and the owner learned it only when the cook could not change a price.
  it('is refused with the number of people and open invitations that hold it; a role nobody holds goes', async () => {
    const { s, site, without } = await held()
    const release = (next: Schema) => s.t.mutation(internal.release.release, {
      site: s.site, actor: 'pushkey:test', commit: crypto.randomUUID().replaceAll('-', ''),
      expectedSchemaRev: site.schemaRev, expectedContentRev: site.contentRev, schema: next, writes: [],
    })
    expect(await errorOf(release(without('kitchen')))).toMatchObject({
      code: 'SCHEMA_REJECTED',
      details: { rejected: [expect.objectContaining({ path: 'roles.kitchen', kind: 'roleInUse', message: expect.stringContaining('2 Personen und Einladungen'), fix: expect.stringContaining('andere Rolle') })] },
    })
    await release(without('service'))
    expect(Object.keys(((await s.t.run((ctx) => ctx.db.get(s.site)))!.schema as Schema).roles!)).toEqual(['kitchen'])
  })

  // Wrong behaviour caught: a renamed role key reads as a new role plus a removed one, and the release dropped the old
  // key that the cook holds; the cook then held nothing.
  it('a release that renames a held role key is refused; one person holds it', async () => {
    const s = await setup()
    const site = (await s.t.run((ctx) => ctx.db.get(s.site)))!
    const renamed = structuredClone(site.schema as Schema)
    renamed.roles!.cuisine = renamed.roles!.kitchen!
    delete renamed.roles!.kitchen
    const release = s.t.mutation(internal.release.release, {
      site: s.site, actor: 'pushkey:test', commit: crypto.randomUUID().replaceAll('-', ''),
      expectedSchemaRev: site.schemaRev, expectedContentRev: site.contentRev, schema: renamed, writes: [],
    })
    expect(await errorOf(release)).toMatchObject({
      code: 'SCHEMA_REJECTED',
      details: { rejected: [expect.objectContaining({ path: 'roles.kitchen', kind: 'roleInUse', message: expect.stringContaining('einer Person oder Einladung') })] },
    })
  })

  it('pnpm local:dev lets it through with a warning', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const { s, without } = await held()
    const pushed = await s.t.mutation(internal.release.devPush, { site: 'restaurant', schema: without('kitchen') })
    expect(pushed).toMatchObject({ warnings: [expect.objectContaining({ path: 'roles.kitchen', kind: 'roleInUse' })] })
  })
})
