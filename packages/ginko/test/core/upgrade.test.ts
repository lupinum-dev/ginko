// The one-time upgrade of a stored model without a format number (checkpoint 6): the old form written the new way, from
// the old model alone, and the plan the release applies (lists that become rows, entry names, roles). The release
// itself is tested on the platform (ginko-server test/upgrade-release.test.ts).
import { describe, expect, it } from 'vitest'
import { plan } from '../../src/cli/plan.ts'
import type { ReleaseState } from '../../src/cli/model.ts'
import { collection, coreMessage, defineSite, diffSchema, f, planUpgrade, single, upgradeStored, type Json, type Schema, type SchemaChange } from '../../src/core/index.ts'

type Raw = Record<string, unknown>
const text = { type: 'text', label: 'Text', pos: 0 }
const day = { type: 'choice', label: 'Tag', options: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((value) => ({ value, label: value })), pos: 0 }
const week = { type: 'list', label: 'Woche', itemLabel: 'Tag', min: 7, max: 7, unique: 'day', of: { day, closed: { type: 'boolean', label: 'Zu', pos: 1 } }, pos: 0 }
const oldSite = (bricks: Raw, extra: Raw = {}): Raw => ({
  site: 'probe', name: 'Probe', url: 'https://probe.example', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
  week: { firstDay: 1, weekend: [6, 7] }, pages: {}, bricks, migrations: [], retired: {}, ...extra,
})
const notices = (extra: Raw = {}): Raw => ({ kind: 'collection', label: 'Hinweise', pos: 1, max: 5, fields: { text, until: { type: 'date', label: 'Bis', pos: 1 } }, ...extra })

