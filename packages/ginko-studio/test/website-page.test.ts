// @vitest-environment happy-dom
// The website view (slice 6): the site as it is online in the frame, outlines on what the person may change, a panel
// for the clicked entry with the person's tasks, and the address that keeps the page, the language and the entry.
// The German catalog is the real one; Nuxt's auto-imports become globals, Convex and the frame are replaced.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import * as vue from 'vue'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { collection, defineSite, f, serializeSchema, single } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import WebsitePage from '../app/pages/s/[site]/website/index.vue'

const { computed, defineComponent, h, nextTick, onMounted, reactive, ref, Suspense, watch, watchEffect } = vue
Object.entries({ computed, nextTick, onMounted, reactive, ref, watch, watchEffect, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const site = (bare = false, out = false) => serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/', en: '/en' } },
  bricks: {
    menu: collection({
      label: 'Speisekarte', max: 50, order: 'manual', listing: { title: 'name' },
      fields: { name: f.text('Name'), price: f.money('Preis'), ...(out ? { soldOut: f.boolean('Aus', { optional: true, default: false }) } : {}) },
      tasks: bare ? undefined : [
        ...(out ? [{ id: 'soldOut', label: 'Gericht heute aus', kind: 'edit', fields: [], set: { soldOut: true }, when: { from: '@today', until: '@today' } } as const] : []),
        { id: 'add', label: 'Gericht hinzufügen', kind: 'create' },
        { id: 'remove', label: 'Gericht entfernen', kind: 'remove' },
        { id: 'edit', label: 'Gericht bearbeiten', kind: 'edit', fields: ['name', 'price'] },
        { id: 'price', label: 'Preis ändern', kind: 'edit', fields: ['price'] },
      ],
    }),
    hours: single({ label: 'Öffnungszeiten', fields: { note: f.text('Hinweis', { optional: true }) }, tasks: [{ id: 'note', label: 'Hinweis ändern', kind: 'edit', fields: ['note'] }] }),
    events: collection({ label: 'Veranstaltungen', max: 50, order: 'manual', listing: { title: 'name' }, fields: { name: f.text('Name') }, tasks: [{ id: 'add', label: 'Veranstaltung hinzufügen', kind: 'create' }] }),
    contact: single({ label: 'Kontakt', fields: { phone: f.text('Telefon', { optional: true }) } }),
  },
}))
/** The site the page shows; `site(true)`: a model without any task; `site(false, true)`: the menu has „Gericht heute aus“. */
let schema = site()
const contact = { _id: 'c1', bundleId: 'contact', brick: 'contact', kind: 'single', order: 0, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: { phone: '+43 1 000' } }
const dish = { _id: 'd1', bundleId: 'menu/gericht-a', brick: 'menu', kind: 'item', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: { name: { de: 'Gericht A' }, price: 1450 } }
const bundle = { format: 3, site: 'restaurant', locale: 'de', bricks: {} }

let manager = true
/** The tasks a person with a role holds (`brick.task`). */
let held = new Set<string>()
vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useSiteData', async () => ({
  slug: ref('restaurant'), schema: ref(schema), site: ref({ slug: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, release: 1 }),
  main: ref('de'), today: ref('2026-10-15'), isManager: ref(manager),
  may: (brick: string, task: { id: string }) => manager || held.has(`${brick}.${task.id}`), needsYes: () => false,
  bricks: computed(() => Object.entries(schema.bricks)),
}))
const route = reactive({ path: '/s/restaurant/website', query: {} as Record<string, string> })
const replaced: Record<string, string>[] = []
vi.stubGlobal('useRoute', () => route)
vi.stubGlobal('useRouter', () => ({ replace: ({ query }: { query: Record<string, string> }) => { replaced.push(query); route.query = query } }))
vi.stubGlobal('useKeptEntry', (_id: unknown, live: () => unknown) => ({ entry: computed(live), removed: ref(false) }))
/** What `entries.get` knows (others: null, as for a removed entry); `entries.single` knows the contact (others: not filled yet). */
let entries: Record<string, unknown> = { d1: dish }
/** The online bundle per language that has answered; until a language answers, the read keeps its last answer (as Convex does). */
const answered = reactive<Record<string, unknown>>({ de: bundle })
let lastOnline: unknown
/** `entries.get` fails: an error and no data. */
let getFails = false
vi.stubGlobal('useConvexQuery', (fn: unknown, args: unknown) => ({
  data: computed(() => {
    const a = typeof args === 'function' ? args() : args
    if (a === 'skip') return undefined
    if (String(fn) === 'bundle.online') return (lastOnline = answered[(a as { locale: string }).locale] ?? lastOnline)
    if (String(fn) === 'entries.get') return getFails ? undefined : entries[(a as { entry: string }).entry] ?? null
    if (String(fn) === 'entries.single') return (a as { brick: string }).brick === 'contact' ? contact : null
    return undefined
  }),
  error: ref(getFails && String(fn) === 'entries.get' ? new Error('offline') : undefined),
}))
/** `entries.byBundleId`: the frame names an entry by its bundle id, the address by its Convex id (D162). */
vi.stubGlobal('useConvex', () => ({
  query: async (fn: unknown, args: { id?: string }) => (String(fn) === 'entries.byBundleId' ? (Object.values(entries) as { _id: string; bundleId: string }[]).find((e) => e.bundleId === args.id)?._id ?? null : []),
}))
const cancelled: unknown[][] = []
vi.stubGlobal('useOps', () => ({ removeEntry: async () => true, cancelChange: async (...a: unknown[]) => { cancelled.push(a) } }))

