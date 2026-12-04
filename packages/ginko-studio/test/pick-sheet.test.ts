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
// `refusal` set: the cancel is refused with that sentence.
let answer: () => void = () => {}
let refusal: string | null = null
const ops = { cancelChange: vi.fn(() => new Promise<void>((done, fail) => { answer = () => (refusal ? fail({ message: refusal }) : done()) })) }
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
const LIFTABLE = [held(TODAY, { task: 'menu.soldOut' })]

afterEach(() => {
  document.body.innerHTML = ''
  ops.cancelChange.mockClear()
  toasts.length = 0
  refusal = null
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
    expect(ops.cancelChange.mock.calls).toEqual([['c1', 'menu.soldOut', null]])
  }
  wrapper.unmount()
})

// Round Q-12. Wrong behaviour caught: a refused "Aufheben" is said in a toast behind the open sheet (or not at all), the
// sentence is not announced, or the button stays dead so the person cannot try again.
test('a refused "Aufheben" is an error line at the top of the list, no toast, and the button works again', async () => {
  refusal = 'Das darfst du nicht aufheben.'
  const wrapper = mountPick(LIFTABLE)
  await flushPromises()
  await wrapper.get('[data-test="pick-lift"]').trigger('click')
  answer()
  await flushPromises()
  const alert = wrapper.get('[role="alert"]')
  expect(alert.text()).toBe('Das darfst du nicht aufheben.')
  expect(alert.element.parentElement!.firstElementChild).toBe(alert.element)
  expect(toasts).toEqual([])
  expect(wrapper.get('[data-test="pick-lift"]').attributes('disabled')).toBeUndefined()
  wrapper.unmount()
})

// Round Q-22. Wrong behaviour caught: the lift went but the row is still done (another change holds it), and the focus
// is left on a button that is gone (the page's top) or waits for a row that never comes back.
test.each([
  ['the row is offered again: the focus on its button', true, 'e1'],
  ['the row stays done: the focus on the search', false, 'pick-search'],
])('after "Aufheben", %s', async (_name, offered, focused) => {
  const wrapper = mountPick(LIFTABLE)
  await flushPromises()
  const lift = wrapper.get('[data-test="pick-lift"]')
  ;(lift.element as HTMLElement).focus()
  await lift.trigger('click')
  if (offered) await wrapper.setProps({ entries: [soup([])] as never })
  else await wrapper.setProps({ entries: [soup([held(TODAY)])] as never })
  answer()
  await flushPromises()
  const active = document.activeElement as HTMLElement
  expect(active.dataset.entry ?? active.id).toBe(focused)
  wrapper.unmount()
})

// Wrong behaviour caught: Enter in the search did nothing, so a keyboard user typed a name and had to Tab to its row;
// or Enter picked a row that is done for today, or one of several hits.
test.each([
  ['one hit', 'sup', [soup([])], ['Suppe']],
  ['two hits', 's', [soup([]), { ...soup([]), _id: 'e2', data: { name: 'Salat' } }], []],
  ['one hit that is done today', 'sup', [soup([held(TODAY)])], []],
] as const)('Enter in the search picks only a single hit that is not done: %s', async (_name, typed, entries, picked) => {
  const wrapper = mount(PickSheet, { props: { brick, task: brick.tasks![0]!, entries: entries as never, main: 'de', site: 'cafe' }, attachTo: document.body })
  await flushPromises()
  await wrapper.get('#pick-search').setValue(typed)
  await wrapper.get('#pick-search').trigger('keydown', { key: 'Enter' })
  expect((wrapper.emitted('pick') ?? []).map(([entry]) => (entry as { data: { name: string } }).data.name)).toEqual(picked)
  wrapper.unmount()
})
