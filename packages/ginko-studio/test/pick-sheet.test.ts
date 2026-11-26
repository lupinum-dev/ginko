// @vitest-environment happy-dom
// The pick list (PickSheet) of a today-only press, with the German catalog: an entry the press is entered for stays in
// its place with its badge, and "Aufheben" when the person may lift that press (slice 6, rule 4). Nuxt's auto-imports
// become globals; the cancel and the toast are replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import { addDays, collection, defineSite, f, serializeSchema, todayIn } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'

const { computed, inject, nextTick, onMounted, ref, watch } = vue
Object.entries({ computed, inject, nextTick, onMounted, ref, watch, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
const toasts: string[] = []
vi.stubGlobal('useToast', () => ({ show: (text: string) => toasts.push(text) }))
// The cancel waits until the test lets it answer, so the button can be seen waiting.
let answer: () => void = () => {}
const ops = { cancelChange: vi.fn(() => new Promise<void>((done) => { answer = done })) }
vi.stubGlobal('useOps', () => ops)
const { default: PickSheet } = await import('../app/components/PickSheet.vue')

// No site is provided in these tests, so the sheet's zone is UTC (useStudioSite's default).
const TODAY = todayIn('UTC')
const schema = serializeSchema(defineSite({
  site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'UTC', locales: ['de'], currency: 'EUR', pages: { home: '/' },
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  bricks: {
    menu: collection({
      label: 'Karte', max: 50, order: 'manual', listing: { title: 'name' },
      fields: { name: f.text('Name'), soldOut: f.boolean('Aus', { optional: true, default: false }) },
      tasks: [{ id: 'soldOut', label: 'Gericht heute aus', kind: 'edit', pick: true, fields: [], set: { soldOut: true }, when: { from: '@today', until: '@today' } }],
    }),
  },
}))
const brick = schema.bricks.menu!
const held = (until: string, lift?: { task?: string }) => ({ id: 'c1', from: TODAY, until, values: { soldOut: true }, ...(lift ? { lift } : {}) })
const soup = (holding: unknown[]) => ({ _id: 'e1', brick: 'menu', kind: 'item', order: 1, rev: 1, lifeRev: 1, state: 'live', data: { name: 'Suppe' }, holding })

function mountPick(holding: unknown[]) {
  return mount(PickSheet, { props: { brick, task: brick.tasks![0]!, entries: [soup(holding)] as never, main: 'de', site: 'cafe' }, attachTo: document.body })
}

afterEach(() => {
  document.body.innerHTML = ''
  ops.cancelChange.mockClear()
  toasts.length = 0
})

// Wrong behaviour caught: "Aufheben" missing for the person who made the press (a wrong tap during service stays),
// shown for a change the person may not lift or for a longer change (a closure of several days ended by one tap), or
// the press sending the cancel without the task staff need, or twice.
test.each([
  ['the press made today, with lift: "Aufheben", and the press sends the cancel with the task', [held(TODAY, { task: 'menu.soldOut' })], true],
  ['the same change without lift: no "Aufheben"', [held(TODAY)], false],
  ['a longer change with lift: no "Aufheben"', [held(addDays(TODAY, 3), { task: 'menu.soldOut' })], false],
])('%s', async (_name, holding, shown) => {
  const wrapper = mountPick(holding)
  await flushPromises()
  expect(wrapper.find('[data-test="pick-done"]').text()).toContain('Suppe')
  const lift = wrapper.find('[data-test="pick-lift"]')
  expect(lift.exists()).toBe(shown)
  if (shown) {
    expect([lift.text(), lift.attributes('aria-label')]).toEqual(['Aufheben', 'Suppe: aufheben'])
    // The keyboard path: after the search field, Tab reaches "Aufheben" (the close button comes before the search).
    const focusable = [...(wrapper.element as HTMLElement).querySelectorAll('button, input')].map((el) => el as HTMLElement).filter((el) => !el.hasAttribute('disabled') && el.tabIndex >= 0)
    expect(focusable.map((el) => el.dataset.test ?? el.id ?? '')).toEqual(['', 'pick-search', 'pick-lift'])
    await lift.trigger('click')
    // While the cancel runs the button waits, so a second press sends nothing.
    expect(lift.attributes('disabled')).toBeDefined()
    await lift.trigger('click')
    answer()
    await flushPromises()
    expect(ops.cancelChange.mock.calls).toEqual([['c1', 'menu.soldOut', undefined]])
  }
  wrapper.unmount()
})