/** The screen width matchMedia answers for. */
let width = 1440
vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query)
  const max = /max-width:\s*(\d+)px/.exec(query)
  const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]))
  return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList
})

/** The frame: its props, and a way to send what the site reports. */
const Frame = defineComponent({
  name: 'PreviewPane',
  props: ['site', 'online', 'follow', 'marks', 'path', 'locale', 'entries', 'schema'],
  emits: ['ready', 'mark', 'at', 'navigate'],
  template: '<div data-test="frame"><slot name="header" /><slot name="bar" /></div>',
})
const Sheet = { name: 'TaskSheet', props: ['task', 'entry'], template: '<p data-test="sheet">{{ task.id }} {{ entry?._id ?? "new" }}</p>' }

let wrapper: VueWrapper | undefined
async function open(query: Record<string, string> = {}) {
  route.query = query
  replaced.length = 0
  wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(WebsitePage) }) }), {
    global: { stubs: { PreviewPane: Frame, TaskSheet: Sheet, PickSheet: true, I18nT: true } },
  })
  await flushPromises()
  return wrapper
}
const frame = () => wrapper!.findComponent(Frame)
async function report(event: string, ...args: unknown[]) {
  frame().vm.$emit(event, ...args)
  await flushPromises()
}
const panel = () => wrapper!.find('[data-test="website-panel"]')
const buttons = () => panel().findAll('button[data-slot="button"]').filter((b) => b.attributes('data-variant') !== 'ghost').map((b) => [b.text(), b.attributes('data-variant')])

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  manager = true
  held = new Set()
  entries = { d1: dish }
  for (const l of Object.keys(answered)) delete answered[l]
  answered.de = bundle
  lastOnline = undefined
  width = 1440
  schema = site()
})

// Wrong behaviour caught: a person with a role sees outlines on areas they cannot change (a create task alone gives no
// entry to change), or an owner misses an area.
test.each([
  ['an owner', true, [], ['menu', 'hours', 'events', 'contact']],
  ['a cook with a price task and a create task', false, ['menu.price', 'events.add'], ['menu']],
  ['a person with a remove task only', false, ['menu.remove'], ['menu']],
])('%s gets outlines on the right areas', async (_who, isManager, tasks, bricks) => {
  manager = isManager
  held = new Set(tasks)
  await open()
  expect(frame().props()).toMatchObject({ online: bundle, follow: true, path: '/', locale: 'de', marks: { on: true, bricks } })
})

