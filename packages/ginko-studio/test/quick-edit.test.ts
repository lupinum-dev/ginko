// @vitest-environment happy-dom
// Schnell ändern with a timed collection: each listed entry has its own "Entfernen". The German catalog is the
// real one; Nuxt's auto-imports become globals, and Convex and the writes are replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { describe, expect, test, vi } from 'vitest'
import { collection, defineSite, f, single } from '@lupinum/ginko/internal'
import { serializeSchema } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import restaurant from '../../../sites/restaurant/ginko.config.ts'
import AllPage from '../app/pages/s/[site]/all/index.vue'
import QuickPage from '../app/pages/s/[site]/index.vue'
import PickSheet from '../app/components/PickSheet.vue'
import { localDraftKey, writeLocalDraft } from '../app/composables/useLocalDraft'

const { computed, defineComponent, h, nextTick, onMounted, reactive, ref, Suspense, watch, watchEffect } = vue
Object.entries({ computed, nextTick, onMounted, reactive, ref, watch, watchEffect, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const notices = serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: {
    notices: collection({
      listing: { title: 'text' },
      label: 'Hinweise', max: 20, order: 'manual',
      fields: { text: f.text('Text'), until: f.date('Gilt bis', { optional: true }) },
      showUntil: { field: 'until' },
      tasks: [{ id: 'remove', label: 'Hinweis entfernen', kind: 'remove' }, { id: 'add', label: 'Hinweis hinzufügen', kind: 'create' }],
    }),
    hours: single({
      label: 'Öffnungszeiten',
      fields: { day: f.date('Tag', { optional: true }), note: f.text('Grund für die Gäste', { optional: true }) },
      tasks: [{ id: 'closedToday', label: 'Heute geschlossen', kind: 'edit', fields: ['day', 'note'], prefill: { day: '@today' } }],
    }),
  },
}))
const notice = (id: string, text: string, until = '2026-10-20') => ({ _id: id, brick: 'notices', kind: 'item', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: { text, until } })
let listed: unknown[] = [notice('e1', 'Heute geschlossen'), notice('e2', 'Neue Karte')]
/** The site the page shows: the notices above, or the restaurant. */
let schema = notices

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
const navigated: unknown[] = []
vi.stubGlobal('navigateTo', (to: unknown) => { navigated.push(to) })
vi.stubGlobal('useToast', () => ({ show: () => {} }))
let manager = false
/** The site row the page shows; `release: null` is a site before its first release. */
let siteRow: Record<string, unknown> = { name: 'Restaurant' }
vi.stubGlobal('useSiteData', async () => ({
  slug: ref('restaurant'), schema: ref(schema), site: ref(siteRow), main: ref('de'), today: ref('2026-10-15'),
  isManager: ref(manager), may: () => true, needsYes: () => false, withYes: ref(new Set<string>()), bricks: computed(() => Object.entries(schema.bricks)),
}))
/** The page's address: Verlauf and the rejection mail link here with ?task=&reopen=. */
const route = reactive({ path: '/s/restaurant', query: {} as Record<string, string> })
vi.stubGlobal('useRoute', () => route)
vi.stubGlobal('useConvexAuth', () => ({ user: ref({ id: 'u1' }) }))
/** The person's own proposals (proposals.mine). */
let own: unknown = { open: [], rejected: [] }
vi.stubGlobal('useKeptEntry', (_id: unknown, live: () => unknown) => ({ entry: computed(live), removed: ref(false) }))
/** Reads that answer with nothing waiting, so "Wartet auf dich" has every source (it waits for all of them). */
/** The entries of Today do not load: `entries.ofBricks` answers with an error and no data. */
let readFails = false
const settled: Record<string, unknown> = { 'sites.today': [], 'entries.stoppedPlans': [], 'proposals.count': 0 }
// The page's live reads: the listed entries, and the one entry a sheet opens on.
vi.stubGlobal('useConvexQuery', (fn: unknown, args: unknown) => ({
  data: String(fn) === 'entries.ofBricks' ? ref(readFails ? undefined : listed) : String(fn) === 'proposals.mine' ? ref(own) : String(fn) in settled ? ref(settled[String(fn)]) : computed(() => {
    const a = typeof args === 'function' ? args() : args
    return String(fn) === 'entries.get' && a !== 'skip' ? listed.find((e) => (e as { _id: string })._id === (a as { entry: string }).entry) : undefined
  }),
  error: ref(String(fn) === 'entries.ofBricks' && readFails ? new Error('offline') : undefined),
}))
// No entry points at these: "Entfernen" removes at once.
vi.stubGlobal('useConvex', () => ({ query: async () => [] }))
// Each removal runs until the test lets it finish.
const finish = new Map<string, () => void>()
/** The task each removal went through (useOps.removeEntry's third argument). */
const removedWith: (string | undefined)[] = []
vi.stubGlobal('useOps', () => ({ removeEntry: (entry: string, _lifeRev: number, task?: string) => { removedWith.push(task); return new Promise<boolean>((resolve) => finish.set(entry, () => resolve(true))) } }))

