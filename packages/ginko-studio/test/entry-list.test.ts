// @vitest-environment happy-dom
// The list of a collection (Alles bearbeiten → one area): search runs on the server, so an answer arrives
// after the box changed. The German catalog is the real one; Nuxt's auto-imports become globals, Convex is replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import { collection, defineSite, f } from '@lupinum/ginko/internal'
import { serializeSchema } from '@lupinum/ginko/internal'
import { ConvexError } from 'convex/values'
import { normalizeConvexError } from '@lupinum/better-convex-nuxt/errors'
import { useI18n } from '#imports'
import { shownLabel } from '../app/utils/labels'
import ListPage from '../app/pages/s/[site]/all/[brick]/index.vue'

const { computed, defineComponent, h, nextTick, onBeforeUnmount, ref, Suspense, toValue, watch } = vue
Object.entries({ computed, nextTick, onBeforeUnmount, ref, watch, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const schema = serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: { dishes: collection({ listing: { title: 'title', detail: 'price' }, label: 'Gerichte', max: 500, order: 'manual', showUntil: { field: 'until' }, fields: { title: f.text('Name'), price: f.money('Preis', { optional: true }), until: f.date('Bis', { optional: true }) } }) },
}))
const brick = schema.bricks.dishes!

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('useRoute', () => ({ params: { site: 'restaurant', brick: 'dishes' }, query: {} }))
// The site's currency as layouts/site.vue provides it: this site is in Swiss francs.
vi.stubGlobal('useStudioSite', () => ({ shown: (label: string) => label, currency: () => 'CHF' }))
vi.stubGlobal('useOps', () => ({}))
/** The viewer approves requests (an owner or admin) unless a test says otherwise. */
const isManager = ref(true)
vi.stubGlobal('useSiteData', async () => ({
  slug: ref('restaurant'), schema: ref(schema), site: ref({ slug: 'restaurant' }), main: ref('de'), today: ref('2026-10-15'), isManager,
}))
vi.stubGlobal('allAccess', () => ({ editable: computed(() => [['dishes', brick]]), tasksFor: () => ({ all: true }) }))

// entries.list answers like better-convex: new arguments subscribe again, and the answer arrives later (`answer`).
// With keepPreviousData the last answer stays, marked stale, until then.
const answers: { search?: string }[] = []
const list = { data: ref<unknown>(), pending: ref(true), isStale: ref(false), error: ref<unknown>() }
/** entries.removed (the "Entfernt" section): the test sets its answer. */
const removed = { data: ref<unknown>(), pending: ref(false), isStale: ref(false), error: ref<unknown>() }
vi.stubGlobal('useConvexQuery', (fn: string, args: () => unknown, options?: { keepPreviousData?: boolean }) => {
  if (String(fn) === 'entries.removed') return removed
  if (String(fn) !== 'entries.list') return { data: ref(undefined), pending: ref(false), isStale: ref(false), error: ref() }
  watch(() => JSON.stringify(toValue(args)), (now) => {
    answers.push(JSON.parse(now) as { search?: string })
    if (!options?.keepPreviousData) list.data.value = undefined
    list.isStale.value = list.data.value !== undefined
    list.pending.value = true
    list.error.value = undefined
  }, { immediate: true })
  return list
})
const answer = (page: { rows: { _id: string; title: string; state: string; dates: object; gaps: []; pending?: { since: number }; changes?: { from: string; fields: string[] }[] }[]; total: number }) => {
  list.data.value = page
  list.pending.value = false
  list.isStale.value = false
}
// A failed answer keeps the last data, still stale (better-convex rc.3: isStale covers pending or errored).
const fail = (error: unknown) => {
  list.error.value = error
  list.pending.value = false
  list.isStale.value = list.data.value !== undefined
}
const stubs = { AllShell: { template: '<div><slot /></div>' }, SavedViews: { name: 'SavedViews', props: ['search'], emits: ['update:search'], template: '<input class="views" />' }, TranslationBadges: true, EntryEditor: true, NuxtLink: true }