// Wrong behaviour caught: the panel shows another entry's tasks or the person's create task, the first task is not the
// one filled button, a task opens an empty form instead of that entry's, or the address loses the entry (a reload or
// a shared link opens nothing).
test('a click on a dish opens its panel; a task opens its sheet on that dish', async () => {
  await open()
  await report('mark', 'menu/gericht-a')
  expect(replaced.at(-1)).toEqual({ entry: 'd1' })
  expect(frame().props('marks')).toEqual({ on: true, bricks: ['menu', 'hours', 'events', 'contact'], selected: 'menu/gericht-a' })
  expect(panel().text()).toContain('Speisekarte')
  expect(panel().get('h2').text()).toBe('Gericht A')
  expect(panel().text()).toContain('Online')
  expect(buttons()).toEqual([['Gericht bearbeiten', 'default'], ['Preis ändern', 'outline'], ['Gericht entfernen', 'outline']])
  expect(panel().get('a[href="/s/restaurant/all/menu/d1"]').text()).toBe('In Inhalte öffnen')
  await panel().findAll('button').find((b) => b.text() === 'Preis ändern')!.trigger('click')
  await flushPromises()
  expect(wrapper!.get('[data-test="sheet"]').text()).toBe('price d1')
})

// Wrong behaviour caught: a read that failed leaves an empty panel, so the person waits for tasks that never come.
test('an entry that fails to load: the panel says so and offers a reload', async () => {
  getFails = true
  const reload = vi.fn()
  vi.stubGlobal('reloadNuxtApp', reload)
  await open()
  await report('mark', 'menu/gericht-a')
  expect(panel().text()).toContain('Die Inhalte konnten nicht geladen werden.')
  await panel().findAll('button').find((b) => b.text() === 'Seite neu laden')!.trigger('click')
  expect(reload).toHaveBeenCalledOnce()
  getFails = false
})

describe('the panel says what there is to do', () => {
  // Wrong behaviour caught: an empty panel, or task buttons that lead to an entry that is gone or a form for nothing.
  test.each([
    ['a single not filled yet offers its edit task', { entry: 'hours' }, 'Noch nicht ausgefüllt.', [['Hinweis ändern', 'default']]],
    ['an entry that no longer exists offers nothing', { entry: 'gone' }, 'Diesen Eintrag gibt es nicht mehr.', []],
  ])('%s', async (_name, query, line, tasks) => {
    await open(query)
    expect([panel().text().includes(line), buttons()]).toEqual([true, tasks])
  })

  // A person whose tasks are all in other areas: no task here, and no editor to open (Inhalte does not list the area).
  test('a person without a task for the entry is told so', async () => {
    manager = false
    held = new Set(['events.add'])
    await open({ entry: 'd1' })
    expect([panel().text().includes('Hier kannst du nichts ändern.'), buttons(), panel().find('a[href="/s/restaurant/all/menu/d1"]').exists()]).toEqual([true, [], false])
  })

  // Wrong behaviour caught: an owner told „Hier kannst du nichts ändern.“ on an area without tasks (on a model without
  // any task, on every panel), or a create task alone counted as the right to change another person's entry.
  test.each([
    ['an owner on a single without tasks', true, [], false, { entry: 'contact' }, '/s/restaurant/all/contact'],
    ['an owner on a model without any task', true, [], true, { entry: 'd1' }, '/s/restaurant/all/menu/d1'],
    ['a person with only a create task on an entry they did not make', false, ['menu.add'], false, { entry: 'd1' }, undefined],
  ])('%s', async (_name, isManager, tasks, bare, query, edit) => {
    manager = isManager
    held = new Set(tasks)
    schema = site(bare)
    await open(query)
    const button = panel().findAll('a[data-slot="button"]').find((a) => a.text() === 'Bearbeiten')
    expect([button?.attributes('href'), button?.attributes('data-variant'), panel().text().includes('Hier kannst du nichts ändern.')]).toEqual(edit ? [edit, 'default', false] : [undefined, undefined, true])
    if (edit) expect(panel().text()).not.toContain('In Inhalte öffnen')
  })
})