// Wrong behaviour caught: a read that failed leaves the task buttons disabled and says nothing, so the person waits for
// buttons that never come.
test('entries that fail to load: the buttons wait and the card says why, with a reload', async () => {
  readFails = true
  const hours = notices.bricks.hours!
  schema = { ...notices, bricks: { ...notices.bricks, hours: { ...hours, tasks: [{ id: 'closedToday', label: 'Heute geschlossen', kind: 'edit', fields: [], set: { note: 'zu' }, when: { from: '@today', until: '@today' } }] as never } } }
  const reload = vi.fn()
  vi.stubGlobal('reloadNuxtApp', reload)
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    global: { stubs: { TaskSheet: true, PickSheet: true, I18nT: true, NuxtLink: true } },
  })
  await flushPromises()
  const card = wrapper.get('section[aria-labelledby="b-hours"]')
  expect([card.findAll('button').find((b) => b.text() === 'Heute geschlossen')!.attributes('disabled'), card.text().includes('Die Inhalte konnten nicht geladen werden.')]).toEqual(['', true])
  await card.findAll('button').find((b) => b.text() === 'Seite neu laden')!.trigger('click')
  expect(reload).toHaveBeenCalledOnce()
  wrapper.unmount()
  readFails = false
  schema = notices
})

// Wrong behaviour caught: removing one notice, then another, re-enabled the second's button when the first finished,
// so a second click sent its removal twice.
test('a row\'s "Entfernen" stays disabled while its removal runs, also when another row\'s finishes first', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    global: { stubs: { TaskSheet: true, PickSheet: true, I18nT: true, NuxtLink: true } },
  })
  await flushPromises()
  const removeButton = (title: string) => wrapper.find(`button[aria-label="${title} entfernen"]`)
  await removeButton('Heute geschlossen').trigger('click')
  await flushPromises()
  await removeButton('Neue Karte').trigger('click')
  await flushPromises()
  finish.get('e1')!()
  await flushPromises()
  expect(removeButton('Heute geschlossen').attributes('disabled')).toBeUndefined()
  expect(removeButton('Neue Karte').attributes('disabled')).toBeDefined()
  wrapper.unmount()
})

