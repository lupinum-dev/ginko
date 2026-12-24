// @vitest-environment happy-dom
// Heute with status lines (UI.md 3, `status` on a brick): the line under each heading in the server's words, the brick's
// `describe` as a lede, the one filled button (the first row of "Wartet auf dich"), and the managers' line about waiting
// proposals. The German catalogs are the real ones; Nuxt's auto-imports become globals, and Convex is replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import { collection, defineSite, f, single } from '@lupinum/ginko/internal'
import { serializeSchema, type HoursToday, type StatusLine } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import QuickPage from '../app/pages/s/[site]/index.vue'
import restaurantTemplate from '../../../templates/restaurant/ginko.config.ts'

const { computed, defineComponent, h, nextTick, onMounted, reactive, ref, Suspense, watch, watchEffect } = vue
Object.entries({ computed, nextTick, onMounted, reactive, ref, watch, watchEffect, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const TODAY = '2026-10-15'
const schema = serializeSchema(defineSite({
  site: 'linde', name: 'Linde', url: 'https://linde.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: {
    events: collection({
      listing: { title: 'title' },
      label: 'Veranstaltungen', describe: 'Was bei uns los ist', max: 20, order: 'manual',
      fields: { title: f.text('Titel'), image: f.image('Bild', { optional: true }) },
      tasks: [{ id: 'add', label: 'Veranstaltung hinzufügen', kind: 'create' }, { id: 'edit', label: 'Veranstaltung ändern', kind: 'edit', pick: true, fields: ['title'] }],
    }),
    // Slice 6: closing is a dated change of `closed`, today only or for some days.
    hours: single({
      label: 'Öffnungszeiten', timeline: { public: ['closed'] },
      fields: { closed: f.boolean('Geschlossen', { optional: true, default: false }) },
      tasks: [
        { id: 'closedToday', label: 'Heute geschlossen', kind: 'edit', fields: [], set: { closed: true }, when: { from: '@today', until: '@today', name: 'ask' } },
        { id: 'closure', label: 'Urlaub oder Ruhetag eintragen', kind: 'edit', fields: [], set: { closed: true }, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } },
      ],
    }),
    lunch: collection({
      label: 'Mittagsmenü', listing: { title: 'week' }, order: { field: 'week', dir: 'desc' },
      fields: { week: f.date('Woche ab'), dishes: f.text('Gerichte') },
      repeats: { every: 'week', start: 'week', early: 'never', copyLast: true, keep: 12, remind: false },
      tasks: [{ id: 'thisWeek', label: 'Mittagsmenü dieser Woche', period: 'current' }, { id: 'nextWeek', label: 'Nächste Woche eintragen', period: 'next' }],
    }),
  },
}))

/** The model useSiteData gives the page and what the person may do; one table below swaps both. */
let siteSchema = schema
let may: (brick: string, task: { id: string }) => boolean = () => true
/** sites.today; undefined while it loads. */
let states: { brick: string; line: StatusLine | null; due: boolean }[] | undefined = []
let manager = true
let toReview: number | undefined = 0
let hoursEntry: Record<string, unknown> = {}
/** entries.ofBricks `holding` of the hours: its changes with an end that hold today. */
let hoursHolding: unknown[] = []
/** entries.ofBricks has answered. */
let entriesLoaded = true
const cancelChange = vi.fn(async () => {})
/** The lunch weeks in the live list: their first day and state. */
let lunchWeeks: { week: string; state: string; publishAt?: number; own?: boolean; pending?: { own?: boolean; since: number }; requests?: unknown[] }[] = []
/** proposals.mine `open`: the person's own proposals waiting for approval. */
let ownOpen: unknown[] = []
/** entries.stoppedPlans: plans and dated changes that stopped. */
const stopped = ref<unknown[]>([])
/** changes.recent ("Seit gestern"): its rows, and the arguments the page sent. */
let recentRows: unknown[] = []
/** changes.recent's `more`: the read stopped before yesterday (review R3). */
let recentMore = false
let recentArgs: unknown
/** planned.list ("Als Nächstes"): its rows. */
let plannedRows: unknown[] = []

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
const navigateTo = vi.fn()
vi.stubGlobal('navigateTo', navigateTo)
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useOps', () => ({ cancelChange }))
vi.stubGlobal('useConvex', () => ({ query: async () => [] }))
vi.stubGlobal('useRoute', () => reactive({ path: '/s/linde', query: {} }))
vi.stubGlobal('useConvexAuth', () => ({ user: ref({ id: 'u1' }) }))
vi.stubGlobal('useKeptEntry', () => ({ entry: computed(() => undefined), removed: ref(false) }))
vi.stubGlobal('useSiteData', async () => ({
  slug: ref('linde'), schema: ref(siteSchema), site: ref({ name: 'Linde' }), main: ref('de'), today: ref(TODAY),
  isManager: ref(manager), withYes: ref(new Set()), may: (brick: string, task: { id: string }) => may(brick, task), bricks: computed(() => Object.entries(siteSchema.bricks)),
}))
vi.stubGlobal('useConvexQuery', (fn: unknown, args: unknown) => {
  const name = String(fn)
  const skipped = () => (typeof args === 'function' ? args() : args) === 'skip'
  if (name === 'sites.today') return { data: ref(states) }
  if (name === 'proposals.count') return { data: computed(() => (skipped() ? undefined : toReview)) }
  if (name === 'proposals.mine') return { data: ref({ open: ownOpen, rejected: [] }) }
  if (name === 'entries.stoppedPlans') return { data: stopped }
  if (name === 'changes.recent') return { data: computed(() => { recentArgs = typeof args === 'function' ? args() : args; return { rows: recentRows, more: recentMore } }), error: ref(undefined) }
  if (name === 'planned.list') return { data: ref({ rows: plannedRows, capped: false, cap: 50 }), error: ref(undefined) }
  if (name === 'entries.ofBricks') {
    const weeks = lunchWeeks.map((w, i) => ({ _id: `w${i}`, brick: 'lunch', kind: 'item', order: i, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, state: w.state, ...(w.publishAt === undefined ? {} : { publishAt: w.publishAt }), ...(w.own ? { own: true, since: 1 } : {}), ...(w.pending ? { pending: w.pending } : {}), ...(w.requests ? { requests: w.requests } : {}), data: { week: w.week } }))
    return { data: ref(entriesLoaded ? [{ _id: 'h1', brick: 'hours', kind: 'single', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: hoursEntry, ...(hoursHolding.length ? { holding: hoursHolding } : {}) }, ...weeks] : undefined) }
  }
  return { data: computed(() => undefined), error: ref(undefined) }
})