// Wrong behaviour caught: the address keeps the first page after the frame followed a link (a reload opens another page),
// a link into English keeps the German bundle, the hint shows on a page without outlines, or „Ansehen“ still outlines.
test('the frame keeps the address, the language and the line under the header', async () => {
  await open()
  const line = () => wrapper!.find('[data-test="website-line"]')
  await report('ready', ['marks'])
  await report('at', '/', 3)
  expect(line().text()).toBe('Klick auf einen umrandeten Bereich, um ihn zu ändern.')
  await report('at', '/kontakt', 0)
  expect([replaced.at(-1), line().text()]).toEqual([{ path: '/kontakt' }, 'Auf dieser Seite ist nichts umrandet. Unter „Inhalte“ findest du alles.'])
  await report('navigate', '/en/menu')
  // The English bundle has not answered yet: the frame gets none rather than the German one under an English page.
  expect([replaced.at(-1), frame().props('locale'), frame().props('online')]).toEqual([{ path: '/en/menu', locale: 'en' }, 'en', undefined])
  const english = { ...bundle, locale: 'en' }
  answered.en = english
  await flushPromises()
  expect(frame().props('online')).toEqual(english)
  await wrapper!.findAll('button').find((b) => b.text() === 'Ansehen')!.trigger('click')
  expect([frame().props('marks').on, line().exists()]).toEqual([false, false])
})

// Wrong behaviour caught (W2): the panel appears only on the first click and narrows the frame under the pointer (the
// pointer then sits on another entry), or „Ansehen“ keeps a panel full of task buttons while nothing is outlined.
describe('the panel beside the frame', () => {
  test('from 1024 px the aside is there before a click, and stays when one is selected and closed', async () => {
    await open()
    await report('ready', ['marks'])
    await report('at', '/', 3)
    expect(wrapper!.get('aside').text()).toBe('Klick auf einen umrandeten Bereich, um ihn zu ändern.')
    await report('mark', 'menu/gericht-a')
    expect(wrapper!.get('aside').find('[data-test="website-panel"]').exists()).toBe(true)
    await panel().get('button[aria-label="Schließen"]').trigger('click')
    await flushPromises()
    expect([replaced.at(-1), wrapper!.get('aside').text()]).toEqual([{}, 'Klick auf einen umrandeten Bereich, um ihn zu ändern.'])
  })

  test.each([1440, 820])('„Ansehen“ at %i px shows neither aside nor sheet, and keeps the entry in the address', async (w) => {
    width = w
    await open({ entry: 'd1' })
    await wrapper!.findAll('button').find((b) => b.text() === 'Ansehen')!.trigger('click')
    await flushPromises()
    expect([wrapper!.find('aside').exists(), document.body.querySelector('[data-test="website-panel"]'), route.query.entry]).toEqual([false, null, 'd1'])
  })
})

// Wrong behaviour caught: a phone gets a frame too small to use instead of the way to the public page.
test('a phone gets one line and a link to the public page', async () => {
  width = 375
  await open({ path: '/speisekarte' })
  expect([frame().exists(), wrapper!.text().includes('Die Website-Ansicht braucht einen breiteren Bildschirm.')]).toEqual([false, true])
  expect(wrapper!.get('a[href="https://restaurant.test/speisekarte"]').text()).toContain('Website öffnen')
})

// Wrong behaviour caught (V1): a shared link whose `path` names another host (`@host/…`, `//host`) turns the public link
// and the frame's links into links to that host.
test.each(['@x.example/a', '//x.example'])('the address path %s is not a site path: the start page is used', async (bad) => {
  await open({ path: bad })
  const framePath = frame().props('path')
  wrapper!.unmount()
  width = 375
  await open({ path: bad })
  expect([framePath, wrapper!.findAll('a').map((a) => a.attributes('href')).filter((h) => h?.startsWith('https://'))]).toEqual(['/', ['https://restaurant.test/']])
})

// Wrong behaviour caught (V2): the panel offers „Gericht heute aus“ filled on a dish that is out today already (the server
// refuses the save), where Today's pick list shows the dish as out and offers „Aufheben“.
test('a dish out today: no „Gericht heute aus“, „Gericht heute aus: aufheben“ in its place, and the next task is the filled one', async () => {
  schema = site(false, true)
  entries = { d1: { ...dish, holding: [{ id: 'ch1', from: '2026-10-15', until: '2026-10-15', values: { soldOut: true }, lift: {} }] } }
  cancelled.length = 0
  await open({ entry: 'd1' })
  expect(buttons()).toEqual([['Gericht heute aus: aufheben', 'outline'], ['Gericht bearbeiten', 'default'], ['Preis ändern', 'outline'], ['Gericht entfernen', 'outline']])
  await panel().findAll('button').find((b) => b.text() === 'Gericht heute aus: aufheben')!.trigger('click')
  await flushPromises()
  expect(cancelled).toEqual([['ch1', undefined, 'taken']])
})
