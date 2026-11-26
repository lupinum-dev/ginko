// @vitest-environment happy-dom
// The `lang` of today's reason on the site (round Q-23): a change's name ("Heute geschlossen" with a reason) is written
// once, in the site's main language; a list item's reason is translated and keeps the language it has (`useGinkoLang`).
// Wrong behaviour caught: a screen reader on the English page reads a German reason with English sounds, or reads a
// translated reason as German.
import * as vue from 'vue'
import { describe, expect, it, vi } from 'vitest'

const { computed, createApp, onBeforeUnmount, onMounted, ref } = vue
/** Mounts `component` in a fresh element; the root element and its unmount. */
function mount(component: vue.Component) {
  const app = createApp(component)
  const el = document.createElement('div')
  app.mount(el)
  return { el, unmount: () => app.unmount() }
}
Object.entries({ computed, onBeforeUnmount, onMounted, ref }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, format: { date: (day: string) => day }, locale: ref('en') }))
vi.stubGlobal('useGinkoSite', () => ({ mainLocale: 'de' }))
// A translated text's language, as the page tells it: here always the page's own.
vi.stubGlobal('useGinkoLang', () => () => 'en')

describe('the hours feature: today\'s line', async () => {
  const state = ref<object>({})
  vi.stubGlobal('useHours', () => ({ state, todayRule: ref({ times: [] }), nextOpen: ref(undefined), now: ref(0) }))
  const { default: Today } = await import('../../templates/_features/hours/app/components/hours/Today.vue')
  it.each([
    ['closed with a change\'s name: the main language', { kind: 'closed', reason: 'Wasserrohrbruch' }, 'Wasserrohrbruch', 'de'],
    ['closed for a public holiday: the page\'s language', { kind: 'closed', holiday: { de: 'Christtag', en: 'Christmas Day' } }, 'Christmas Day', null],
  ])('%s', (_name, s, text, lang) => {
    state.value = s
    const { el, unmount } = mount(Today)
    const detail = [...el.querySelectorAll('span')].find((x) => x.textContent?.trim() === text)!
    expect(detail.getAttribute('lang')).toBe(lang)
    unmount()
  })
})

describe('the industrie demo: the reception board', async () => {
  const TODAY = '2026-11-25'
  const hours = ref<object>({})
  vi.stubGlobal('useSite', () => ({ lang: ref('en'), today: ref(TODAY) }))
  vi.stubGlobal('useGinko', (key: string) => (key === 'hours' ? hours : ref({ data: { street: '', city: '', phone: '' } })))
  const { default: Board } = await import('../../sites/industrie/app/components/ReceptionBoard.vue')
  const week = Object.fromEntries(['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((d) => [d, { closed: false, from1: '08:00', to1: '16:00' }]))
  it.each([
    ['closed by a change with a name: the main language', { data: { week, exceptions: [], closed: true }, holding: [{ from: TODAY, until: TODAY, name: 'Betriebsversammlung', data: { closed: true }, normal: { closed: false } }] }, 'Betriebsversammlung', 'de'],
    ['closed by an item of the list: its own language', { data: { week, exceptions: [{ _id: 'x1', closed: true, reason: 'Inventory', when: { from: TODAY, to: TODAY } }] } }, 'Inventory', 'en'],
  ])('%s', (_name, item, text, lang) => {
    hours.value = item
    const { el, unmount } = mount(Board)
    const note = el.querySelector('[data-test="note"]')!
    expect([note.textContent, note.getAttribute('lang')]).toEqual([text, lang])
    unmount()
  })
})
