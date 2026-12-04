// @vitest-environment happy-dom
// The home page of the gastro starters (presets/gastro, presets/gastro-de) on a day the owner closed with "Heute
// geschlossen" in the Studio (round Q-24). Wrong behaviour caught: the week table shows the normal hours and nothing says
// the house is closed today, the reason is lost, or a normal day (a rest day in the week included) says "closed today".
import * as vue from 'vue'
import { describe, expect, it, vi } from 'vitest'

const { computed, createApp, h, ref, Suspense } = vue
const TODAY = '2026-11-26'
const hours = ref<object>({})
vi.stubGlobal('computed', computed)
vi.stubGlobal('useGinko', async (key: string) => (key === 'hours' ? hours : ref({ items: [] })))
vi.stubGlobal('useGinkoToday', () => ref(TODAY))
vi.stubGlobal('useI18n', () => ({ language: ref('en') }))
vi.stubGlobal('useGinkoSeo', () => {})

const day = { closed: false, from1: '11:30', to1: '22:00' }
const week = { mo: { closed: true }, tu: day, we: day, th: day, fr: day, sa: day, su: day }
const closure = (name?: string) => ({ data: { week, closed: true }, holding: [{ from: TODAY, until: TODAY, ...(name ? { name } : {}), data: { closed: true }, normal: { closed: false } }] })

describe.each([
  ['gastro', 'Closed today', 'Closed today: Burst pipe'],
  ['gastro-de', 'Heute geschlossen', 'Heute geschlossen: Burst pipe'],
])('the %s starter', async (preset, plain, named) => {
  const { default: Page } = await import(`../presets/${preset}/app/pages/index.vue`)
  it.each([
    ['closed today with a reason', closure('Burst pipe'), named],
    ['closed today without one', closure(), plain],
    ['a normal day', { data: { week, closed: false } }, null],
  ])('%s', async (_name, item, line) => {
    hours.value = item
    // The page awaits its readers, so it renders under <Suspense>, as in Nuxt.
    const app = createApp({ render: () => h(Suspense, null, { default: () => h(Page) }) })
    const el = document.createElement('div')
    app.mount(el)
    await new Promise((resolve) => setTimeout(resolve))
    const above = el.querySelector('table')!.previousElementSibling!
    expect(above.tagName === 'P' ? above.textContent : null).toBe(line)
    app.unmount()
  })
})