describe('upgradeStored: the old form, written the new way from the old model alone', () => {
  // Each row names the wrong behaviour it catches: the diff of the first release would refuse an unknown key, or the
  // stored model would keep a meaning the new form says another way.
  it.each<[string, Raw, (s: Schema) => unknown, unknown]>([
    ['the format number comes first (else every first release is refused as "format changed")', oldSite({}), (s) => Object.keys(s)[0], 'format'],
    ['the week by number becomes the stated week (Monday first, Saturday and Sunday off)', oldSite({}), (s) => s.week, { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }],
    ['a Sunday-first week keeps its first day and workdays', oldSite({}, { week: { firstDay: 7, weekend: [5, 6] } }), (s) => s.week, { firstDay: 'su', workdays: ['mo', 'tu', 'we', 'th', 'su'] }],
    ['the review switch of the site file goes (each key holds its own now)', oldSite({}, { agents: { review: true } }), (s) => 'agents' in s, false],
    ['the top-level retired rules go', oldSite({}, { retired: { 'a.b': true } }), (s) => 'retired' in s, false],
    ['a migration of one fill reads as the ledger reads it', oldSite({}, { migrations: [{ id: '2026-01-01-x', brick: 'b', fills: 'f', fingerprint: 'abc' }] }), (s) => s.migrations,
      [{ id: '2026-01-01-x', rename: [], remove: [], fill: [{ brick: 'b', field: 'f', fingerprint: 'abc' }], keepOld: 30 }]],
    ['visible until is showUntil with its days and its deletion', oldSite({ notices: notices({ visible: { mode: 'until', field: 'until', days: 2, deleteExpired: true } }) }), (s) => s.bricks.notices!,
      expect.objectContaining({ showUntil: { field: 'until', plusDays: 2, thenDelete: true } })],
    ['visible always goes (it was the default)', oldSite({ notices: notices({ visible: { mode: 'always' } }) }), (s) => ['visible', 'showUntil'].some((k) => k in s.bricks.notices!), false],
    ['the hours status is the opening-hours rule, with its plans', oldSite({ hours: { kind: 'single', label: 'Zeiten', pos: 0, fields: { week }, status: { hours: { plans: 'hourPlans' } } } }), (s) => s.bricks.hours!.status,
      { rule: 'opening-hours', plans: 'hourPlans' }],
    ['a task loses needsApproval (a role says who waits for a yes)', oldSite({ notices: notices({ tasks: [{ id: 'add', label: 'Neu', kind: 'create', needsApproval: true }] }) }), (s) => s.bricks.notices!.tasks,
      [{ id: 'add', label: 'Neu', kind: 'create' }]],
    ['planned and plans go (the site file states timeline and repeats)', oldSite({ menu: notices({ planned: { field: 'price', next: 'nextPrice', from: 'from' }, plans: { brick: 'x', field: 'until' } }) }),
      (s) => ['planned', 'plans'].some((k) => k in s.bricks.menu!), false],
    ['a collection lists by its first live text', oldSite({ notices: notices() }), (s) => (s.bricks.notices as { listing?: unknown }).listing, { title: 'text' }],
    ['a collection with plans lists by the plans date', oldSite({ lunch: notices({ plans: { brick: 'x', field: 'until' } }) }), (s) => (s.bricks.lunch as { listing?: unknown }).listing, { title: 'until' }],
    ['two languages: a missing untranslated is fallback, as it behaved', oldSite({ notices: notices() }), (s) => (s.bricks.notices as { untranslated?: unknown }).untranslated, 'fallback'],
    ['a retired field keeps its marker (bringing it back stays refused)', oldSite({ notices: notices({ fields: { text, old: { type: 'text', label: 'Alt', pos: 1, retired: true } } }) }),
      (s) => s.bricks.notices!.fields.old!.retired, true],
  ])('%s', (_name, old, read, expected) => {
    expect(read(upgradeStored(old))).toEqual(expected)
  })

  it('leaves the old model as it was', () => {
    const old = oldSite({ hours: { kind: 'single', label: 'Zeiten', pos: 0, fields: { week } } })
    const copy = JSON.parse(JSON.stringify(old)) as Raw
    planUpgrade(old, { ...upgradeStored(old), bricks: { hours: { kind: 'single', label: 'Zeiten', pos: 0, fields: { week: { type: 'rows', label: 'Woche', rows: 'weekdays', of: { closed: week.of.closed }, pos: 0 } } } } } as unknown as Schema, [], [])
    expect(old).toEqual(copy)
  })
})