// Wrong behaviour caught: while a cleared search loads, or when its answer fails, the last (empty) answer hid the
// search box under the person's cursor and said "Noch keine Einträge." for a collection that has entries.
test('clearing a search with no match keeps the search box and shows no empty state while the list loads', async () => {
  vi.useFakeTimers()
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
      global: { mocks: { shownLabel }, stubs },
    })
    await flushPromises()
    answer({ rows: [{ _id: 'e1', title: 'Saibling', state: 'published', dates: {}, gaps: [] }], total: 1 })
    await flushPromises()

    wrapper.findComponent({ name: 'SavedViews' }).vm.$emit('update:search', 'zzz')
    await vi.advanceTimersByTimeAsync(300)
    answer({ rows: [], total: 0 })
    await flushPromises()
    expect(wrapper.text()).toContain('Kein Eintrag passt.')

    wrapper.findComponent({ name: 'SavedViews' }).vm.$emit('update:search', '')
    await vi.advanceTimersByTimeAsync(300)
    expect(answers.at(-1)?.search).toBe(undefined)
    expect(wrapper.find('.views').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Noch keine Einträge.')

    // The answer to the cleared search fails: the empty search page is still not the current answer.
    fail(normalizeConvexError(new ConvexError({ code: 'FORBIDDEN', message: 'Du hast keinen Zugriff auf diesen Bereich.' }), { functionName: 'entries:list' }))
    await flushPromises()
    expect(wrapper.find('.views').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Noch keine Einträge.')
  } finally {
    vi.useRealTimers()
  }
})

// Wrong behaviour caught: when "Mehr anzeigen" fails (access removed, a server error), the kept list stayed dimmed
// as if loading and nothing said what went wrong; or the button came back enabled although a click asks for the
// same rows again and does nothing.
test('a list answer that fails after a page loaded says why, does not stay dimmed and offers no dead button', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), { global: { mocks: { shownLabel }, stubs } })
  await flushPromises()
  const rows = Array.from({ length: 50 }, (_, i) => ({ _id: `e${i}`, title: `Gericht ${i}`, state: 'published', dates: {}, gaps: [] as [] }))
  answer({ rows, total: 60 })
  await flushPromises()

  await wrapper.find('button:not([aria-label])').trigger('click')
  fail(normalizeConvexError(new ConvexError({ code: 'FORBIDDEN', message: 'Du hast keinen Zugriff auf diesen Bereich.' }), { functionName: 'entries:list' }))
  await flushPromises()

  expect(wrapper.find('[role="alert"]').text()).toBe('Du hast keinen Zugriff auf diesen Bereich.')
  expect(wrapper.find('ol').attributes('aria-busy')).toBe(undefined)
  expect(wrapper.find('button:not([aria-label])').attributes('disabled')).toBe('')
})

// Wrong behaviour caught: a list that failed to load for a reason the server did not name said "Deine Eingaben sind
// noch da. Bitte noch einmal versuchen.", the text for a failed save, although nothing was typed.
test('a list that fails without a server message says it could not load', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), { global: { mocks: { shownLabel }, stubs } })
  await flushPromises()
  vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
  fail(normalizeConvexError(new Error('Connection lost while action was in flight'), { functionName: 'entries:list' }))
  await flushPromises()
  expect(wrapper.find('[role="alert"]').text()).toBe('Das ließ sich nicht laden. Bitte lade die Seite neu.')
})

// Wrong behaviour caught: when the removed entries failed to load (or stuck after a restore), "Entfernt" kept showing an
// entry that was back, with an active Wiederherstellen, and nothing said the page was out of date.
test('a failed answer for the removed entries shows the alert while the list is fine', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), { global: { mocks: { shownLabel }, stubs } })
  await flushPromises()
  answer({ rows: [{ _id: 'e1', title: 'Saibling', state: 'published', dates: {}, gaps: [] }], total: 1 })
  try {
    removed.data.value = [{ _id: 'e2', title: 'Forelle', lifeRev: 2 }]
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    removed.error.value = normalizeConvexError(new Error('Function execution timed out'), { functionName: 'entries:removed' })
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Das ließ sich nicht laden. Bitte lade die Seite neu.')
  } finally {
    removed.data.value = undefined
    removed.error.value = undefined
  }
})