// Wrong (design V2 guess 11): a tap on a row opens the first edit task in the list ("Text korrigieren"), so the order of
// the buttons decides what a row opens; the standard task is the one with the id `edit`, and without it a row opens nothing.
test.each([
  ['fix first, then edit', [{ id: 'fix', label: 'Text korrigieren', kind: 'edit', pick: true, fields: ['text'] }, { id: 'edit', label: 'Hinweis bearbeiten', kind: 'edit', pick: true, fields: ['text', 'until'] }], 'edit'],
  ['fix only', [{ id: 'fix', label: 'Text korrigieren', kind: 'edit', pick: true, fields: ['text'] }], undefined],
])('a row opens the task `edit` (%s)', async (_name, tasks, opened) => {
  const brick = notices.bricks.notices!
  schema = { ...notices, bricks: { ...notices.bricks, notices: { ...brick, tasks: [...brick.tasks!, ...tasks] as never } } }
  listed = [notice('e1', 'Heute geschlossen')]
  const sheet = { name: 'TaskSheet', props: ['task'], template: '<p data-test="sheet">{{ task.id }}</p>' }
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    global: { stubs: { TaskSheet: sheet, PickSheet: true, I18nT: true, NuxtLink: true } },
  })
  await flushPromises()
  const row = wrapper.get('section[aria-labelledby="b-notices"]').findAll('li button').find((b) => b.text().includes('Heute geschlossen'))
  expect(!!row).toBe(opened !== undefined)
  if (row) {
    await row.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="sheet"]').text()).toBe(opened)
  }
  wrapper.unmount()
  schema = notices
})

// Wrong (design V2 guess 11): a row's "Entfernen" goes through the first remove task in the list, so the order of the
// tasks decides it; the standard task is the one with the id `remove`.
test('a row\'s "Entfernen" is the task `remove`, not the first remove task', async () => {
  const brick = notices.bricks.notices!
  schema = { ...notices, bricks: { ...notices.bricks, notices: { ...brick, tasks: [{ id: 'archive', label: 'Hinweis ablegen', kind: 'remove' }, ...brick.tasks!] } } }
  listed = [notice('e1', 'Heute geschlossen')]
  removedWith.length = 0
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    global: { stubs: { TaskSheet: true, PickSheet: true, I18nT: true, NuxtLink: true } },
  })
  await flushPromises()
  await wrapper.get('button[aria-label="Heute geschlossen entfernen"]').trigger('click')
  await flushPromises()
  expect(removedWith).toEqual(['notices.remove'])
  finish.get('e1')!()
  await flushPromises()
  wrapper.unmount()
  schema = notices
  listed = [notice('e1', 'Heute geschlossen'), notice('e2', 'Neue Karte')]
})

const DAY = 86_400_000
// Wrong behaviour caught: a timed collection of 450 events listed every one, expired ones too: a page of 32,000 px; or
// past 50 expired entries the oldest showed and the rest could not be reached (volume-11); or focus fell to <body>
// when the button went away.
test.each([
  // current, expired, rows before / after "Beendete anzeigen", area link before / after, first expired row shown
  // A list of more than 10 shows its first 5; "Beendete anzeigen" opens the whole current list before them.
  [52, 2, 5, 52, true, true, 'Alt 0'],
  [30, 120, 5, 80, false, true, 'Alt 70'],
])('%i current and %i expired entries: %i rows, then %i', async (current, expiredCount, before, after, linkBefore, linkAfter, firstExpired) => {
  // The expired ones ended one day after another, the last on 2026-09-28 at most: "Alt 119" ended last.
  const ended = (i: number) => new Date(Date.UTC(2026, 5, 1) + i * DAY).toISOString().slice(0, 10)
  listed = [...Array.from({ length: current }, (_, i) => notice(`n${i}`, `Hinweis ${i}`)), ...Array.from({ length: expiredCount }, (_, i) => notice(`x${i}`, `Alt ${i}`, ended(i)))]
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    attachTo: document.body,
    global: { stubs: { TaskSheet: true, PickSheet: true, I18nT: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  })
  await flushPromises()
  const allIn = () => wrapper.find('a[href="/s/restaurant/all/notices"]')
  const titles = () => wrapper.get('section[aria-labelledby="b-notices"]').findAll('li').map((li) => li.find('.font-medium').text())
  expect([titles().length, allIn().exists()]).toEqual([before, linkBefore])
  await wrapper.findAll('button').find((b) => b.text() === `Beendete anzeigen (${expiredCount})`)!.trigger('click')
  expect([titles().length, allIn().exists() && allIn().text(), titles()[Math.min(current, 50)]]).toEqual([after, linkAfter && 'Alle in „Hinweise“ ansehen', firstExpired])
  expect(wrapper.findAll('button').some((b) => b.text().startsWith('Beendete anzeigen'))).toBe(false)
  // These rows open nothing (no edit task, not a manager), so the list takes the focus.
  await nextTick()
  expect(document.activeElement).toBe(wrapper.get('ul').element)
  wrapper.unmount()
})