async function page(attachTo?: HTMLElement) {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    attachTo,
    global: { stubs: { TaskSheet: { props: ['brickKey', 'task', 'period'], template: '<div data-test="sheet" :data-brick="brickKey" :data-task="task.id" :data-period="period?.start" />' }, PickSheet: true, I18nT: { props: ['k'], template: '<span :data-k="k" />' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  })
  await flushPromises()
  return wrapper
}
const section = (wrapper: Awaited<ReturnType<typeof page>>, key: string) => wrapper.get(`section[aria-labelledby="b-${key}"]`)

// Wrong behaviour caught: a status line says the wrong thing (wrong plural, raw date, field name instead of its label,
// the brick label lost for an untitled entry), or "<n> online" shows while the list is not folded.
test.each<[string, StatusLine, string | null]>([
  ['next', { kind: 'next', title: 'Lesung', date: '2026-10-20' }, 'Als Nächstes: Lesung · 20.10.2026'],
  ['next without a title', { kind: 'next', title: null, date: '2026-10-20' }, 'Als Nächstes: Veranstaltungen · 20.10.2026'],
  ['count with ends', { kind: 'count', ending: 2, online: 5 }, '2 enden in den nächsten 7 Tagen'],
  ['count with one end', { kind: 'count', ending: 1, online: 5 }, '1 endet in den nächsten 7 Tagen'],
  ['count without ends on an unfolded list', { kind: 'count', ending: 0, online: 5 }, null],
  ['missing', { kind: 'missing', count: 1, field: 'image' }, '1 Eintrag ohne Bild'],
  ['age', { kind: 'age', title: 'Lesung', date: '2026-09-20', weeks: 3 }, 'Neuester Eintrag: Lesung · vor 3 Wochen'],
  ['age this week', { kind: 'age', title: 'Lesung', date: '2026-10-13', weeks: 0 }, 'Neuester Eintrag: Lesung · diese Woche'],
  ['drafts', { kind: 'drafts', drafts: 2, scheduled: 1 }, '2 Entwürfe · 1 geplant'],
])('status line: %s', async (_name, line, text) => {
  states = [{ brick: 'events', line, due: false }]
  const wrapper = await page()
  const status = section(wrapper, 'events').find('[data-test="status"]')
  expect(status.exists() ? status.text() : null).toBe(text)
  wrapper.unmount()
})

// The Today line of a brick with `repeats` (paper "The Studio"); TODAY is a Thursday, so the running week starts on
// 12 Oct and the coming one on 19 Oct (00:00 in Vienna is 22:00 UTC the day before). Wrong behaviour caught: a draft
// counts as online, (P-9) a draft of this week is called missing, a draft of next week entered, or a week planned to
// go online by its start a draft; the coming week is not mentioned once it is entered; a missing week is not due.
test.each([
  ['nothing entered', [], true, 'Diese Woche fehlt noch.'],
  ['only a draft of this week', [{ week: '2026-10-12', state: 'draft' }], true, 'Diese Woche ist eingetragen, aber noch nicht online.'],
  ['this week online', [{ week: '2026-10-12', state: 'live' }], false, 'Diese Woche ist online.'],
  ['both weeks entered', [{ week: '2026-10-12', state: 'live' }, { week: '2026-10-19', state: 'live' }], false, 'Diese Woche ist online. Nächste Woche ist eingetragen.'],
  ['next week a draft', [{ week: '2026-10-12', state: 'live' }, { week: '2026-10-19', state: 'draft' }], false, 'Diese Woche ist online. Nächste Woche ist ein Entwurf.'],
  ['next week planned for its start', [{ week: '2026-10-12', state: 'live' }, { week: '2026-10-19', state: 'draft', publishAt: Date.UTC(2026, 9, 18, 22) }], false, 'Diese Woche ist online. Nächste Woche ist eingetragen.'],
  ['next week planned after its start', [{ week: '2026-10-12', state: 'live' }, { week: '2026-10-19', state: 'draft', publishAt: Date.UTC(2026, 9, 19, 6) }], false, 'Diese Woche ist online. Nächste Woche ist ein Entwurf.'],
])('the week line: %s', async (_name, weeks, due, text) => {
  lunchWeeks = weeks
  // sites.today leaves out a brick with no line that is not due.
  states = due ? [{ brick: 'lunch', line: null, due }] : []
  const wrapper = await page()
  const status = section(wrapper, 'lunch').get('[data-test="status"]')
  expect([status.text(), status.classes().includes('text-warning')]).toEqual([text, due])
  lunchWeeks = []
  wrapper.unmount()
})

// Wrong behaviour caught: `describe`, declared "shown in the Studio", is not shown, or wraps into a paragraph.
test('describe is the section\'s one-line lede under its heading', async () => {
  states = []
  const wrapper = await page()
  const lede = section(wrapper, 'events').get('[data-test="lede"]')
  expect(lede.text()).toBe('Was bei uns los ist')
  expect(lede.classes()).toEqual(expect.arrayContaining(['truncate', 'text-muted-foreground']))
  expect(section(wrapper, 'hours').find('[data-test="lede"]').exists()).toBe(false)
  wrapper.unmount()
})

// Wrong behaviour caught: the page has two filled buttons (a card's first task competes with what waits for the
// person), or the first row of "Wartet auf dich" is not the filled one. Slice 5: only that row is filled; every
// button of a card is outline, due or not; "Fällig" stays the badge beside the heading.
test.each([[true], [false]])('only the first row of "Wartet auf dich" is filled; card buttons are outline (due: %s)', async (due) => {
  states = [{ brick: 'events', line: { kind: 'missing', count: due ? 2 : 0, field: 'image' }, due }]
  toReview = 2
  stopped.value = [{ entry: 'e5', brick: 'events', at: Date.UTC(2026, 9, 15, 6), mine: true, by: { self: true }, title: null, titleText: '„Lesung“ ging nicht online', cause: null, causeText: 'Seine Zeit war schon vorbei.' }]
  const wrapper = await page()
  const filled = wrapper.findAll('[data-slot="button"]').filter((b) => b.attributes('data-variant') === 'default')
  expect(filled.map((b) => b.text())).toEqual(['Öffnen'])
  expect(wrapper.find('li[data-test="to-review"] [data-slot="button"]').attributes('data-variant')).toBe('outline')
  const events = section(wrapper, 'events')
  expect(events.findAll('button[data-slot="button"]').map((b) => b.attributes('data-variant'))).toEqual(['outline', 'outline'])
  expect(events.findAll('[data-slot="badge"]').some((b) => b.text() === 'Fällig')).toBe(due)
  expect(section(wrapper, 'hours').get('button[data-slot="button"]').attributes('data-variant')).toBe('outline')
  wrapper.unmount()
  toReview = 0
  stopped.value = []
})

// Wrong behaviour caught: unsaved input of a week's sheet (`period:<brick>:<start>`) links to Content with that key as
// an entry id, a page that does not exist. The row opens the sheet of that week.
test('unsaved input of a week opens that week\'s sheet', async () => {
  const key = 'ginko:draft:v1:linde:u1:period:lunch:2026-10-12'
  localStorage.setItem(key, JSON.stringify({ v: 1, savedAt: Date.now(), baseRev: 0, locale: 'de', fields: { dishes: 'Suppe' }, brick: 'lunch' }))
  states = []
  const wrapper = await page()
  const tile = wrapper.get('li[data-test="unsaved"]')
  expect(tile.find('a').exists()).toBe(false)
  try {
    await tile.get('button').trigger('click')
    await flushPromises()
    const sheet = wrapper.get('[data-test="sheet"]')
    expect([sheet.attributes('data-brick'), sheet.attributes('data-task'), sheet.attributes('data-period')]).toEqual(['lunch', 'thisWeek', '2026-10-12'])
  } finally {
    wrapper.unmount()
    localStorage.removeItem(key)
  }
})

// Wrong behaviour caught: an owner or admin with no area that has a task they may do gets an empty Today instead of
// Content, or a staff member in the same place is sent to a Content they may not use.
test.each<[boolean, unknown[] | null]>([
  [true, ['/s/linde/all', { replace: true }]],
  [false, null],
])('no task on Today: manager %s lands on %j', async (isManager, target) => {
  manager = isManager
  may = () => false
  states = []
  navigateTo.mockClear()
  const wrapper = await page()
  expect(navigateTo.mock.calls[0] ?? null).toEqual(target)
  wrapper.unmount()
  manager = true
  may = () => true
})

// Wrong behaviour caught: staff see a tile about proposals they cannot approve, or managers see "0 waiting".
test.each<[boolean, number | undefined, string | null]>([
  [true, 2, '2 Änderungen warten auf dein Ja'],
  [true, 1, '1 Änderung wartet auf dein Ja'],
  [true, 0, null],
  [false, 3, null],
])('manager %s with %s proposals: %s', async (isManager, count, text) => {
  manager = isManager
  toReview = count
  states = []
  const wrapper = await page()
  const tile = wrapper.find('li[data-test="to-review"]')
  expect(tile.exists() ? tile.get('p').text() : null).toBe(text)
  if (text) expect([tile.get('a').text(), tile.get('a').attributes('href')]).toEqual(['Prüfen', '/s/linde/changes'])
  wrapper.unmount()
  manager = true
  toReview = 0
})

// Wrong behaviour caught: while the areas' state loads, "Wartet auf dich" says "nothing needs you" and then changes its
// mind; or the verdict sentence with a count and the "Fällig:" links stays beside the rows that now say it (slice 5).
test('"Wartet auf dich" waits for the state of the areas before it says nothing needs you', async () => {
  states = undefined
  const wrapper = await page()
  const group = () => wrapper.get('section[aria-labelledby="today-waiting"]')
  expect(group().find('[data-slot="skeleton"]').exists()).toBe(true)
  expect(group().text()).not.toContain('Heute braucht dich nichts.')
  wrapper.unmount()
  states = []
  const loaded = await page()
  expect(loaded.get('section[aria-labelledby="today-waiting"]').text()).toBe('Wartet auf dichHeute braucht dich nichts.')
  expect(loaded.find('[data-test="verdict"]').exists()).toBe(false)
  expect(loaded.findAll('h2').map((h) => h.text())).toEqual(['Wartet auf dich', 'Schnell ändern', 'Passiert von selbst'])
  loaded.unmount()
})

// Slice 5, "Wartet auf dich" row 1. Wrong behaviour caught: a stopped plan is not the first row, or it does not say who
// planned it and that the website did not change.
test.each<[string, Record<string, unknown>, string]>([
  ['another person\'s plan', { mine: false, by: { kind: 'member', name: 'Kim' } }, 'Geplant von Kim. Die Website ist wie vorher.'],
  ['the reader\'s own plan', { mine: true, by: { self: true } }, 'Von dir geplant. Die Website ist wie vorher.'],
])('a stopped plan is the first row, with who planned it: %s', async (_name, who, line) => {
  states = []
  toReview = 2
  stopped.value = [{ entry: 'e5', brick: 'events', at: 1, title: null, titleText: '„Lesung“ ging nicht online', cause: null, causeText: 'Seine Zeit war schon vorbei.', ...who }]
  const wrapper = await page()
  const rows = wrapper.findAll('section[aria-labelledby="today-waiting"] li')
  expect(rows.map((r) => r.attributes('data-test'))).toEqual(['not-live', 'to-review'])
  expect(rows[0]!.findAll('p').map((p) => p.text())).toEqual(['„Lesung“ ging nicht online', 'Seine Zeit war schon vorbei.', line])
  wrapper.unmount()
  toReview = 0
  stopped.value = []
})

// Wrong behaviour caught: a person with no task on Today (staff, so no redirect) loses a stopped plan they made in
// Content, because the group shows only with areas; or without anything waiting gets two "nothing" texts.
test('without areas, "Wartet auf dich" shows only when something waits', async () => {
  manager = false
  may = () => false
  states = []
  stopped.value = [{ entry: 'e5', brick: 'events', at: 1, mine: true, by: { self: true }, title: null, titleText: '„Lesung“ ging nicht online', cause: null, causeText: 'Grund' }]
  try {
    const wrapper = await page()
    expect(wrapper.findAll('section[aria-labelledby="today-waiting"] li').map((r) => r.attributes('data-test'))).toEqual(['not-live'])
    expect(wrapper.text()).toContain('Für dich gibt es hier noch keine Aufgaben.')
    wrapper.unmount()
    stopped.value = []
    const empty = await page()
    expect(empty.find('section[aria-labelledby="today-waiting"]').exists()).toBe(false)
    empty.unmount()
  } finally {
    manager = true
    may = () => true
    stopped.value = []
  }
})

// Slice 5, "Passiert von selbst". Wrong behaviour caught: "Seit gestern" reads from another time than the start of
// yesterday in the site's zone, shows the person's own presses (no `notMine`) or more than five rows, loses the day
// labels, or drops who said yes to the person's own request (paper, judged by 5).
test('"Seit gestern": since the start of yesterday in the site\'s zone, not the own presses, under Heute and Gestern', async () => {
  states = []
  recentRows = [
    { _id: 'c1', at: Date.UTC(2026, 9, 15, 8), brick: 'events', sentence: '„Lesung“ ist online gegangen', who: { kind: 'system' }, agent: null },
    { _id: 'c2', at: Date.UTC(2026, 9, 14, 16), brick: 'events', sentence: '„Konzert“: Bild geändert', who: { self: true }, approver: { kind: 'member', name: 'Kim' }, agent: null },
  ]
  try {
    const wrapper = await page()
    // 14 Oct 00:00 in Vienna (summer time) is 13 Oct 22:00 UTC.
    expect(recentArgs).toEqual({ site: 'linde', since: Date.UTC(2026, 9, 13, 22), limit: 5, notMine: true })
    const since = wrapper.get('section[aria-labelledby="today-since"]')
    expect(since.findAll('h4').map((h) => h.text())).toEqual(['Heute', 'Gestern'])
    expect(since.findAll('[data-test="since-row"]').map((row) => row.findAll('p').map((p) => p.text()))).toEqual([
      ['„Lesung“ ist online gegangen Veranstaltungen', 'System'],
      ['„Konzert“: Bild geändert Veranstaltungen', 'Du · Ja: Kim'],
    ])
    expect(since.get('a').attributes('href')).toBe('/s/linde/changes')
    wrapper.unmount()
    recentRows = []
    const empty = await page()
    expect(empty.get('section[aria-labelledby="today-since"]').text()).toContain('Seit gestern ist nichts passiert.')
    empty.unmount()
    // Review R3: the read stopped before yesterday. Never "nothing happened"; one line points to Changes, under the rows.
    recentMore = true
    const cut = await page()
    const cutSince = cut.get('section[aria-labelledby="today-since"]')
    expect([cutSince.text().includes('Seit gestern ist nichts passiert.'), cutSince.get('[data-test="since-more"]').text()]).toEqual([false, 'Mehr steht unter „Änderungen“.'])
    cut.unmount()
  } finally {
    recentRows = []
    recentMore = false
  }
})

// Wrong behaviour caught: "Als Nächstes" lists every planned thing (a long page) or offers "Alle {n} zeigen" instead of
// the link to Changes.
test('"Als Nächstes" shows the next five planned things and links to Changes for the rest', async () => {
  states = []
  plannedRows = Array.from({ length: 7 }, (_, i) => ({ key: `p${i}`, kind: 'online', day: `2099-01-0${i + 1}`, title: `Plan ${i}`, brick: 'events', entry: `e${i}` }))
  try {
    const wrapper = await page()
    const next = wrapper.get('section[aria-labelledby="today-next"]')
    expect([next.get('h3').text(), next.findAll('li[data-planned]').length]).toEqual(['Als Nächstes', 5])
    expect(next.text()).not.toContain('Alle 7 zeigen')
    const link = wrapper.get('section[aria-labelledby="today-auto"]').findAll('a').find((a) => a.text() === 'Alles Geplante unter Änderungen')
    expect(link?.attributes('href')).toBe('/s/linde/changes')
    wrapper.unmount()
  } finally {
    plannedRows = []
  }
})

// Slice 5, row 5. Wrong behaviour caught: a due area is only a badge on its card, so nothing at the top says what is
// due; or the row's button is not the area's first task.
test('a due area is a row with its status line and its first task', async () => {
  states = [{ brick: 'events', line: { kind: 'missing', count: 2, field: 'image' }, due: true }]
  const wrapper = await page()
  const row = wrapper.get('section[aria-labelledby="today-waiting"] li[data-test="due"]')
  expect(row.get('p').text()).toBe('Veranstaltungen: 2 Einträge ohne Bild')
  const button = row.get('button')
  expect([button.text(), button.attributes('data-variant')]).toEqual(['Veranstaltung hinzufügen', 'default'])
  await button.trigger('click')
  await flushPromises()
  expect(wrapper.get('[data-test="sheet"]').attributes('data-task')).toBe('add')
  wrapper.unmount()
})

// Slice 5, row 6. Wrong behaviour caught: the drafts line counts wrong or with a wrong plural, hides behind "{n} weitere",
// does not open the rows in place, or a card still lists its drafts; an owner loses the drafts others prepared, or staff
// see someone else's draft under „Von dir“.
test.each<[string, boolean, string, number]>([
  ['an owner, every draft', true, 'Noch nicht online: 3 Entwürfe und 1 unveröffentlichte Änderung', 4],
  ['staff, their own', false, 'Von dir, noch nicht online: 2 Entwürfe und 1 unveröffentlichte Änderung', 3],
])('the drafts line is the last row and opens its rows in place: %s', async (_name, isManager, text, count) => {
  manager = isManager
  states = []
  stopped.value = Array.from({ length: 6 }, (_, i) => ({ entry: `e${i}`, brick: 'events', at: i, mine: true, by: { self: true }, title: null, titleText: `„Plan ${i}“ ging nicht online`, cause: null, causeText: 'Grund' }))
  lunchWeeks = [{ week: '2026-10-19', state: 'draft', own: true }, { week: '2026-10-26', state: 'draft', own: true }, { week: '2026-11-02', state: 'draft' }, { week: '2026-10-12', state: 'live', pending: { own: true, since: 2 } }]
  try {
    const wrapper = await page()
    const group = wrapper.get('section[aria-labelledby="today-waiting"]')
    expect(group.findAll('li[data-test="not-live"]')).toHaveLength(5)
    expect(group.find('[data-test="waiting-more"]').text()).toBe('1 weitere')
    const line = group.get('[data-test="own-drafts"]')
    expect(line.get('p').text()).toBe(text)
    const toggle = line.get('button')
    expect([toggle.text(), toggle.attributes('aria-expanded')]).toEqual(['Zeigen', 'false'])
    expect(wrapper.find('[data-test="today-drafts"]').exists()).toBe(false)
    await toggle.trigger('click')
    expect([toggle.text(), toggle.attributes('aria-expanded')]).toEqual(['Verbergen', 'true'])
    expect(group.findAll('[data-test="today-drafts"] li')).toHaveLength(count)
    expect(wrapper.findAll('section[data-card] [data-test="today-drafts"]')).toHaveLength(0)
    wrapper.unmount()
  } finally {
    manager = true
    stopped.value = []
    lunchWeeks = []
  }
})

// Slice 5, F1: the cook sent this week's lunch menu for a yes. Wrong behaviour caught: the owner, who can say yes, sees it
// three times (the review row, a due row and the drafts line), or the card does not say that it waits for them; the
// cook's view of the same state changes.
// Review R2: the same for a request the owner's agent made through her own key (`mine`, and hers to decide).
test.each<[string, boolean, Record<string, unknown>, string, string | null]>([
  ['the owner, who decides', true, { decide: true }, 'Diese Woche wartet auf dein Ja. Nächste Woche ist ein Entwurf.', 'Noch nicht online: 1 Entwurf'],
  ['the owner, whose agent asked', true, { by: 'owner', mine: true, decide: true }, 'Diese Woche wartet auf dein Ja. Nächste Woche ist ein Entwurf.', 'Noch nicht online: 1 Entwurf'],
  ['the cook, who asked', false, { mine: true }, 'Diese Woche ist eingetragen, aber noch nicht online. Nächste Woche ist ein Entwurf.', null],
])('a week that waits for a yes is one row: %s', async (_name, isManager, asker, status, drafts) => {
  manager = isManager
  toReview = isManager ? 1 : undefined
  // sites.today: due for neither (rule 4, F1).
  states = []
  const request = { op: 'publish', id: 'p1', by: 'cook', at: 1, ...asker }
  ownOpen = asker.mine ? [{ _id: 'p1', op: 'publish', entry: 'w0', brick: 'lunch', via: isManager ? 'agent' : 'ui', task: 'lunch.thisWeek', createdAt: 1, msg: null, sentence: 'Mittagsmenü' }] : []
  lunchWeeks = [{ week: '2026-10-12', state: 'draft', own: !isManager, requests: [request] }, { week: '2026-10-19', state: 'draft' }]
  try {
    const wrapper = await page()
    const group = wrapper.get('section[aria-labelledby="today-waiting"]')
    expect(group.findAll('li[data-test="to-review"]')).toHaveLength(isManager ? 1 : 0)
    expect(group.findAll('li[data-test="due"]')).toHaveLength(0)
    expect(section(wrapper, 'lunch').get('[data-test="status"]').text()).toBe(status)
    const line = group.find('[data-test="own-drafts"]')
    expect(line.exists() ? line.get('p').text() : null).toBe(drafts)
    if (line.exists()) {
      await line.get('button').trigger('click')
      expect(group.findAll('[data-test="today-drafts"] li')).toHaveLength(1)
    }
    wrapper.unmount()
  } finally {
    manager = true
    toReview = 0
    ownOpen = []
    lunchWeeks = []
  }
})

// Wrong behaviour caught: the drafts line opens every row at once (a long page), cuts them without saying how many are
// left, or "{n} weitere" does not show the rest.
test('the drafts line opens at most ten rows, then "{n} weitere"', async () => {
  states = []
  lunchWeeks = Array.from({ length: 12 }, (_, i) => ({ week: `2027-01-${String(i + 1).padStart(2, '0')}`, state: 'draft', own: true }))
  try {
    const wrapper = await page()
    const line = wrapper.get('[data-test="own-drafts"]')
    expect(line.get('p').text()).toBe('Noch nicht online: 12 Entwürfe')
    await line.get('button').trigger('click')
    const rows = () => wrapper.findAll('#own-drafts-rows [data-test="today-drafts"] li')
    expect(rows()).toHaveLength(10)
    expect(wrapper.find('#own-drafts-rows a[href="/s/linde/all/lunch"]').exists()).toBe(false)
    await wrapper.get('[data-test="drafts-more"]').trigger('click')
    expect(rows()).toHaveLength(12)
    expect(wrapper.find('[data-test="drafts-more"]').exists()).toBe(false)
    wrapper.unmount()
  } finally {
    lunchWeeks = []
  }
})

// Slice 6 Part B, "Today, the card of a single": every change with an end that holds today is one line (datedLines),
// with "Aufheben" or "Jetzt beenden" when the person holds a task that may lift it (rule 4, `lift` from the server).
// Wrong behaviour caught: the page says "closed today" twice (status and line), the reason is lost, "Heute geschlossen"
// is offered on a day closed already (rule 3), the lift sends no task or the wrong change, a person who may not lift
// sees a button, a yearly season offers "Jetzt beenden", or the green "open" card shows on a closed day.
test('a today-only change that holds is one line with its reason and "Aufheben"; the press is not offered', async () => {
  states = [{ brick: 'hours', line: { kind: 'rule', rule: 'opening-hours', today: { closed: true } }, due: false }]
  hoursHolding = [{ id: 'c1', from: TODAY, until: TODAY, name: 'Krankheit', values: { closed: true }, lift: { task: 'hours.closedToday' } }]
  const wrapper = await page()
  const hours = section(wrapper, 'hours')
  expect(hours.findAll('[data-test="dated-today-text"]').map((x) => x.text())).toEqual(['Heute geschlossen · Krankheit'])
  expect(hours.text().split('Heute geschlossen').length - 1).toBe(1)
  expect(hours.findAll('button').map((b) => b.text())).toEqual(['Aufheben', 'Urlaub oder Ruhetag eintragen'])
  expect(hours.attributes('data-tint')).toBeUndefined()
  await hours.findAll('button').find((b) => b.text() === 'Aufheben')!.trigger('click')
  await flushPromises()
  expect(cancelChange).toHaveBeenCalledWith('c1', 'hours.closedToday', 'taken')
  wrapper.unmount()
  hoursHolding = []
  cancelChange.mockClear()
})

test.each<[string, Record<string, unknown>, HoursToday, string, string | null]>([
  ['a closure of some days, the person may lift', { id: 'c2', from: '2026-10-12', until: '2026-10-20', name: 'Betriebsurlaub', values: { closed: true }, lift: {} }, { closed: true }, 'Betriebsurlaub · bis 20. Okt.', 'Jetzt beenden'],
  ['the same without a task that may lift it: the line without a button', { id: 'c2', from: '2026-10-12', until: '2026-10-20', name: 'Betriebsurlaub', values: { closed: true } }, { closed: true }, 'Betriebsurlaub · bis 20. Okt.', null],
  // Round Q-15: Today never ends a yearly change (it would go for every year); the entry form does.
  ['a yearly one that holds: the line without a button', { id: 'c3', from: '2026-10-01', until: '2026-10-31', yearly: true, name: 'Herbstruhe', values: { closed: true }, lift: {} }, { closed: true }, 'Herbstruhe · bis 31. Okt.', null],
  // Round Q-21: a longer change without a name is named by its fields, not by its values.
  ['a closure of some days without a name: named by its field', { id: 'c4', from: '2026-10-12', until: '2026-10-20', values: { closed: true }, lift: {} }, { closed: true }, 'Geschlossen · bis 20. Okt.', 'Jetzt beenden'],
])('the Today line: %s', async (_name, held, today, line, button) => {
  states = [{ brick: 'hours', line: { kind: 'rule', rule: 'opening-hours', today }, due: false }]
  hoursHolding = [held]
  const wrapper = await page()
  const hours = section(wrapper, 'hours')
  const lines = hours.findAll('[data-test="dated-today"]')
  expect(lines.map((x) => x.get('[data-test="dated-today-text"]').text())).toEqual([line])
  expect(lines[0]!.findAll('button').map((b) => b.text())).toEqual(button ? [button] : [])
  expect(hours.get('[data-test="status"]').text()).toBe('Heute geschlossen')
  wrapper.unmount()
  hoursHolding = []
})

// Round Q-13, Q-14. Wrong behaviour caught: after "Jetzt beenden" the focus stays on a button that is gone (a screen
// reader user lands at the top of the page), the question is announced as a status while the confirm button says
// nothing of it, "Abbrechen" drops the focus, after the end the focus is lost instead of on the card, or a lift button
// does not say which line it lifts.
test('"Jetzt beenden" on Today: the focus goes to the confirm, back on Abbrechen, to the card after the end', async () => {
  states = [{ brick: 'hours', line: { kind: 'rule', rule: 'opening-hours', today: { closed: true } }, due: false }]
  hoursHolding = [
    { id: 'c1', from: TODAY, until: TODAY, name: 'Krankheit', values: { closed: true }, lift: { task: 'hours.closedToday' } },
    { id: 'c2', from: '2026-10-12', until: '2026-10-20', name: 'Betriebsurlaub', values: { closed: true }, lift: {} },
  ]
  const wrapper = await page(document.body)
  const hours = section(wrapper, 'hours')
  const described = (b: { attributes: (n: string) => string | undefined }) => document.getElementById(b.attributes('aria-describedby') ?? '')?.textContent
  const lines = () => hours.findAll('[data-test="dated-today"]')
  expect(lines().map((l) => described(l.get('button')))).toEqual(['Heute geschlossen · Krankheit', 'Betriebsurlaub · bis 20. Okt.'])
  const end = () => lines()[1]!
  await end().get('button').trigger('click')
  await flushPromises()
  const confirm = end().findAll('button').find((b) => b.text() === 'Jetzt beenden')!
  expect(document.activeElement).toBe(confirm.element)
  expect(described(confirm)).toBe('Diese Änderung jetzt beenden? Die Website zeigt dann wieder den normalen Wert. Das lässt sich nicht rückgängig machen.')
  expect(end().find('[role="status"]').exists()).toBe(false)
  await end().findAll('button').find((b) => b.text() === 'Abbrechen')!.trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(end().get('button').element)
  await end().get('button').trigger('click')
  await flushPromises()
  await end().findAll('button').find((b) => b.text() === 'Jetzt beenden')!.trigger('click')
  await flushPromises()
  expect(cancelChange).toHaveBeenCalledWith('c2', undefined, 'ended')
  expect(document.activeElement).toBe(document.getElementById('b-hours'))
  wrapper.unmount()
  hoursHolding = []
  cancelChange.mockClear()
})

// Round Q-16. Wrong behaviour caught: the season stands above today's closure, though the closure (the newer start) is
// what the website shows.
test('the lines of one card: the newest start first', async () => {
  states = [{ brick: 'hours', line: { kind: 'rule', rule: 'opening-hours', today: { closed: true } }, due: false }]
  hoursHolding = [
    { id: 'c3', from: '2026-10-01', until: '2026-10-31', yearly: true, name: 'Herbstruhe', values: { closed: true } },
    { id: 'c1', from: TODAY, until: TODAY, name: 'Krankheit', values: { closed: true } },
    { id: 'c2', from: '2026-10-12', until: '2026-10-20', name: 'Betriebsurlaub', values: { closed: true } },
  ]
  const wrapper = await page()
  expect(section(wrapper, 'hours').findAll('[data-test="dated-today-text"]').map((x) => x.text())).toEqual(['Heute geschlossen · Krankheit', 'Betriebsurlaub · bis 20. Okt.', 'Herbstruhe · bis 31. Okt.'])
  wrapper.unmount()
  hoursHolding = []
})

// "The buttons wait for the entries": before entries.ofBricks answers, Today cannot know whether a today-only press is
// already entered (rule 3). Wrong behaviour caught: the press is open before that, so a second tap sends it again.
test('a task with a day waits for the entries before it can be pressed', async () => {
  states = []
  entriesLoaded = false
  const wrapper = await page()
  const press = section(wrapper, 'hours').findAll('button').find((b) => b.text() === 'Heute geschlossen')!
  expect(press.attributes('disabled')).toBeDefined()
  wrapper.unmount()
  entriesLoaded = true
  const loaded = await page()
  expect(section(loaded, 'hours').findAll('button').find((b) => b.text() === 'Heute geschlossen')!.attributes('disabled')).toBeUndefined()
  loaded.unmount()
})

// Keep: without a change that holds, the hours line stands under the heading as one sentence, also where the times
// stand large.
test('an open day keeps its one hours line and the green card', async () => {
  states = [{ brick: 'hours', line: { kind: 'rule', rule: 'opening-hours', today: { ranges: [['11:30', '14:30'], ['17:30', '22:00']] } }, due: false }]
  hoursEntry = {}
  const open = await page()
  expect(section(open, 'hours').get('[data-test="status"]').text()).toBe('Heute geöffnet 11:30–14:30, 17:30–22:00')
  expect(section(open, 'hours').attributes('data-tint')).toBe('')
  expect(section(open, 'hours').find('[data-test="dated-today"]').exists()).toBe(false)
  open.unmount()
})

// Wrong behaviour caught: a public holiday shows a bare "closed" without its name, or a day with no hours entered
// shows nothing although the section is due.
test.each<[string, HoursToday, boolean, string]>([
  ['a public holiday names it', { closed: true, reason: { de: 'Nationalfeiertag', en: 'Austrian National Day' } }, false, 'Heute geschlossen · Nationalfeiertag'],
  ['no hours for today is due', { unknown: true }, true, 'Für heute sind keine Öffnungszeiten eingetragen.'],
])('hours line: %s', async (_name, today, due, text) => {
  states = [{ brick: 'hours', line: { kind: 'rule', rule: 'opening-hours', today }, due }]
  hoursEntry = {}
  const wrapper = await page()
  const line = section(wrapper, 'hours').get('[data-test="status"]')
  expect(line.text()).toBe(text)
  expect(line.classes().includes('text-warning')).toBe(due)
  wrapper.unmount()
})

// Wrong behaviour caught: two stopped changes of one entry share the entry as their key, so Vue mixes up their tiles when
// the list changes (one tile per entry instead of one per change).
test('two stopped changes of one entry are two tiles, keyed by the change', async () => {
  states = []
  const row = (id: string, day: string) => ({
    entry: 'e1', brick: 'events', at: 1, change: { id, from: day },
    title: null, titleText: `„Lesung“: Änderung ab ${day} wurde nicht übernommen`, cause: null, causeText: `Grund ${id}`,
  })
  stopped.value = [row('c1', '1. November'), row('c2', '8. November')]
  const wrapper = await page()
  expect(['Grund c1', 'Grund c2'].map((cause) => wrapper.text().includes(cause))).toEqual([true, true])
  // The row's id is its key in the list (TodayWaiting).
  expect(wrapper.findComponent({ name: 'TodayWaiting' }).props('rows').map((row: { id: string }) => row.id)).toEqual(['s-c1', 's-c2'])
  wrapper.unmount()
  stopped.value = []
})

// The restaurant template's lunch brick (gastro preset) on Today for a person who holds some of its period tasks (review
// of slice 2: the e2e "a person with only this week" went when the demo's kitchen got all of lunch, ruling 10). Wrong
// behaviour caught: Today offers a period task the person does not hold, or hides one they hold.
test.each<[string, string[], string[]]>([
  ['only this week', ['thisWeek'], ['Mittagsmenü dieser Woche']],
  ['only next week', ['nextWeek'], ['Nächste Woche eintragen']],
  ['both weeks', ['thisWeek', 'nextWeek'], ['Mittagsmenü dieser Woche', 'Nächste Woche eintragen']],
])('the lunch card holds the period tasks the person holds: %s', async (_name, held, buttons) => {
  siteSchema = serializeSchema(restaurantTemplate)
  may = (brick, task) => brick === 'lunch' && held.includes(task.id)
  const wrapper = await page()
  const labels = section(wrapper, 'lunch').findAll('button').map((b) => b.text())
  expect(labels.filter((label) => ['Mittagsmenü dieser Woche', 'Nächste Woche eintragen'].includes(label))).toEqual(buttons)
  expect(wrapper.findAll('section[aria-labelledby^="b-"]').map((sec) => sec.attributes('aria-labelledby'))).toEqual(['b-lunch'])
  wrapper.unmount()
  siteSchema = schema
  may = () => true
})