// Wrong behaviour caught: a live entry with unpublished changes was greyed out like a draft, so the list said the
// page was not on the website while it was.
test('a live entry with unpublished changes is marked but not greyed out like a draft', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    global: { mocks: { shownLabel }, stubs },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [
    { _id: 'e1', title: 'Saibling', state: 'draft', dates: {}, gaps: [] },
    { _id: 'e2', title: 'Forelle', state: 'live', dates: {}, gaps: [], pending: { since: 1 } },
  ], total: 2 })
  await flushPromises()
  const rows = wrapper.findAll('li[class*="group/row"]')
  expect(rows.map((r) => [r.text().includes('Entwurf'), r.text().includes('Änderungen nicht veröffentlicht'), r.attributes('data-dim')])).toEqual([
    [true, false, 'true'],
    [false, true, undefined],
  ])
})

// Wrong behaviour caught (D131, F6): a row with a change waiting for a later day reads like any online row, so nobody
// sees in the list that the price changes on that day; changes are not in the order of their days; or unpublished
// changes, which need a step, hide behind a change or are hidden by it.
test('a change for a later day names its day; unpublished changes come first', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    global: { mocks: { shownLabel }, stubs },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [
    { _id: 'e1', title: 'Saibling', state: 'live', dates: {}, gaps: [], changes: [{ from: '2099-04-01', fields: ['title'] }, { from: '2099-03-05', fields: ['title'] }] },
    { _id: 'e2', title: 'Forelle', state: 'live', dates: {}, gaps: [], pending: { since: 1 }, changes: [{ from: '2099-03-05', fields: ['title'] }] },
  ], total: 2 })
  await flushPromises()
  const rows = wrapper.findAll('li[class*="group/row"]')
  expect(rows.map((r) => r.findAll('[data-slot="badge"]').map((b) => b.text()))).toEqual([
    ['Online', 'Änderungen ab 5. März 2099', 'Änderungen ab 1. Apr. 2099'],
    ['Online', 'Änderungen nicht veröffentlicht', 'Änderungen ab 5. März 2099'],
  ])
  expect(rows.map((r) => r.attributes('data-dim'))).toEqual([undefined, undefined])
})

// Wrong behaviour caught (D113, R7): an entry whose date passed with saved changes reads as online and is not greyed
// out, while the website no longer shows it; the first badge follows what visitors see now, the saved changes follow.
test('an entry that ended with unpublished changes shows that it ended, then the changes', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    global: { mocks: { shownLabel }, stubs },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [
    { _id: 'e1', title: 'Saibling', state: 'live', dates: { until: '2026-10-14' }, gaps: [] },
    { _id: 'e2', title: 'Forelle', state: 'live', dates: { until: '2026-10-14' }, gaps: [], pending: { since: 1 } },
    { _id: 'e3', title: 'Hecht', state: 'live', dates: { until: '2026-10-15' }, gaps: [], pending: { since: 1 } },
  ], total: 3 })
  await flushPromises()
  const rows = wrapper.findAll('li[class*="group/row"]')
  expect(rows.map((r) => [r.text().includes('Beendet am 14. Okt.'), r.text().includes('Änderungen nicht veröffentlicht'), r.attributes('data-dim')])).toEqual([
    [true, false, 'true'],
    [true, true, 'true'],
    [false, true, undefined],
  ])
})

// Wrong behaviour caught: a price in a list row shows in euros on a site in Swiss francs (the money field of the form
// shows francs).
test('a price in a list row shows in the site\'s currency', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    global: { mocks: { shownLabel }, stubs },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [{ _id: 'e1', title: 'Rösti', state: 'live', dates: { price: { amount: 1450 } }, gaps: [] }], total: 1 })
  await flushPromises()
  expect(wrapper.get('li[class*="group/row"]').text()).toContain('CHF\u00a014,50')
})

// Wrong behaviour caught (design V2 guess 5): the line under an entry's name shows the first date or price of the brick,
// or nothing, instead of the value of the field `listing.detail` names; a row without that value gets an empty line.
test('the line under the title of a list row is the value of listing.detail', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    global: { mocks: { shownLabel }, stubs },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [
    { _id: 'e1', title: 'Rösti', state: 'live', dates: { price: { amount: 900 } }, gaps: [] },
    { _id: 'e2', title: 'Suppe', state: 'live', dates: {}, gaps: [] },
  ], total: 2 })
  await flushPromises()
  const lines = wrapper.findAll('li[class*="group/row"]').map((row) => row.findAll('div.min-w-0 > span').map((span) => span.text()))
  expect(lines).toEqual([['CHF 9,00'], []])
})

