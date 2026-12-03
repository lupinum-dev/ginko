// The one-time upgrade release (checkpoint 6, lib/upgrade.ts): a site stored as the main line stores it, with no format
// number, becomes a site of this platform by its first release, or the release refuses, names why and writes nothing.
// The stored model is main's own serializer output (fixtures/upgrade-main-schema.json: `hours()` and `notices()` of
// main, the made-up "Probehaus"); the entries, people and key are written as main stores them. The conversion itself is
// tested as a table in core (packages/ginko/test/core/upgrade.test.ts).
import { defineSite } from '@lupinum/ginko'
import { serializeSchema, sha256, type Json, type Schema } from '@lupinum/ginko/internal'
import { hours, notices } from '@lupinum/ginko/patterns'
import { describe, expect, it } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import mainSchema from './fixtures/upgrade-main-schema.json' with { type: 'json' }
import { errorOf, setup } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>
const SLUG = 'upgrade-fixture'
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const
const KEY = 'agent-key-of-the-cook'

/** The week as main stores it: a list with one row per day (`unique: 'day'`). */
const listWeek = (days: readonly string[] = DAYS) => days.map((day, i) => ({ _id: `row${i}`, day, closed: day === 'su', ...(day === 'su' ? {} : { from1: '10:00', to1: '18:00' }) }))

/** The site file as this version writes it: the same site, its migration file, and the roles the people move to. */
function nextSchema(roles: Record<string, { alone?: string[]; withYes?: string[] }>): Schema {
  const site = defineSite({
    name: 'Probehaus', url: 'https://probehaus.example', timeZone: 'Europe/Vienna', locales: ['de', 'en'],
    languages: { de: 'de-AT', en: 'en-GB' }, currency: 'EUR', country: 'AT', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: '/', about: { de: '/ueber-uns', en: '/about' } }, bricks: { hours: hours(), notices: notices() },
    studio: { id: SLUG, bricks: 'all', roles: Object.fromEntries(Object.entries(roles).map(([key, r]) => [key, { label: key, ...r }])) },
  } as never)
  // This version's hours have no "closed on" day and no closed switch per exception (a dated change says it now).
  return serializeSchema(site as never, { '2026-12-03-upgrade': { remove: ['hours.closedOn', 'hours.closedNote', 'hours.exceptions.closed'] } })
}

/**
 * The fixture site beside the restaurant: main's model, its single and three notices (two with the same text, none
 * with a name), the owner, a staff member with rights and an assistant key, an open and an accepted invitation.
 */
async function storedOld(s: Setup, opts: { week?: Json; cookGrants?: string[] } = {}) {
  return s.t.run(async (ctx) => {
    const site = await ctx.db.insert('sites', { slug: SLUG, name: 'Probehaus', url: 'https://probehaus.example', previewOrigins: [], schema: mainSchema, schemaRev: 3, contentRev: 5, entryCount: 4, bytes: 0, release: null })
    const entry = (brick: string, kind: 'single' | 'item', order: number, data: Record<string, Json>) =>
      ctx.db.insert('entries', { site, brick, kind, order, data, rev: 1, fieldRevs: Object.fromEntries(Object.keys(data).map((f) => [f, 1])), lifeRev: 1, prints: {}, bytes: 0 })
    const hoursEntry = await entry('hours', 'single', 1, {
      week: opts.week ?? listWeek(), holidayNoticeDays: 14, holidays: 'sunday',
      exceptions: [{ _id: 'exc0000001', when: { from: '2027-08-02', to: '2027-08-15' }, reason: { de: 'Betriebsurlaub' }, closed: true }],
    })
    const first = await entry('notices', 'item', 1, { text: { de: 'Heute Ruhetag', en: 'Closed today' } })
    const second = await entry('notices', 'item', 2, { text: { de: 'Heute Ruhetag' } })
    const third = await entry('notices', 'item', 3, { text: { de: 'Neue Karte ab Montag' }, until: '2027-01-31' })
    await ctx.db.insert('memberships', { site, user: 'u-wirtin', email: 'wirtin@example.com', role: 'owner', grants: [] })
    const cook = await ctx.db.insert('memberships', { site, user: 'u-koch', email: 'koch@example.com', role: 'staff', grants: opts.cookGrants ?? ['hours.closedToday', 'notices.add'] })
    const open = await ctx.db.insert('invites', { site, email: 'neu@example.com', role: 'staff', grants: ['hours.closedToday', 'notices.add'], tokenHash: 'h-open', invitedBy: 'u-wirtin', expiresAt: Date.now() + 86_400_000 })
    const accepted = await ctx.db.insert('invites', { site, email: 'koch@example.com', role: 'staff', grants: ['notices.remove'], tokenHash: 'h-old', invitedBy: 'u-wirtin', expiresAt: Date.now() - 1, acceptedAt: 1 })
    await ctx.db.insert('agentKeys', { site, user: 'u-koch', hash: sha256(KEY), label: 'Claude', createdAt: 1, review: true })
    return { site, hoursEntry, notices: [first, second, third], cook, open, accepted }
  })
}

const release = (s: Setup, site: Id<'sites'>, schema: Schema) => s.t.mutation(internal.release.release, {
  site, actor: 'pushkey:test', commit: crypto.randomUUID(), expectedSchemaRev: 3, expectedContentRev: 5, schema, writes: [],
})

/** Everything the release would write, to show that a refused one wrote nothing. */
const snapshot = (s: Setup, site: Id<'sites'>) => s.t.run(async (ctx) => ({
  site: await ctx.db.get(site),
  entries: (await ctx.db.query('entries').collect()).filter((e) => e.site === site),
  memberships: await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site)).collect(),
  invites: await ctx.db.query('invites').withIndex('by_site', (q) => q.eq('site', site)).collect(),
}))

