// @vitest-environment happy-dom
// Änderungen (slice 4, B2): one page with three groups. The German catalog is the real one; Nuxt's auto-imports become
// globals, Convex is replaced by answers per query name.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { collection, defineSite, f, serializeSchema } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import ChangesPage from '../app/pages/s/[site]/changes/index.vue'
import ChangeRows from '../app/components/ChangeRows.vue'
import ChangesPlanned from '../app/components/ChangesPlanned.vue'
import ChangesWaiting from '../app/components/ChangesWaiting.vue'
import ReviewItem from '../app/components/ReviewItem.vue'
import ReviewRow from '../app/components/ReviewRow.vue'
import StudioPage from '../app/components/StudioPage.vue'

const { computed, defineComponent, h, nextTick, onMounted, onUnmounted, reactive, ref, Suspense, useTemplateRef, watch } = vue
Object.entries({ computed, nextTick, onMounted, onUnmounted, reactive, ref, useTemplateRef, watch, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const NOW = Date.parse('2026-10-08T10:00:00Z')
const schema = serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: {
    menu: collection({ listing: { title: 'name' }, label: 'Speisekarte', max: 50, order: 'manual', fields: { name: f.text('Name'), price: f.text('Preis') } }),
    notices: collection({ listing: { title: 'text' }, label: 'Hinweise', max: 10, order: 'manual', fields: { text: f.text('Text') } }),
  },
}))

const manager = ref(true)
vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('useRoute', () => ({ params: { site: 'restaurant' }, query: {}, hash: '' }))
vi.stubGlobal('useRouter', () => ({ replace: () => {} }))
vi.stubGlobal('useStudioSite', () => ({ shown: (label: Record<string, string>) => label.de }))
vi.stubGlobal('useSiteData', async () => ({ slug: ref('restaurant'), schema: ref(schema), site: ref({ name: 'Restaurant' }), main: ref('de'), role: ref(manager.value ? 'owner' : 'staff'), isManager: manager, held: ref(new Set(['menu.price'])), withYes: ref(new Set()) }))
vi.stubGlobal('useOps', () => ({}))
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useConvexMutation', () => ({ mutate: async () => ({}), pending: ref(false) }))
/** What each query answers, by name (the test API shim names them, e.g. "planned.list"), and what it was asked last. */
const answers: Record<string, unknown> = {}
const asked: Record<string, unknown> = {}
vi.stubGlobal('useConvexQuery', (query: unknown, args: () => unknown) => ({
  data: computed(() => { asked[String(query)] = args(); return args() === 'skip' ? undefined : answers[String(query)] }),
  error: computed(() => undefined),
}))
vi.stubGlobal('useConvexPaginatedQuery', (query: unknown, args: () => unknown) => ({
  data: computed(() => { asked[String(query)] = args(); return answers[String(query)] ?? [] }),
  status: ref('success'), error: ref(), canLoadMore: ref(false), isLoadingMore: ref(false), isExhausted: ref(true), loadMore: () => {},
}))