describe('planUpgrade: what the release does besides storing the new model', () => {
  const rowsWeek = { type: 'rows', label: 'Woche', rows: 'weekdays', of: { closed: week.of.closed }, pos: 0 }
  const listWeek = (days = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']) => days.map((d, i) => ({ _id: `r${i}`, day: d, closed: d === 'su' }))
  const old = oldSite({
    hours: { kind: 'single', label: 'Zeiten', pos: 0, fields: { week }, tasks: [{ id: 'closed', label: 'Zu', kind: 'edit', fields: ['week'] }] },
    notices: notices({ tasks: [{ id: 'add', label: 'Neu', kind: 'create', needsApproval: true }, { id: 'remove', label: 'Weg', kind: 'remove' }] }),
  })
  const next = (roles: Schema['roles'], weekField: Raw = rowsWeek): Schema => {
    const s = upgradeStored(old)
    return { ...s, roles, bricks: { ...s.bricks, hours: { ...s.bricks.hours!, fields: { week: weekField } } } } as unknown as Schema
  }
  const en = (r: SchemaChange) => coreMessage('en', r.key, r.params as never)

  // Wrong behaviour caught: the hours list is stored as it was under a rows field (every page with hours breaks), or a
  // list that does not name each day once is guessed into rows.
  it('turns the hours list into rows, and the diff then sees the same field', () => {
    const plan = planUpgrade(old, next({}), [{ id: 'h', brick: 'hours', data: { week: listWeek() as Json } }], [])
    expect(plan.values.get('h')).toEqual({ week: { mo: { closed: false }, tu: { closed: false }, we: { closed: false }, th: { closed: false }, fr: { closed: false }, sa: { closed: false }, su: { closed: true } } })
    expect(plan.rows).toEqual([{ brick: 'hours', field: 'week', entries: 1 }])
    expect(diffSchema(plan.schema, next({})).rejected).toEqual([])
  })
  it.each([
    ['a day twice', listWeek(['mo', 'mo', 'we', 'th', 'fr', 'sa', 'su'])],
    ['a day missing', listWeek(['mo', 'tu', 'we', 'th', 'fr', 'sa'])],
  ])('refuses a list with %s, naming the field', (_name, value) => {
    const plan = planUpgrade(old, next({}), [{ id: 'h', brick: 'hours', data: { week: value as Json } }], [])
    expect(plan.refused.map(en)).toEqual(['“hours.week” becomes rows (mo, tu, we, th, fr, sa, su), but one entry does not hold exactly one row per day.'])
  })

  // Wrong behaviour caught: the first release on 0.19 refuses every docs site ("format cannot be changed"), because the
  // docs pattern made its icon texts icon fields; or the upgrade takes over a format that checks the stored values.
  it('takes `format: icon` of a text from the site file, in a list too, and no other format', () => {
    const icon = { type: 'text', label: 'Icon', optional: true, translate: false, pos: 1 }
    const stored = oldSite({ docs: { kind: 'collection', label: 'Doku', pos: 0, fields: {
      title: text, icon, home: { ...text, translate: false, pos: 2 },
      features: { type: 'list', label: 'Features', itemLabel: 'Feature', of: { icon: { ...icon, pos: 0 } }, pos: 3 },
    } } })
    const s = upgradeStored(stored)
    const fields = s.bricks.docs!.fields as unknown as Record<string, Raw>
    const withFormats = { ...s, bricks: { docs: { ...s.bricks.docs!, fields: {
      ...fields, icon: { ...fields.icon, format: 'icon' }, home: { ...fields.home, format: 'url' },
      features: { ...fields.features, of: { icon: { ...(fields.features!.of as Raw).icon as Raw, format: 'icon' } } },
    } } } } as unknown as Schema
    const plan = planUpgrade(stored, withFormats, [], [])
    expect(plan.icons).toEqual(['docs.icon', 'docs.features.icon'])
    expect(diffSchema(plan.schema, withFormats).rejected.map((r) => [r.path, r.kind])).toEqual([['docs.home', 'formatChanged']])
    expect(JSON.stringify(stored)).not.toContain('"format"')
  })

  // Wrong behaviour caught: two entries with the same title get the same name (the bundle and the door could not tell
  // them apart), or an entry that has a name gets another.
  it('names every collection entry without a name, numbering a clash, and counts the clashes', () => {
    const entries = [
      { id: 'a', brick: 'notices', data: { text: { de: 'Ruhetag' } }, name: 'ruhetag' },
      { id: 'b', brick: 'notices', data: { text: { de: 'Ruhetag' } } },
      { id: 'c', brick: 'notices', data: { text: { de: 'Neue Karte' } } },
    ]
    const plan = planUpgrade(old, next({}), entries, [])
    expect([[...plan.names], plan.numbered]).toEqual([[['b', 'ruhetag-2'], ['c', 'neue-karte']], 1])
  })

  // Wrong behaviour caught: a staff member gets the nearest role (more or fewer rights than before, also for their
  // assistant keys), or a task that waited for a yes now goes out alone.
  it('gives each staff member the one role with exactly their tasks; none or several refuse, naming the person', () => {
    const people = [
      { id: 'p1', who: 'Anna', role: 'staff', grants: ['hours.closed', 'notices.add'], keys: 1 },
      { id: 'p2', who: 'ben@probe.example', role: 'staff', grants: ['notices.remove'], keys: 0 },
      { id: 'p3', who: 'Cleo', role: 'staff', grants: ['notices.add', 'gone.task'], keys: 2 },
      { id: 'p4', who: 'Owner', role: 'owner', grants: [], keys: 0 },
    ]
    const roles = {
      service: { label: 'Service', alone: ['hours.closed'], withYes: ['notices.add'] },
      writer: { label: 'Texte', alone: [], withYes: ['notices.add'] },
      copy: { label: 'Kopie', alone: [], withYes: ['notices.add'] },
      allAlone: { label: 'Alles allein', alone: ['hours.closed', 'notices.add'], withYes: [] },
    }
    const plan = planUpgrade(old, next(roles), [], people)
    expect([...plan.roles]).toEqual([['p1', { role: 'service', gone: [], added: [] }]])
    expect(plan.refused.map(en)).toEqual([
      'ben@probe.example: no role in `studio.roles` has exactly this person’s tasks (alone: notices.remove; with a yes: –).',
      'Cleo: several roles in `studio.roles` have exactly this person’s tasks (writer, copy; alone: –; with a yes: notices.add), also for their 2 assistant keys.',
    ])
  })

  // The moves to timeline and rows changed tasks: the site file drops some old tasks and adds new ones. The match is on
  // the tasks both models have. Wrong behaviour caught: a person who held a task the site file dropped can never be given
  // a role ("add a role with exactly these tasks" cannot be done), or a role with a task new in the site file never fits.
  it.each<[string, { grants: string[]; next: (s: Schema) => Schema; roles: Schema['roles'] }, unknown]>([
    ['(a) an old task the site file dropped is named, not held against the person', {
      grants: ['hours.closed', 'notices.add', 'notices.remove'],
      next: (s) => ({ ...s, bricks: { ...s.bricks, notices: { ...s.bricks.notices!, tasks: s.bricks.notices!.tasks!.filter((t) => t.id !== 'remove') } } }) as Schema,
      roles: { service: { label: 'Service', alone: ['hours.closed'], withYes: ['notices.add'] } },
    }, { role: 'service', gone: ['notices.remove'], added: [] }],
    ['(b) a task new in the site file may come with the role, and is named', {
      grants: ['hours.closed', 'notices.add'],
      next: (s) => ({ ...s, bricks: { ...s.bricks, hours: { ...s.bricks.hours!, tasks: [...s.bricks.hours!.tasks!, { id: 'closure', label: 'Urlaub', kind: 'edit', fields: ['week'] }] } } }) as Schema,
      roles: { service: { label: 'Service', alone: ['hours.closed', 'hours.closure'], withYes: ['notices.add'] } },
    }, { role: 'service', gone: [], added: ['hours.closure'] }],
  ])('%s', (_name, { grants, next: change, roles }, expected) => {
    const plan = planUpgrade(old, change(next(roles)), [], [{ id: 'p1', who: 'Anna', role: 'staff', grants, keys: 0 }])
    expect([plan.refused.map(en), plan.roles.get('p1')]).toEqual([[], expected])
  })

  // Wrong behaviour caught: a refused person's dropped task goes unmentioned, so the owner looks for it in vain.
  it('a refusal names the tasks the site file dropped', () => {
    const next2 = next({ writer: { label: 'Texte', alone: [], withYes: ['notices.add'] } })
    const dropped = { ...next2, bricks: { ...next2.bricks, notices: { ...next2.bricks.notices!, tasks: next2.bricks.notices!.tasks!.filter((t) => t.id !== 'remove') } } } as Schema
    const plan = planUpgrade(old, dropped, [], [{ id: 'p1', who: 'Anna', role: 'staff', grants: ['hours.closed', 'notices.remove'], keys: 0 }])
    expect(plan.refused.map(en)).toEqual(['Anna: no role in `studio.roles` has exactly this person’s tasks (alone: hours.closed; with a yes: –). No longer a task: notices.remove.'])
  })
})

describe('ginko check and release on a site stored without a format number', () => {
  // The site file of this version for the old site of the tests above: the week as rows, the roles of its people.
  const input = defineSite({
    site: 'probe', name: 'Probe', url: 'https://probe.example', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
    week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/', en: '/en' } },
    bricks: {
      // A task new in the site file (`closure`); `notices.remove` is gone.
      hours: single({ label: 'Zeiten', fields: { week: f.rows('Woche', { rows: 'weekdays', fields: { closed: f.boolean('Zu') } }) },
        tasks: [{ id: 'closed', label: 'Zu', kind: 'edit', fields: ['week'] }, { id: 'closure', label: 'Urlaub', kind: 'edit', fields: ['week'] }] }),
      notices: collection({ label: 'Hinweise', max: 5, order: 'manual', listing: { title: 'text' }, untranslated: 'fallback', fields: { text: f.text('Text', { max: 200 }), until: f.date('Bis', { optional: true }) },
        tasks: [{ id: 'add', label: 'Neu', kind: 'create' }] }),
    },
    roles: {
      service: { label: 'Service', alone: ['hours.closed', 'hours.closure'], withYes: ['notices.add'] },
      writer: { label: 'Texte', withYes: ['notices.add'] },
    },
  })
  const old = oldSite({
    hours: { kind: 'single', label: 'Zeiten', pos: 0, fields: { week }, tasks: [{ id: 'closed', label: 'Zu', kind: 'edit', fields: ['week'] }] },
    notices: notices({ order: 'manual', fields: { text: { ...text, max: 200 }, until: { type: 'date', label: 'Bis', optional: true, pos: 1 } }, tasks: [{ id: 'add', label: 'Neu', kind: 'create', needsApproval: true }, { id: 'remove', label: 'Weg', kind: 'remove' }] }),
  })
  const state = (people: NonNullable<ReleaseState['people']>): ReleaseState => ({
    site: 'probe', schema: old as unknown as Schema, schemaRev: 3, contentRev: 5, migrations: [],
    entries: [
      { id: 'h', brick: 'hours', data: { week: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((day, i) => ({ _id: `row000000${i}`, day, closed: day === 'su' })) as Json }, deletedAt: null },
      { id: 'a', brick: 'notices', data: { text: { de: 'Ruhetag' } }, deletedAt: null },
      { id: 'b', brick: 'notices', data: { text: { de: 'Ruhetag' } }, deletedAt: null },
    ],
    people,
  })
  const staff = (id: string, who: string, grants: string[]) => ({ id, who, role: 'staff', grants, keys: 0 })

  // Wrong behaviour caught: check refuses the old model as "format changed" (as before this release), says nothing of
  // the upgrade before it happens, or passes a person the release then refuses.
  it('plans the upgrade as the release does, prints it first, and refuses what the release refuses', async () => {
    const ok = await plan(state([
      staff('p1', 'Anna', ['hours.closed', 'notices.add', 'notices.remove']), staff('p2', 'ben@probe.example', ['notices.add', 'hours.closed', 'notices.remove']),
      staff('p3', 'Cleo', ['notices.add']), { id: 'p4', who: 'Dora', role: 'editor', keys: 0 },
    ]), input)
    expect([ok.rejected, ok.candidate?.problems, ok.upgrade]).toEqual([[], [], [
      'The stored model has no format number: this release upgrades it to format 2.',
      '“hours.week” becomes rows in 1 entry.',
      'Entries named: 2 (1 of them share a name with another and get a number).',
      'Anna, ben@probe.example → role “service”. No longer a task: notices.remove. New with this role: hours.closure.',
      'Cleo → role “writer”.',
      'Dora keeps the role “editor”.',
    ]])
    const refused = await plan(state([staff('p1', 'Anna', ['notices.remove'])]), input)
    expect(refused.rejected.map((r) => r.kind)).toEqual(['upgradeRoleNone'])
  })
})