// Wrong behaviour caught: after a crash or reload the unsaved input waited on this device, but only the entry itself
// offered it, so people had to remember what they had been editing. Another person's or site's input must not show.
test('Heute lists this person\'s unsaved input on this site, newest first, and each row continues where it was typed', async () => {
  listed = []
  const now = Date.now()
  const draft = (site: string, user: string, target: string, minutesAgo: number, extra: { brick?: string; title?: string }) =>
    writeLocalDraft(localDraftKey(site, user, target), { v: 1, savedAt: now - minutesAgo * 60_000, baseRev: 1, locale: 'de', fields: { text: { de: 'x' } }, ...extra })
  draft('restaurant', 'u1', 'e7', 30, { brick: 'notices', title: 'Betriebsurlaub' })
  draft('restaurant', 'u1', 'task:notices.add', 5, { brick: 'notices' })
  draft('restaurant', 'u2', 'e8', 1, { brick: 'notices', title: 'Fremde Eingabe' })
  draft('andere-seite', 'u1', 'e9', 1, { brick: 'notices', title: 'Andere Website' })
  draft('restaurant', 'u1', 'e10', 15 * 24 * 60, { brick: 'notices', title: 'Zu alt' })
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
      global: { stubs: { TaskSheet: { name: 'TaskSheet', props: ['task', 'brickKey'], template: '<div />' }, PickSheet: true, I18nT: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
    })
    await flushPromises()
    const rows = wrapper.findAll('li[data-test="unsaved"]')
    expect(rows.map((li) => li.get('p').text().replace(/ · .*/, ''))).toEqual(['Hinweise: Neuer Eintrag', '„Betriebsurlaub“'])
    expect(rows[1]!.get('a').attributes('href')).toBe('/s/restaurant/all/notices/e7')
    await rows[0]!.get('button').trigger('click')
    expect(wrapper.findComponent({ name: 'TaskSheet' }).props()).toMatchObject({ brickKey: 'notices', task: { id: 'add' } })
    wrapper.unmount()
  } finally {
    localStorage.clear()
  }
})

// Wrong behaviour caught: an owner or admin of a site without quick tasks is sent from Heute to Alles bearbeiten, so they
// never saw the unsaved input of the entries they edit there.
test('Alles bearbeiten lists the unsaved input too; input typed in a quick task\'s sheet stays on Heute', async () => {
  manager = true
  const draft = (target: string, extra: { brick?: string; title?: string }) =>
    writeLocalDraft(localDraftKey('restaurant', 'u1', target), { v: 1, savedAt: Date.now(), baseRev: 1, locale: 'de', fields: { text: { de: 'x' } }, ...extra })
  draft('e7', { brick: 'notices', title: 'Betriebsurlaub' })
  draft('task:notices.add', { brick: 'notices' })
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(AllPage) }) }), {
      global: { stubs: { AllShell: { template: '<div><slot /></div>' }, AllNav: true, RemovedList: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
    })
    await flushPromises()
    const rows = wrapper.get('section[aria-labelledby="local-drafts"]').findAll('li')
    expect(rows.map((li) => [li.find('span').text().replace(/ · .*/, ''), li.get('a').attributes('href')])).toEqual([['„Betriebsurlaub“', '/s/restaurant/all/notices/e7']])
    wrapper.unmount()
  } finally {
    localStorage.clear()
    manager = false
  }
})