const day = (d: string, hour: number) => Date.parse(`${d}T${String(hour - 2).padStart(2, '0')}:00:00Z`)
const plan = (over: Record<string, unknown>) => ({ entry: 'e1', brick: 'menu', title: 'Kürbissuppe', open: true, ...over })
const request = (over: Record<string, unknown> = {}) => ({
  proposal: 'p1', op: 'save', brick: 'menu', entry: 'e2', task: 'menu.price', sentence: 'Preis von „Frittaten“ geändert', msg: null, status: 'open', author: { email: 'koch@restaurant.test', name: 'Koch' },
  mine: false, via: 'ui', agent: null, createdAt: NOW - 3_600_000, decidedBy: null, decidedAt: null, reason: null, reasonMsg: null, change: null, canDecide: true, conflict: null, conflictMsg: null, ...over,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  manager.value = true
  for (const k of Object.keys(answers)) delete answers[k]
  answers['planned.list'] = {
    cap: 100, capped: true,
    rows: [
      plan({ key: 'old', kind: 'online', day: '2026-10-01' }),
      plan({ key: 'a', kind: 'online', day: '2026-10-10', at: day('2026-10-10', 13), by: { self: true }, lifeRev: 1, move: {}, cancel: {} }),
      plan({ key: 'b', kind: 'starts', day: '2026-10-12', title: 'Frittaten', fields: ['price', 'name'], by: { email: 'anna@restaurant.test', name: 'Anna' } }),
      plan({ key: 'c', kind: 'leaves', day: '2026-10-12', brick: 'notices', title: 'Ruhetag', open: false }),
      plan({ key: 'd', kind: 'ends', day: '2026-10-20', title: 'Saibling', fields: ['price'], name: 'Fischwoche' }),
      plan({ key: 'e', kind: 'starts', day: '2026-12-01', title: 'Schnitzel', fields: ['price'], yearly: true }),
      plan({ key: 'f', kind: 'ends', day: '2027-02-28', title: 'Schnitzel', fields: ['price'], yearly: true }),
    ],
  }
  answers['proposals.list'] = [request()]
  answers['proposals.mine'] = { open: [], rejected: [] }
  answers['entries.stoppedPlans'] = []
})
afterEach(() => { vi.useRealTimers() })