// Wrong behaviour caught (R5, R6, R8): the Studio sorts the server's rows again (a stopped plan on page 1 drops down), a
// row offers no way to act on what waits, or an action writes from the row instead of opening the editor.
test('rows keep the server\'s order and each shows its first action as a link into the editor', async () => {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    global: { mocks: { shownLabel }, stubs: { ...stubs, ProposalWithdraw: { props: ['proposal', 'label'], template: '<button class="withdraw" :data-proposal="proposal">{{ label }}</button>' } } },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [
    { _id: 'e1', title: 'Saibling', state: 'draft', dates: {}, gaps: [], stopped: { at: 1, reason: { code: 'failed' } } },
    { _id: 'e2', title: 'Forelle', state: 'draft', dates: {}, gaps: [], publishAt: Date.parse('2026-10-20T07:00:00Z') },
    { _id: 'e3', title: 'Hecht', state: 'live', dates: {}, gaps: [], requests: [{ id: 'p1', op: 'save', by: 'u2', at: 1 }] },
    { _id: 'e4', title: 'Zander', state: 'draft', dates: {}, gaps: [] },
    { _id: 'e5', title: 'Aal', state: 'live', dates: {}, gaps: [], pending: { since: 1 } },
    { _id: 'e6', title: 'Barsch', state: 'live', dates: {}, gaps: [] },
  ], total: 6 } as Parameters<typeof answer>[0])
  await flushPromises()
  const rows = wrapper.findAll('li[class*="group/row"]')
  expect(rows.map((r) => [r.findAll('[class*="rounded"]').map((b) => b.text()).filter(Boolean).join(' · '), r.findAll('[data-test="row-action"]').map((a) => a.attributes('to'))[0] ?? null])).toEqual([
    ['Nicht veröffentlicht', '/s/restaurant/all/dishes/e1?do=fix'],
    ['Geplant für 20. Okt., 09:00', '/s/restaurant/all/dishes/e2?do=day'],
    ['Online · Änderungen warten auf ein Ja', '/s/restaurant/changes?entry=e3'],
    ['Entwurf', null],
    ['Online · Änderungen nicht veröffentlicht', '/s/restaurant/all/dishes/e5?do=publish'],
    ['Online', null],
  ])
})

// Wrong behaviour caught (F12): a screen reader hears only "Änderungen veröffentlichen" in a list of many rows, without
// which entry; and after "Anfrage zurücknehmen" the button is gone and the focus falls to the page body.
test('a row\'s action names its entry, and taking a request back moves the focus to the row\'s title', async () => {
  // A staff member who asked: an approver looks at their own request instead (G1).
  isManager.value = false
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ListPage) }) }), {
    attachTo: document.body,
    global: {
      mocks: { shownLabel },
      stubs: {
        ...stubs,
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        ProposalWithdraw: { props: ['proposal', 'label'], emits: ['withdrawn'], template: '<button type="button" class="withdraw" @click="$emit(\'withdrawn\')">{{ label }}</button>' },
      },
    },
  })
  await flushPromises()
  list.error.value = undefined
  answer({ rows: [
    { _id: 'e3', title: 'Hecht', state: 'live', dates: {}, gaps: [], requests: [{ id: 'p1', op: 'save', by: 'u1', at: 1, mine: true }] },
    { _id: 'e5', title: 'Aal', state: 'live', dates: {}, gaps: [], pending: { since: 1 } },
  ], total: 2 } as Parameters<typeof answer>[0])
  await flushPromises()
  const rows = wrapper.findAll('li[class*="group/row"]')
  expect(rows[0]!.get('.withdraw').attributes('aria-label')).toBe('Anfrage zurücknehmen: Hecht')
  expect(rows[1]!.get('[data-test="row-action"]').attributes('aria-label')).toBe('Änderungen veröffentlichen: Aal')
  await rows[0]!.get('.withdraw').trigger('click')
  await flushPromises()
  expect(document.activeElement?.id).toBe('row-e3')
  wrapper.unmount()
  isManager.value = true
})