// Wrong behaviour caught: the demo site of a new local platform (areas from `ginko-platform dev`, never released) says
// "This site has no areas yet" above its own list of areas, on the first screen a new self-hoster sees.
test.each([
  ['never released, with areas: no connect card', notices, false],
  ['never released, without areas: the connect card', { ...notices, bricks: {} }, true],
])('Alles bearbeiten, %s', async (_name, shownSchema, card) => {
  manager = true
  siteRow = { name: 'Restaurant', release: null }
  schema = shownSchema as typeof notices
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(AllPage) }) }), {
      global: { stubs: { AllShell: { template: '<div><slot /></div>' }, AllNav: true, RemovedList: true, SiteConnect: { template: '<div data-connect />' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
    })
    await flushPromises()
    expect(wrapper.find('[data-connect]').exists()).toBe(card)
    wrapper.unmount()
  } finally {
    manager = false
    siteRow = { name: 'Restaurant' }
    schema = notices
  }
})

describe('the pick list reads `listing`', () => {
  const dishes = serializeSchema(restaurant).bricks.menu!
  const entry = (id: string, data: Record<string, unknown>) => ({ _id: id, brick: 'menu', kind: 'item', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data })
  const entries = [
    entry('a', { category: 'mains', veg: 'vegan', name: { de: 'Linsencurry' }, description: { de: 'Mit Reis' }, price: { amount: 1290 } }),
    entry('b', { category: 'desserts', veg: 'vegetarian', name: { de: 'Strudel' }, description: { de: 'Mit Vanilleeis' }, price: { amount: 690 } }),
  ]

  // Wrong (guess 12): the list is grouped by the first choice field and shows the first money field, so a second
  // choice or money field moved up regroups the list or shows the wrong amount.
  test('groups by listing.group and shows listing.detail beside the name of listing.title', () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    const brick = { ...dishes, listing: { title: 'description', group: 'veg' } }
    const wrapper = mount(PickSheet, { props: { brick, task: dishes.tasks!.find((t) => t.id === 'price')!, entries: entries as never, main: 'de' } })
    expect(wrapper.findAll('h3').map((h) => h.text())).toEqual(['vegetarisch', 'vegan'])
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['Mit Vanilleeis', 'Mit Reis'])
    wrapper.unmount()
  })

  // Rule 3 of slice 6 in the pick list (lead's ruling). Wrong behaviour caught: "Gericht heute aus" offers a dish that
  // is out today already (the server refuses the press), or hides it so nobody can tell why it is missing.
  test('a today-only task shows a dish that is out today as out, without offering it', () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    const today = '2026-10-15'
    const out = { ...entries[0]!, holding: [{ id: 'c1', from: today, until: today, values: { soldOut: true } }] }
    const wrapper = mount(PickSheet, { props: { brick: dishes, task: dishes.tasks!.find((t) => t.id === 'soldOut')!, entries: [out, entries[1]!] as never, main: 'de' } })
    const rows = wrapper.findAll('li')
    expect(rows.map((li) => [li.text().replace(/\s+/g, ' '), li.find('button').exists()])).toEqual([['LinsencurryAus', false], ['Strudel€ 6,90', true]])
    wrapper.unmount()
    // Another task offers it as before.
    const price = mount(PickSheet, { props: { brick: dishes, task: dishes.tasks!.find((t) => t.id === 'price')!, entries: [out] as never, main: 'de' } })
    expect(price.find('li button').exists()).toBe(true)
    price.unmount()
  })
})