async function mountPage() {
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(ChangesPage) }) }), {
    global: {
      components: { ChangeRows, ChangesPlanned, ChangesWaiting, ReviewItem, ReviewRow, StudioPage },
      stubs: { SiteZoneNote: true, ChangeDetail: true, DatedNotices: true, ScheduleField: true, ProposalWithdraw: { template: '<button type="button">Anfrage zurücknehmen</button>' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
    },
  })
  await flushPromises()
  return wrapper
}
/** Each match as its lines and buttons, joined by " | ". */
const lines = (wrapper: Awaited<ReturnType<typeof mountPage>>, selector: string) =>
  wrapper.findAll(selector).map((n) => { const parts = n.findAll('h2, p, a, button'); return (parts.length ? parts.map((p) => p.text()) : [n.text()]).map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ') })

// Wrong behaviour caught: a group is missing or out of order; a planned row repeats its day in the sentence, puts an end
// on the wrong day's words, loses the time of a plan or who planned it; a passed day stays; more than five rows show
// before "Alle {n} zeigen"; a capped list does not say so; the owner cannot tell which request waits for their yes.
test('the owner sees the three groups; the planned rows read day first, then what happens, the area and the planner', async () => {
  const wrapper = await mountPage()
  expect(lines(wrapper, 'h2[id^="changes-"]')).toEqual(['Wartet auf eine Person', 'Geplant für einen Tag', 'Erledigt'])
  expect(wrapper.text()).toContain('1 · Die Website ändert sich erst, wenn jemand Ja sagt.')
  expect(wrapper.text()).toContain('6 · Das macht die Website von selbst.')
  expect(wrapper.get('[data-proposal]').text()).toContain('Wartet auf dein Ja')

  const rows = lines(wrapper, '[data-planned]')
  expect(rows).toEqual([
    'Sa., 10. Okt. · 13:00 | „Kürbissuppe“ geht online | Speisekarte · geplant von dir | Tag ändern | Plan aufheben | Eintrag öffnen',
    'Mo., 12. Okt. | „Frittaten“: Preis und Name ändern sich | Speisekarte · geplant von Anna | Eintrag öffnen',
    'Mo., 12. Okt. | „Ruhetag“ verlässt die Website nach diesem Tag | Hinweise',
    'Di., 20. Okt. | „Saibling“: „Fischwoche“ endet nach diesem Tag | Speisekarte | Eintrag öffnen',
    'Di., 1. Dez. | „Schnitzel“: Preis ändert sich | Speisekarte · jedes Jahr | Eintrag öffnen',
  ])
  expect(wrapper.text()).toContain('Es werden nur die nächsten 100 gezeigt.')
  await wrapper.findAll('button').find((b) => b.text() === 'Alle 6 zeigen')!.trigger('click')
  expect(lines(wrapper, '[data-planned]').at(-1)).toBe('So., 28. Feb. 2027 | „Schnitzel“: Preis gilt nach diesem Tag wieder wie vorher | Speisekarte · jedes Jahr | Eintrag öffnen')
})

// Wrong behaviour caught: "Über KI" showed the planned group's empty line (untrue: a plan cannot be filtered so); "Nur
// meine" or the area left rows of others or of other areas in a group, or the done list or the planned list was not asked
// for them.
test('"Nur meine" and the area narrow all three groups; under "Über KI" the planned group is not shown', async () => {
  answers['proposals.list'] = [request(), request({ proposal: 'p2', via: 'agent', brick: 'notices', entry: 'e9', sentence: 'Text von „Ruhetag“ geändert' })]
  const wrapper = await mountPage()
  const filter = (label: string) => wrapper.findAll('button').find((b) => b.text() === label)!.trigger('click')

  await filter('Über KI')
  expect(lines(wrapper, 'h2[id^="changes-"]')).toEqual(['Wartet auf eine Person', 'Erledigt'])
  expect(lines(wrapper, '[data-proposal]')).toEqual([expect.stringContaining('Ruhetag')])
  expect(asked['changes.list']).toMatchObject({ by: 'ai' })

  await filter('Nur meine')
  // The planned group asks the server for the filter (it filters before its cap, round T7).
  expect(asked['planned.list']).toMatchObject({ mine: true })
  expect(wrapper.text()).toContain('Nichts wartet auf ein Ja.')
  expect(asked['changes.list']).toMatchObject({ by: 'me' })

  await filter('Alle')
  await wrapper.get('select').setValue('notices')
  expect(asked['planned.list']).toEqual(expect.objectContaining({ brick: 'notices', mine: undefined }))
  expect(lines(wrapper, '[data-proposal]')).toEqual([expect.stringContaining('Ruhetag')])
  expect(asked['changes.list']).toMatchObject({ brick: 'notices' })
})

// Wrong behaviour caught: a person with a role saw their request as one to decide, lost the request that got a no (and
// its reason and way to correct it), or a plan that did not go online was missing from "Erledigt".
test('a person with a role sees their own request waiting, the one that got a no with its reason, and a stopped plan in Erledigt', async () => {
  manager.value = false
  answers['proposals.list'] = [request({ mine: true, canDecide: false })]
  // A no to an assistant's request has no "Korrigieren": the Studio reopens only its own requests.
  const no = (over: Record<string, unknown>) => request({ mine: true, canDecide: false, status: 'rejected', decidedBy: { kind: 'member', name: 'Maria' }, decidedAt: NOW - 600_000, reason: 'Bitte mit Beilage', ...over })
  answers['proposals.mine'] = { open: [], rejected: [no({ proposal: 'p9' }), no({ proposal: 'p8', via: 'agent' })] }
  answers['entries.stoppedPlans'] = [{ entry: 'e5', brick: 'menu', at: NOW - 7_200_000, mine: true, title: null, titleText: '„Martinigans“ ging nicht online', cause: null, causeText: 'Seine Zeit war schon vorbei, als die Inhalte importiert wurden.' }]
  const wrapper = await mountPage()

  expect(wrapper.text()).toContain('3 · Die Website ändert sich erst, wenn jemand Ja sagt.')
  expect(wrapper.get('[data-proposal]').text()).toContain('Wartet auf ein Ja')
  expect(wrapper.get('[data-proposal]').text()).not.toContain('Wartet auf dein Ja')
  const nos = wrapper.findAll('[data-rejected]')
  expect(nos[0]!.text()).toContain('Maria hat Nein gesagt: „Bitte mit Beilage“')
  expect(nos.map((r) => (r.find('a').exists() ? r.get('a').attributes('href') : null))).toEqual(['/s/restaurant?task=menu.price&reopen=p9', null])

  const stopped = wrapper.get('[data-stopped]')
  expect(stopped.text()).toMatch(/„Martinigans“ ging nicht online\s*Nicht online gegangen/)
  expect(stopped.text()).toContain('Speisekarte · Seine Zeit war schon vorbei')
  expect(stopped.get('a').attributes('href')).toBe('/s/restaurant/all/menu/e5')
})
