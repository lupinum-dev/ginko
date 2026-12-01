// @vitest-environment happy-dom
// The `lang` of today's reason on the site (round Q-23): a change's name ("Heute geschlossen" with a reason) is written
// once, in the site's main language; a list item's reason is translated and keeps the language it has (`item.lang`).
// Wrong behaviour caught: a screen reader on the English page reads a German reason with English sounds, or reads a
// translated reason as German.
import * as vue from 'vue'
import { describe, expect, it, vi } from 'vitest'

const { computed, createApp, h, onBeforeUnmount, onMounted, ref, Suspense } = vue
/** Mounts `component` (its setup awaits a reader) under `<Suspense>` in a fresh element; resolves once it rendered. */
async function mount(component: vue.Component) {
  const app = createApp({ render: () => h(Suspense, null, { default: () => h(component) }) })
  const el = document.createElement('div')
  app.mount(el)
  await new Promise((resolve) => setTimeout(resolve))
  return { el, unmount: () => app.unmount() }
}
Object.entries({ computed, onBeforeUnmount, onMounted, ref }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, format: { date: (day: string) => day }, locale: ref('en') }))
vi.stubGlobal('useGinkoSite', () => ({ mainLocale: 'de' }))

describe('the hours feature: today\'s line', async () => {
  const state = ref<object>({})
  vi.stubGlobal('useHours', async () => ({ state, todayRule: ref({ times: [] }), nextOpen: ref(undefined), now: ref(0) }))
  const { default: Today } = await import('../../templates/_features/hours/app/components/hours/Today.vue')
  it.each([
    ['closed with a change\'s name: the main language', { kind: 'closed', reason: 'Wasserrohrbruch' }, 'Wasserrohrbruch', 'de'],
    ['closed for a public holiday: the page\'s language', { kind: 'closed', holiday: { de: 'Christtag', en: 'Christmas Day' } }, 'Christmas Day', null],
  ])('%s', async (_name, s, text, lang) => {
    state.value = s
    const { el, unmount } = await mount(Today)
    const detail = [...el.querySelectorAll('span')].find((x) => x.textContent?.trim() === text)!
    expect(detail.getAttribute('lang')).toBe(lang)
    unmount()
  })
})

describe('the industrie demo: the reception board', async () => {
  const TODAY = '2026-11-25'
  const hours = ref<object>({})
  vi.stubGlobal('useSite', () => ({ lang: ref('en'), today: ref(TODAY) }))
  vi.stubGlobal('useGinko', async (key: string) => (key === 'hours' ? hours : ref({ data: { street: '', city: '', phone: '' } })))
  const { default: Board } = await import('../../sites/industrie/app/components/ReceptionBoard.vue')
  const week = Object.fromEntries(['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((d) => [d, { closed: false, from1: '08:00', to1: '16:00' }]))
  it.each([
    ['closed by a change with a name: the main language', { data: { week, exceptions: [], closed: true }, lang: {}, holding: [{ from: TODAY, until: TODAY, name: 'Betriebsversammlung', data: { closed: true }, normal: { closed: false } }] }, 'Betriebsversammlung', 'de'],
    ['closed by a translated item of the list: the page\'s language', { data: { week, exceptions: [{ _id: 'x1', closed: true, reason: 'Inventory', when: { from: TODAY, to: TODAY } }] }, lang: {} }, 'Inventory', null],
    ['closed by an untranslated item of the list: the main language', { data: { week, exceptions: [{ _id: 'x1', closed: true, reason: 'Inventur', when: { from: TODAY, to: TODAY } }] }, lang: { 'exceptions.x1.reason': 'de' } }, 'Inventur', 'de'],
  ])('%s', async (_name, item, text, lang) => {
    hours.value = item
    const { el, unmount } = await mount(Board)
    const note = el.querySelector('[data-test="note"]')!
    expect([note.textContent, note.getAttribute('lang')]).toEqual([text, lang])
    unmount()
  })
})