// Wrong behaviour caught: a rare task started from the "⋯" menu left the focus on <body> when its sheet closed, so
// keyboard users started over at the top of the page.
test('a task from the "⋯" menu gives the focus back to the menu button when its sheet closes', async () => {
  schema = serializeSchema(restaurant)
  listed = []
  const pick = { name: 'PickSheet', props: ['task'], emits: ['close'], template: '<button type="button" data-test="pick" @click="$emit(\'close\')">{{ task.id }}</button>' }
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
    attachTo: document.body,
    global: { stubs: { TaskSheet: true, PickSheet: pick, I18nT: true, NuxtLink: true } },
  })
  try {
    await flushPromises()
    const trigger = wrapper.get('button[aria-label="Weitere Aufgaben in „Speisekarte“"]')
    ;(trigger.element as HTMLElement).focus()
    await trigger.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.trim() === 'Gericht entfernen')!
    item.click()
    await flushPromises()
    expect(wrapper.get('[data-test="pick"]').text()).toBe('remove')
    await wrapper.get('[data-test="pick"]').trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(trigger.element)
  } finally {
    wrapper.unmount()
    schema = notices
  }
})

describe('own proposals on Schnell ändern', () => {
  const hours = { _id: 'hours1', brick: 'hours', kind: 'single', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: {} }
  const proposal = (over: Record<string, unknown>) => ({
    proposal: 'p1', op: 'save', brick: 'hours', entry: 'hours1', task: 'hours.closedToday', via: 'ui', sentence: 'Hinweis von „Öffnungszeiten“ geändert', msg: null, status: 'open',
    createdAt: Date.UTC(2026, 9, 15, 8), decidedAt: null, decidedBy: null, reason: null, ...over,
  })
  const sheet = { props: ['brickKey', 'task', 'entry', 'reopen'], template: '<p data-test="sheet">{{ brickKey }}.{{ task.id }} on {{ entry?._id }}, reopen {{ reopen }}</p>' }
  async function page() {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
      global: { stubs: { TaskSheet: sheet, PickSheet: true, I18nT: true, NuxtLink: true } },
    })
    await flushPromises()
    return wrapper
  }

  // Wrong behaviour caught: after sending, the cook's card still showed only the old values, so he thought nothing was
  // saved; a rejection was never shown to him, and fixing it meant typing everything again.
  test('a waiting proposal says so; a rejection shows the reason, and Korrigieren opens the task on it', async () => {
    schema = serializeSchema(restaurant)
    listed = [hours]
    own = { open: [proposal({ proposal: 'p2', brick: 'menu', entry: 'm1', task: 'menu.price', sentence: 'Preis von „Saibling“ geändert' })], rejected: [proposal({ status: 'rejected', reason: 'Bitte mit Preis.' })] }
    try {
      const wrapper = await page()
      expect(wrapper.get('[data-test="own-waiting"]').text()).toBe('Preis von „Saibling“ geändert · Wartet auf ein Ja, gesendet 15.10.2026, 10:00.')
      const rejected = wrapper.get('li[data-test="own-rejected"]')
      expect(rejected.text()).toContain('Die Antwort war Nein: „Bitte mit Preis.“')
      // The tile has the action; the hours card keeps a note of it.
      expect(wrapper.get('section[aria-labelledby="b-hours"] [data-test="own-rejected-note"]').text()).toBe('Hinweis von „Öffnungszeiten“ geändert · Die Antwort war Nein, siehe oben.')
      await rejected.get('button').trigger('click')
      expect(wrapper.get('[data-test="sheet"]').text()).toBe('hours.closedToday on hours1, reopen p1')
      wrapper.unmount()

      // The link from Verlauf or the rejection mail opens it at once, and only once.
      route.query = { task: 'hours.closedToday', reopen: 'p1' }
      navigated.length = 0
      const linked = await page()
      expect(linked.get('[data-test="sheet"]').text()).toBe('hours.closedToday on hours1, reopen p1')
      expect(navigated).toEqual([{ path: '/s/restaurant', query: {} }])
      linked.unmount()
    } finally {
      schema = notices
      own = { open: [], rejected: [] }
      route.query = {}
    }
  })
})