const SERVICE = { alone: ['hours.closedToday'], withYes: ['notices.add'] }

describe('the first release of a site stored without a format number', () => {
  // Wrong behaviour caught: the old model is refused as "format changed" or an unknown key; the hours list stays a list
  // under a rows field (the website's hours break); two notices get one name or none (the bundle and the door cannot
  // tell them apart); a staff member keeps their rights list or gets a role with other rights; their key loses its door.
  it('upgrades in one release: the bundle, the Studio list, the Team page and the agent door work on the new form', async () => {
    const s = await setup()
    const old = await storedOld(s)
    expect(await release(s, old.site, nextSchema({ service: SERVICE }))).toMatchObject({ schemaRev: 4, contentRev: 6 })

    const after = await snapshot(s, old.site)
    expect((after.site!.schema as Schema).format).toBeDefined()
    const byId = new Map(after.entries.map((e) => [e._id, e]))
    expect(byId.get(old.hoursEntry)!.data.week).toEqual({
      mo: { closed: false, from1: '10:00', to1: '18:00' }, tu: { closed: false, from1: '10:00', to1: '18:00' }, we: { closed: false, from1: '10:00', to1: '18:00' },
      th: { closed: false, from1: '10:00', to1: '18:00' }, fr: { closed: false, from1: '10:00', to1: '18:00' }, sa: { closed: false, from1: '10:00', to1: '18:00' }, su: { closed: true },
    })
    expect(old.notices.map((id) => [byId.get(id)!.name, byId.get(id)!.nameFixed])).toEqual([['heute-ruhetag', true], ['heute-ruhetag-2', true], ['neue-karte-ab-montag', true]])
    const role = (rows: typeof after.memberships | typeof after.invites, id: string) => rows.find((r) => r._id === id)
    expect([after.memberships.map((m) => [m.role, m.grants]), after.invites.map((i) => [i.role, i.grants])]).toEqual([
      [['owner', undefined], ['service', undefined]],
      // The accepted invitation is read no more: its rights list goes, its role stays.
      [['service', undefined], ['staff', undefined]],
    ])
    expect(role(after.memberships, old.cook)!.role).toBe('service')

    const bundle = await s.t.fetch(`/bundle/${SLUG}?format=4&locale=de`)
    expect(bundle.status).toBe(200)
    const items = (await bundle.json() as { bricks: { notices: { items: { id: string }[] } } }).bricks.notices.items
    expect(items.map((i) => i.id)).toEqual(['notices/heute-ruhetag', 'notices/heute-ruhetag-2', 'notices/neue-karte-ab-montag'])
    const listed = await s.as.owner.query(api.entries.list, { site: SLUG, brick: 'notices' })
    expect(listed.rows.map((r) => r.title)).toEqual(['Heute Ruhetag', 'Heute Ruhetag', 'Neue Karte ab Montag'])
    const team = await s.as.owner.query(api.members.list, { site: SLUG })
    expect([team.members.map((m) => [m.email, m.roleKey, m.assistants.length]), team.invites.map((i) => [i.email, i.roleKey])]).toEqual([
      [['wirtin@example.com', null, 0], ['koch@example.com', 'service', 1]],
      [['neu@example.com', 'service']],
    ])
    expect(await s.t.mutation(internal.agent.admit, { hash: sha256(KEY) })).toMatchObject({ ok: true })
  })
})

describe('an upgrade that cannot be done refuses, names why and writes nothing', () => {
  // Wrong behaviour caught: a person gets the nearest role (more or fewer rights than before, their key too), or the
  // release goes through for the others and leaves them without rights.
  it('two people without exactly one role: each is named with their tasks', async () => {
    const s = await setup()
    const old = await storedOld(s, { cookGrants: ['notices.remove'] })
    const before = await snapshot(s, old.site)
    const error = await errorOf(release(s, old.site, nextSchema({ service: SERVICE, copy: SERVICE })))
    expect(error.code).toBe('SCHEMA_REJECTED')
    // The words are tested in core; here each person is named as the Team page names them, with their tasks and keys.
    expect((error.details as { rejected: { kind: string; params: Record<string, unknown> }[] }).rejected.map((r) => [r.kind, r.params])).toEqual([
      ['upgradeRoleNone', { who: 'koch@example.com', alone: 'notices.remove', withYes: '–', keys: 1, gone: '–', goneCount: 0 }],
      ['upgradeRoleSeveral', { who: 'neu@example.com', alone: 'hours.closedToday', withYes: 'notices.add', keys: 0, gone: '–', goneCount: 0, roles: 'copy, service' }],
    ])
    expect(await snapshot(s, old.site)).toEqual(before)
  })

  // Wrong behaviour caught: a week that names a day twice is guessed into rows (one day's hours lost, another empty).
  it('an hours list without exactly one row per day names the field', async () => {
    const s = await setup()
    const old = await storedOld(s, { week: listWeek(['mo', 'mo', 'we', 'th', 'fr', 'sa', 'su']) })
    const before = await snapshot(s, old.site)
    const error = await errorOf(release(s, old.site, nextSchema({ service: SERVICE })))
    expect(error.code).toBe('SCHEMA_REJECTED')
    expect((error.details as { rejected: { path: string; kind: string }[] }).rejected.map((r) => [r.path, r.kind])).toEqual([['hours.week', 'upgradeRowsValue']])
    expect(await snapshot(s, old.site)).toEqual(before)
  })
})