// Wrong behaviour caught: on a drafts collection that also expires its entries, a draft sat in the list of what is
// on the website, and nothing on Heute offered to publish it (or, for staff, showed someone else's draft); or an owner
// lost the drafts others prepared.
test('a drafts collection keeps its drafts out of the card; the drafts line lists them, staff only their own', async () => {
  const withDrafts = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: {
      notices: collection({
        listing: { title: 'text' },
        label: 'Hinweise', max: 20, order: 'manual',
        fields: { text: f.text('Text'), until: f.date('Gilt bis', { optional: true }) },
        showUntil: { field: 'until' },
        tasks: [{ id: 'add', label: 'Hinweis hinzufügen', kind: 'create' }],
      }),
    },
  }))
  schema = withDrafts
  const since = Date.parse('2026-10-14T07:00:00Z')
  listed = [
    notice('e1', 'Online'),
    { ...notice('d1', 'Mein Entwurf'), state: 'draft', own: true, since },
    { ...notice('d2', 'Fremder Entwurf'), state: 'draft', since },
  ]
  try {
    const page = () => mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
      global: { stubs: { TaskSheet: true, PickSheet: true, I18nT: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
    })
    /** The card's rows, the drafts line, and the rows under it once opened. */
    const seen = async (wrapper: ReturnType<typeof page>) => {
      const card = wrapper.get('section[aria-labelledby="b-notices"]').findAll('li').map((li) => li.text())
      const line = wrapper.get('[data-test="own-drafts"]')
      await line.get('button').trigger('click')
      return [card, line.get('p').text(), wrapper.findAll('[data-test="today-drafts"] li').map((li) => li.text())]
    }
    const staff = page()
    await flushPromises()
    expect(await seen(staff)).toEqual([['Onlinebis 20.10.2026'], 'Von dir, noch nicht online: 1 Entwurf', ['Mein EntwurfEntwurf seit Mi., 14. Okt., 09:00Veröffentlichen']])
    staff.unmount()

    manager = true
    const owner = page()
    await flushPromises()
    expect(await seen(owner)).toEqual([['Onlinebis 20.10.2026'], 'Noch nicht online: 2 Entwürfe', ['Mein EntwurfEntwurf seit Mi., 14. Okt., 09:00Veröffentlichen', 'Fremder EntwurfEntwurf seit Mi., 14. Okt., 09:00Veröffentlichen']])
    owner.unmount()
  } finally {
    manager = false
    schema = notices
  }
})

// Wrong behaviour caught (P-8): a week's button worked before the entries had loaded, so the sheet opened as an empty
// week: no copy of last week, and the week's own entry came back only as a conflict at the press. An edit of the hours
// opened as an empty sheet over the stored hours.
test.each([
  ['a week, while the entries load', 'lunch', 'Mittagsmenü dieser Woche', undefined, true],
  ['a week, once they are in', 'lunch', 'Mittagsmenü dieser Woche', [], false],
  ['a single, while the entries load', 'hours', 'Andere Zeiten an einzelnen Tagen', undefined, true],
  ['a single, once they are in', 'hours', 'Andere Zeiten an einzelnen Tagen', [], false],
] as const)('a task\'s button waits for the entries (%s)', async (_name, brick, label, entries, waits) => {
  schema = serializeSchema(restaurant)
  listed = entries as never
  try {
    const sheet = { props: ['task'], template: '<p data-test="sheet">{{ task.id }}</p>' }
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(QuickPage) }) }), {
      global: { stubs: { TaskSheet: sheet, PickSheet: true, I18nT: true, NuxtLink: true } },
    })
    await flushPromises()
    const button = wrapper.findAll(`section[aria-labelledby="b-${brick}"] button`).find((b) => b.text() === label)!
    expect(button.attributes('disabled') !== undefined).toBe(waits)
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="sheet"]').exists()).toBe(!waits)
    wrapper.unmount()
  } finally {
    schema = notices
    listed = [notice('e1', 'Heute geschlossen'), notice('e2', 'Neue Karte')]
  }
})
