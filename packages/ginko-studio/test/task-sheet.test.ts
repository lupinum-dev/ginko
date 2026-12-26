// @vitest-environment happy-dom
// The quick-task sheet (TaskSheet) with the real form engine and the German catalog. Nuxt's auto-imports become
// globals; Convex, the writes and the toast are replaced, and each field is a plain input unless a test needs the real
// fields (languages).
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { addDays, collection, defineSite, f, single, todayIn } from '@lupinum/ginko/internal'
import { serializeSchema } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import { Popover, PopoverContent, PopoverTrigger } from '@studio/components/ui/popover'
import SlashMenu from '../app/components/editor/SlashMenu.vue'
import catalog from '../i18n/de.json' with { type: 'json' }

const { computed, defineComponent, h, inject, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, toValue, watch } = vue
Object.entries({ computed, inject, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, watch, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('onBeforeRouteLeave', () => {})
vi.stubGlobal('onBeforeRouteUpdate', () => {})
const toasts: string[] = []
vi.stubGlobal('useToast', () => ({ show: (text: string) => toasts.push(text) }))
vi.stubGlobal('useConvexAuth', () => ({ user: ref({ id: 'u1' }) }))
vi.stubGlobal('useConvexConnectionState', () => ({ isConnected: ref(true) }))
vi.stubGlobal('useConvex', () => ({ query: async () => null }))
// The writes record what the form sends.
const ops = { opId: () => crypto.randomUUID(), createEntry: vi.fn(async () => ({ entry: 'new1' })), saveEntry: vi.fn(async () => ({ rev: 2 })), restoreEntry: vi.fn(async () => true) }
vi.stubGlobal('useOps', () => ops)

/**
 * The prefill query as Convex serves it: while the sheet asks for it (args, not 'skip') it is live and gets the
 * server's answers and errors; a skipped query gets nothing, and asking again runs it again.
 */
const prefill = { live: false, asked: 0, data: shallowRef<unknown>(), error: shallowRef<unknown>() }
vi.stubGlobal('useConvexQuery', (fn: unknown, args: unknown) => {
  // No own proposal on the entry (proposals.ownFor answers null): the form starts from the prefill.
  // A skipped query (no entry to ask for) hears nothing.
  if (String(fn) === 'datedChanges.list') return { data: computed(() => (toValue(args) === 'skip' ? undefined : datedRows.value)), error: ref(undefined) }
  if (String(fn) !== 'tasks.prefill') return { data: String(fn) === 'proposals.ownFor' ? ownProposal : ref(undefined), error: ref(undefined) }
  watch(() => toValue(args), (now) => {
    prefill.live = now !== 'skip'
    prefill.data.value = undefined
    prefill.error.value = undefined
    if (prefill.live) prefill.asked++
  }, { immediate: true, flush: 'sync' })
  return { data: prefill.data, error: prefill.error }
})
/** The entry's changes for a later day (datedChanges.list). */
const datedRows = shallowRef<unknown>([])
/** The person's own proposal on the entry (proposals.ownFor); null while there is none. */
const ownProposal = shallowRef<unknown>(null)
/** The server's answer to the live query; a skipped one never hears it. */
function answer(result: { data: unknown } | { error: unknown }) {
  if (!prefill.live) return
  if ('data' in result) prefill.data.value = result.data
  else prefill.error.value = result.error
}

const { useEntryForm } = await import('../app/composables/useEntryForm')
vi.stubGlobal('useEntryForm', useEntryForm)
const { default: TaskSheet } = await import('../app/components/TaskSheet.vue')

const schema = serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
  pages: { home: { de: '/' } },
  bricks: {
    notices: collection({
      label: 'Hinweise', max: 5, order: 'manual', listing: { title: 'text', detail: 'until' },
      fields: { text: f.text('Text', { translate: false }), until: f.date('Gilt bis', { optional: true }) },
      tasks: [{ id: 'add', label: 'Hinweis hinzufügen', kind: 'create' }],
    }),
  },
}))
const brick = schema.bricks.notices!

const fieldProps = { path: { type: String, required: true }, modelValue: { type: null, default: undefined } } as const
const input = (props: { path: string; modelValue: unknown }, emit: (event: 'update:modelValue', value: string) => void) =>
  h('input', { name: props.path, value: props.modelValue ?? '', onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value) })
/** A field as a plain input named by its key. */
const FieldStub = defineComponent({ name: 'GinkoField', props: fieldProps, emits: ['update:modelValue'], setup: (props, { emit }) => () => input(props, emit) })

/** A field that also opens things over the form: a popover (as the Studio's lists, menus and pickers do) and the slash menu. */
const OverlayField = defineComponent({
  name: 'GinkoField',
  props: fieldProps,
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => props.path !== 'text' ? null : h('div', [
    input(props, emit),
    h(Popover, null, { default: () => [h(PopoverTrigger, null, { default: () => 'Liste öffnen' }), h(PopoverContent, { 'data-test': 'popover' }, { default: () => 'Liste' })] }),
    h(SlashMenu, { state: { open: true, items: [], selected: 0, choose: () => {} } as never }),
  ]),
})
const popover = () => document.querySelector<HTMLElement>('[data-test="popover"]')
/** Escape as the browser sends it; the returned event tells whether the page kept it from becoming a close request. */
function escape(on: Element) {
  const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  on.dispatchEvent(key)
  return key
}

function mountSheet(field = FieldStub) {
  return mount(TaskSheet, {
    props: { site: 'restaurant', brickKey: 'notices', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema },
    global: { stubs: { GinkoField: field } },
    attachTo: document.body,
  })
}

// reka-ui positions popups with it; happy-dom has none.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

// One fixed day for every test, far from New Year: the sheet adds the year to a day of another year, so the expected
// texts would change with the day the tests run.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.parse('2026-10-15T10:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  prefill.asked = 0
  ownProposal.value = null
  toasts.length = 0
  ops.createEntry.mockClear()
  ops.saveEntry.mockClear()
  ops.restoreEntry.mockClear()
})

// Wrong behaviour caught (J4): a failed refresh of the prefill, long after the form loaded, replaced every field with
// "Deine Eingaben sind noch da", while the input was no longer visible and the next Escape offered "Verwerfen".
test('a failure after the form loaded leaves the fields and the typed input in place', async () => {
  const wrapper = mountSheet()
  answer({ data: {} })
  await flushPromises()
  await wrapper.get('input[name="text"]').setValue('Küche ab 18 Uhr')

  answer({ error: new Error('connection lost') })
  await flushPromises()
  expect((wrapper.get('input[name="text"]').element as HTMLInputElement).value).toBe('Küche ab 18 Uhr')
  expect(wrapper.text()).not.toContain('Deine Eingaben sind noch da')
  wrapper.unmount()
})

// Wrong behaviour caught: a first answer that failed left the sheet with an error and no way but closing it.
test('a prefill that fails to load says so and asks for it again with "Erneut versuchen"', async () => {
  vi.spyOn(console, 'error').mockImplementationOnce(() => {})
  const wrapper = mountSheet()
  answer({ error: new Error('connection lost') })
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Das ließ sich nicht laden.')
  expect(wrapper.find('input[name="text"]').exists()).toBe(false)

  await wrapper.findAll('button').find((b) => b.text() === 'Erneut versuchen')!.trigger('click')
  await flushPromises()
  expect(prefill.asked).toBe(2)
  expect(wrapper.text()).toContain('Lädt …')
  answer({ data: { text: 'Heute Ruhetag' } })
  await flushPromises()
  expect((wrapper.get('input[name="text"]').element as HTMLInputElement).value).toBe('Heute Ruhetag')
  wrapper.unmount()
})

// Wrong behaviour caught (romi-1, J1, P4): the sheet is a modal <dialog> in the browser's top layer, and lists, menus,
// popovers and the slash menu opened from it rendered into <body> beneath it, unseen and not clickable.
test('what opens inside the sheet renders inside its <dialog>, above the page', async () => {
  const wrapper = mountSheet(OverlayField)
  answer({ data: {} })
  await flushPromises()
  await wrapper.findAll('button').find((b) => b.text() === 'Liste öffnen')!.trigger('click')
  await flushPromises()
  const dialog = wrapper.get('dialog').element
  const slash = [...document.querySelectorAll('[role="status"]')].find((p) => p.textContent === 'Nichts gefunden.')
  expect([popover() && dialog.contains(popover()), slash && dialog.contains(slash)]).toEqual([true, true])
  wrapper.unmount()
})

// Wrong behaviour caught (romi-2, J5): Escape that closed a popover in the sheet also reached the <dialog> as a close
// request and asked "Änderungen verwerfen?", one click from losing the input. After a few Escapes the browser closed the
// <dialog> on its own while the app still held the sheet open, and the task button did nothing until a reload.
test('Escape closes an open popover first, then asks before the typed input goes; a dialog the browser closes closes the sheet', async () => {
  const wrapper = mountSheet(OverlayField)
  answer({ data: {} })
  await flushPromises()
  await wrapper.get('input[name="text"]').setValue('Küche ab 18 Uhr')
  await wrapper.findAll('button').find((b) => b.text() === 'Liste öffnen')!.trigger('click')
  await flushPromises()

  const first = escape(popover()!)
  await flushPromises()
  expect([popover(), first.defaultPrevented, wrapper.text().includes('Änderungen verwerfen?')]).toEqual([null, true, false])

  const second = escape(wrapper.get('input[name="text"]').element)
  await flushPromises()
  expect([second.defaultPrevented, wrapper.text().includes('Änderungen verwerfen?')]).toEqual([true, true])
  expect(wrapper.emitted('close')).toBeUndefined()

  wrapper.get('dialog').element.dispatchEvent(new Event('close'))
  expect(wrapper.emitted('close')).toHaveLength(1)
  wrapper.unmount()
})

// Wrong behaviour caught: the browser closed the sheet itself while a save was on its way (a second back gesture), and
// when that save failed later nobody heard of it: the input was gone without a word.
test('a save on its way when the browser closes the sheet still reports its failure', async () => {
  const wrapper = mountSheet()
  answer({ data: {} })
  await flushPromises()
  await wrapper.get('input[name="text"]').setValue('Küche ab 18 Uhr')
  let fail!: (error: unknown) => void
  ops.createEntry.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  await wrapper.get('form').trigger('submit')
  await flushPromises()

  wrapper.get('dialog').element.dispatchEvent(new Event('close'))
  expect(wrapper.emitted('close')).toHaveLength(1)
  // The page takes the closed sheet away.
  wrapper.unmount()
  fail({ code: 'FORBIDDEN', message: 'Das darfst du nicht.' })
  await flushPromises()
  expect(toasts).toEqual(['Speichern läuft weiter. Ohne Verbindung wird es übernommen, sobald sie wieder da ist.', 'Nicht gespeichert: Das darfst du nicht.'])
})

describe('own proposal', () => {
  const site = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    pages: { home: { de: '/' } },
    bricks: { banner: single({ label: 'Banner', fields: { text: f.text('Text', { translate: false }), note: f.text('Notiz', { translate: false }) }, tasks: [{ id: 'say', label: 'Banner ändern', kind: 'edit', fields: ['text', 'note'] }] }) },
  }))
  const proposal = (status: 'open' | 'rejected', fits = true) =>
    ({ task: 'banner.say', status, fits, proposal: 'p1', fields: { text: 'Vorschlag' }, createdAt: 1_700_000_000_000, reason: 'Zu lang' })
  const entryOf = (text: string, rev = 1, note = 'Notiz') => ({ _id: 'b1', brick: 'banner', kind: 'single', order: 0, rev, lifeRev: rev, fieldRevs: {}, prints: {}, data: { text, note } })
  const mountEdit = () => {
    const brick = site.bricks.banner!
    const entry = entryOf('Gespeichert')
    return mount(TaskSheet, {
      props: { site: 'restaurant', brickKey: 'banner', brick, task: brick.tasks![0]!, entry: entry as never, main: 'de', locales: ['de'], schema: site },
      global: { stubs: { GinkoField: FieldStub, ProposalWithdraw: true } },
      attachTo: document.body,
    })
  }
  const text = (wrapper: ReturnType<typeof mountEdit>, name = 'text') => (wrapper.get(`input[name="${name}"]`).element as HTMLInputElement).value

  // Wrong behaviour caught: after the prefill query stopped, "Deinen Vorschlag wieder öffnen" did nothing.
  test('"Deine Anfrage wieder öffnen" puts the rejected values back in the form', async () => {
    ownProposal.value = proposal('rejected')
    const wrapper = mountEdit()
    answer({ data: { text: 'Gespeichert', note: 'Notiz' } })
    await flushPromises()
    expect(text(wrapper)).toBe('Gespeichert')
    const reopen = wrapper.findAll('button').find((b) => b.text() === 'Deine Anfrage wieder öffnen')!
    await reopen.trigger('click')
    expect(text(wrapper)).toBe('Vorschlag')
    wrapper.unmount()
  })

  // Wrong behaviour caught: after Zurückziehen the untouched form kept the withdrawn values, so Speichern sent them again.
  test('an untouched sheet goes back to the stored values when its open proposal goes away', async () => {
    ownProposal.value = proposal('open')
    const wrapper = mountEdit()
    answer({ data: { text: 'Gespeichert', note: 'Notiz' } })
    await flushPromises()
    expect(text(wrapper)).toBe('Vorschlag')
    ownProposal.value = null
    await flushPromises()
    expect(text(wrapper)).toBe('Gespeichert')
    wrapper.unmount()
  })

  // Wrong behaviour caught: the reset used the stored values from when the sheet opened, so a change someone else saved
  // meanwhile showed as the person's own edit, and Speichern would have undone it.
  test.each([
    ['is withdrawn', null],
    ['is decided', proposal('rejected')],
    ['stops fitting', proposal('open', false)],
  ])('an untouched sheet shows the current stored values, clean, when its open proposal %s', async (_, after) => {
    ownProposal.value = proposal('open')
    const wrapper = mountEdit()
    answer({ data: { text: 'Gespeichert', note: 'Notiz' } })
    await flushPromises()
    expect(text(wrapper)).toBe('Vorschlag')
    await wrapper.setProps({ entry: entryOf('Von anderen', 2, 'Neue Notiz') as never })
    ownProposal.value = after
    await flushPromises()
    expect(text(wrapper)).toBe('Von anderen')
    expect(text(wrapper, 'note')).toBe('Neue Notiz')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  // Wrong behaviour caught: the reopened form started from the stored values of the time the sheet opened.
  test('"Deine Anfrage wieder öffnen" lays the rejected values over the current stored ones', async () => {
    ownProposal.value = proposal('rejected')
    const wrapper = mountEdit()
    answer({ data: { text: 'Gespeichert', note: 'Notiz' } })
    await flushPromises()
    await wrapper.setProps({ entry: entryOf('Gespeichert', 2, 'Neue Notiz') as never })
    await wrapper.findAll('button').find((b) => b.text() === 'Deine Anfrage wieder öffnen')!.trigger('click')
    expect(text(wrapper)).toBe('Vorschlag')
    expect(text(wrapper, 'note')).toBe('Neue Notiz')
    wrapper.unmount()
  })
})

describe('languages', () => {
  const bilingual = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
    pages: { home: { de: '/', en: '/en' } },
    bricks: {
      dishes: collection({
        label: 'Speisen', max: 50, order: 'manual', listing: { title: 'name', detail: 'price' },
        fields: { name: f.text('Name'), price: f.money('Preis') },
        tasks: [{ id: 'add', label: 'Gericht hinzufügen', kind: 'create' }],
      }),
      hours: single({
        label: 'Öffnungszeiten',
        fields: { exceptions: f.list('Ausnahmen', { itemLabel: 'Ausnahme', max: 10, fields: { reason: f.text('Grund'), from: f.date('Ab', { optional: true }), closed: f.boolean('Geschlossen') } }) },
        tasks: [{ id: 'holiday', label: 'Betriebsurlaub', kind: 'edit', fields: ['exceptions'] }],
      }),
      soups: collection({
        label: 'Suppen', max: 50, order: 'manual', listing: { title: 'name' },
        fields: { name: f.text('Name'), allergens: f.choices('Allergene', { options: [{ value: 'a', label: 'Gluten' }, { value: 'g', label: 'Milch' }], askAgainWhen: 'name' }) },
        tasks: [{ id: 'edit', label: 'Suppe bearbeiten', kind: 'edit', fields: ['name', 'allergens'] }],
      }),
      lunch: single({
        label: 'Mittagsmenü',
        fields: { days: f.list('Tage', { itemLabel: 'Tag', max: 5, fields: { dish: f.text('Gericht'), allergens: f.choices('Allergene', { options: [{ value: 'a', label: 'Gluten' }, { value: 'g', label: 'Milch' }], askAgainWhen: 'dish' }) } }) },
        tasks: [{ id: 'week', label: 'Mittagsmenü dieser Woche', kind: 'edit', fields: ['days'] }],
      }),
    },
  }))
  const sheet = (brickKey: 'dishes' | 'hours' | 'lunch' | 'soups', entry?: unknown) => {
    const brick = bilingual.bricks[brickKey]!
    return mount(TaskSheet, {
      props: { site: 'restaurant', brickKey, brick, task: brick.tasks![0]!, entry: entry as never, main: 'de', locales: ['de', 'en'], schema: bilingual },
      attachTo: document.body,
    })
  }
  const value = (wrapper: ReturnType<typeof sheet>, id: string) => (wrapper.get(`#${id}`).element as HTMLInputElement).value
  const language = (wrapper: ReturnType<typeof sheet>, name: string) => wrapper.findAll('[role="group"] button, [role="radio"]').find((b) => b.text().startsWith(name))!
  /** The stored hours with one exception that has both languages. */
  const hours = () => {
    const data = { exceptions: [{ _id: 'r1', reason: { de: 'Betriebsurlaub', en: 'Company holiday' }, closed: true }] }
    return { data, entry: { _id: 'h1', brick: 'hours', kind: 'single', order: 0, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data } }
  }

  // Wrong behaviour caught (WD-4, WS-8, F6): a quick task stored German only, so a new dish showed German on the English
  // site; with a switch, input typed in one language must not land in the other or get lost on the way.
  test('"Gericht hinzufügen" stores the German and the English name in one Speichern', async () => {
    const wrapper = sheet('dishes')
    answer({ data: {} })
    await flushPromises()
    await wrapper.get('#f-name').setValue('Kürbissuppe')
    expect(language(wrapper, 'Englisch').text()).toContain('Übersetzung unvollständig')

    await language(wrapper, 'Englisch').trigger('click')
    await flushPromises()
    // Only texts to translate: the price applies to every language.
    expect([value(wrapper, 'f-name'), wrapper.find('#f-price').exists()]).toEqual(['', false])
    expect(wrapper.text()).toContain('Kürbissuppe')
    await wrapper.get('#f-name').setValue('Pumpkin soup')
    expect(language(wrapper, 'Englisch').text()).not.toContain('Übersetzung unvollständig')

    await language(wrapper, 'Deutsch').trigger('click')
    await flushPromises()
    expect(value(wrapper, 'f-name')).toBe('Kürbissuppe')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(ops.createEntry).toHaveBeenCalledTimes(1)
    expect((ops.createEntry.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data.name).toEqual({ de: 'Kürbissuppe', en: 'Pumpkin soup' })
    wrapper.unmount()
  })

  // Wrong behaviour caught: the save went out with the German locale, and the server kept only the German of each text,
  // silently dropping the English typed in the sheet.
  test('an English reason typed in an edit task is saved with every language, not in German only', async () => {
    const stored = { exceptions: [{ _id: 'r1', reason: { de: 'Betriebsurlaub' }, closed: true }] }
    const wrapper = sheet('hours', { _id: 'h1', brick: 'hours', kind: 'single', order: 0, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: stored })
    answer({ data: stored })
    await flushPromises()
    await language(wrapper, 'Englisch').trigger('click')
    await flushPromises()
    await wrapper.get('#f-exceptions-r1-reason').setValue('Company holiday')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const [sent] = ops.saveEntry.mock.calls[0] as unknown as [Record<string, unknown> & { fields: { exceptions: { reason: unknown }[] } }]
    expect(['locale' in sent, sent.fields.exceptions[0]!.reason]).toEqual([false, { de: 'Betriebsurlaub', en: 'Company holiday' }])
    wrapper.unmount()
  })

  // Wrong behaviour caught: the English view does not show the allergens, so a changed German dish went out from there
  // without "Noch richtig?"; or a "Ja, stimmt" given in German was asked for again after a look at the English.
  test('"Noch richtig?" about a changed German dish is asked in German before an English Speichern, and only once', async () => {
    const stored = { days: [{ _id: 'd1', dish: { de: 'Kürbissuppe' }, allergens: ['g'] }] }
    const wrapper = sheet('lunch', { _id: 'l1', brick: 'lunch', kind: 'single', order: 0, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: stored })
    answer({ data: stored })
    await flushPromises()
    await wrapper.get('#f-days-d1-dish').setValue('Kürbiscremesuppe')
    await language(wrapper, 'Englisch').trigger('click')
    await flushPromises()
    await wrapper.get('#f-days-d1-dish').setValue('Pumpkin cream soup')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const confirm = () => wrapper.findAll('.check button').find((b) => b.text() === 'Ja, stimmt')
    expect([ops.saveEntry.mock.calls.length, value(wrapper, 'f-days-d1-dish'), document.activeElement === confirm()?.element]).toEqual([0, 'Kürbiscremesuppe', true])

    await confirm()!.trigger('click')
    await language(wrapper, 'Englisch').trigger('click')
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const [sent] = ops.saveEntry.mock.calls[0] as unknown as [{ fields: { days: { dish: unknown }[] } }]
    expect(sent.fields.days[0]!.dish).toEqual({ de: 'Kürbiscremesuppe', en: 'Pumpkin cream soup' })
    wrapper.unmount()
  })

  // Wrong behaviour caught: only the full editor asked about a field of the entry itself, so "Gericht bearbeiten"
  // put a renamed dish online with its old allergens and no question.
  test('"Noch richtig?" about a renamed dish blocks the quick task until it is confirmed, also from the English view', async () => {
    const stored = { name: { de: 'Kürbissuppe' }, allergens: ['g'] }
    const wrapper = sheet('soups', { _id: 's1', brick: 'soups', kind: 'item', order: 0, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: stored })
    answer({ data: stored })
    await flushPromises()
    await wrapper.get('#f-name').setValue('Kürbiscremesuppe')
    await language(wrapper, 'Englisch').trigger('click')
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, value(wrapper, 'f-name'), document.activeElement?.textContent]).toEqual([0, 'Kürbiscremesuppe', 'Ja, stimmt'])

    await wrapper.get('.check button').trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(ops.saveEntry).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  // Wrong behaviour caught: an error on a column the English view does not show, or on the German text, stayed in the
  // English view: "Bitte prüfe die markierten Felder." with nothing marked, or the German error on the English input.
  // And an English error after a switch back to German showed on the German input.
  test.each([
    { path: 'exceptions.r1.from', from: 'Englisch', view: 'Deutsch', input: 'f-exceptions-r1-from' },
    { path: 'exceptions.r1.reason.de', from: 'Englisch', view: 'Deutsch', input: 'f-exceptions-r1-reason' },
    { path: 'exceptions.r1.reason.en', from: 'Deutsch', view: 'Englisch', input: 'f-exceptions-r1-reason' },
  ])('an error at $path, saved in the $from view, shows once in the $view view with its input focused', async ({ path, from, view, input }) => {
    const { data, entry } = hours()
    const wrapper = sheet('hours', entry)
    answer({ data })
    await flushPromises()
    await wrapper.get('#f-exceptions-r1-reason').setValue('Winterpause')
    if (from === 'Englisch') {
      await language(wrapper, 'Englisch').trigger('click')
      await flushPromises()
    }
    ops.saveEntry.mockRejectedValueOnce({ code: 'INVALID', message: 'Bitte prüfe die markierten Felder.', details: { errors: [{ path, code: 'FORMAT', message: 'Das passt so nicht.' }] } })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect([language(wrapper, view).attributes('data-state'), document.activeElement?.id, wrapper.text().split('Das passt so nicht.').length - 1]).toEqual(['on', input, 1])
    wrapper.unmount()
  })

  // Wrong behaviour caught: a German text changed in the sheet left its English looking current, with no dot on
  // Englisch, although the save makes that English outdated.
  test('a German reason changed in the sheet marks its English as outdated until the English changes too', async () => {
    const { data, entry } = hours()
    const wrapper = sheet('hours', entry)
    answer({ data })
    await flushPromises()
    const gap = () => language(wrapper, 'Englisch').text().includes('Übersetzung unvollständig')
    expect(gap()).toBe(false)
    await wrapper.get('#f-exceptions-r1-reason').setValue('Winterpause')
    expect(gap()).toBe(true)

    await language(wrapper, 'Englisch').trigger('click')
    await flushPromises()
    const source = wrapper.get('[data-slot="translation-source"]')
    // No "Englisch stimmt noch": the sheet saves every language at once, and that confirmation belongs to Alles bearbeiten.
    expect([source.text().includes('Deutsch geändert seit Übersetzung'), source.findAll('button').length]).toEqual([true, 0])
    await wrapper.get('#f-exceptions-r1-reason').setValue('Winter break')
    expect([wrapper.text().includes('geändert seit Übersetzung'), gap()]).toEqual([false, false])
    wrapper.unmount()
  })
})

// The publish step (TEMPLATES 7.3, D60): what a create task and an edit of a live entry offer, and the save each button makes.
describe('publish step', () => {
  const posts = serializeSchema(defineSite({
    site: 'blog', name: 'Blog', url: 'https://blog.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    pages: { home: { de: '/' } },
    bricks: {
      posts: collection({
        label: 'Beiträge', max: 50, order: 'manual', listing: { title: 'title' }, publishedOn: 'date', fields: { title: f.text('Titel', { translate: false }), date: f.date('Datum', { optional: true }) },
        tasks: [{ id: 'write', label: 'Beitrag schreiben', kind: 'create' }, { id: 'fix', label: 'Beitrag ändern', kind: 'edit', fields: ['title'], pick: true }],
      }),
    },
  }))
  const mountStep = (key: 'posts', opts: { task?: number; approval?: boolean; entry?: unknown } = {}) => {
    const brick = posts.bricks[key]!
    return mount(TaskSheet, {
      props: { site: 'blog', brickKey: key, brick, task: brick.tasks![opts.task ?? 0]!, main: 'de', locales: ['de'], schema: posts, approval: opts.approval, entry: opts.entry as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
  }
  const footer = (wrapper: ReturnType<typeof mountStep>) => wrapper.get('footer').findAll('button').map((b) => b.text())
  const press = (wrapper: ReturnType<typeof mountStep>, label: string) => wrapper.get('footer').findAll('button').find((b) => b.text() === label)!.trigger('click')
  const open = async (wrapper: ReturnType<typeof mountStep>) => {
    answer({ data: {} })
    await flushPromises()
    await wrapper.get('input[name="title"]').setValue('Neuer Beitrag')
  }
  /** What the last save sent: the publish argument of the create call. */
  const sentPublish = () => (ops.createEntry.mock.calls.at(-1) as unknown as [{ publish?: { at?: number } }])[0].publish

  const stored = (state?: 'draft') => ({ _id: 'p1', brick: 'posts', kind: 'item', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: { title: 'Alt' }, ...(state ? { state } : {}) })

  // Wrong behaviour caught: a create keeps one "Speichern" that quietly makes a draft nobody finds, a quick edit of a
  // live entry has no one-press way online, or a draft's edit offers to publish it from the task.
  test.each([
    ['of a create task', 0, false, undefined, ['Veröffentlichen', 'Als Entwurf speichern', 'Später veröffentlichen', 'Abbrechen']],
    ['of a create task that needs a yes', 0, true, undefined, ['Zur Prüfung senden', 'Als Entwurf speichern', 'Später veröffentlichen', 'Abbrechen']],
    ['of an edit of a live entry', 1, false, 'live', ['Veröffentlichen', 'Speichern', 'Abbrechen']],
    ['of an edit of a draft', 1, false, 'draft', ['Speichern', 'Abbrechen']],
  ] as const)('the footer %s', async (_, task, approval, state, buttons) => {
    const wrapper = mountStep('posts', { task, approval, entry: state ? stored(state === 'draft' ? 'draft' : undefined) : undefined })
    answer({ data: {} })
    await flushPromises()
    expect(footer(wrapper)).toEqual(buttons)
    wrapper.unmount()
  })

  // Wrong behaviour caught: "Als Entwurf speichern" published, or "Veröffentlichen" left the entry a draft.
  test.each([
    ['Veröffentlichen', false, {}],
    ['Zur Prüfung senden', true, {}],
    ['Als Entwurf speichern', false, undefined],
    ['Als Entwurf speichern', true, undefined],
  ] as const)('"%s" (needs a yes: %s) creates with publish %j', async (label, approval, publish) => {
    const wrapper = mountStep('posts', { approval })
    await open(wrapper)
    await press(wrapper, label)
    await flushPromises()
    expect(ops.createEntry).toHaveBeenCalledTimes(1)
    expect(sentPublish()).toEqual(publish)
    expect(ops.createEntry.mock.calls[0]).toMatchObject([{ brick: 'posts', data: { title: 'Neuer Beitrag' }, timeZone: 'Europe/Vienna' }])
    wrapper.unmount()
  })

  // Wrong behaviour caught: the time was read in the browser's zone, or "Später veröffentlichen" went online at once.
  test.each([
    ['without a yes', false, 'Planen'],
    ['when it needs a yes (the request stores the time)', true, 'Zur Prüfung senden'],
  ] as const)('"Später veröffentlichen" asks for date and time in the site zone and sends them %s', async (_, approval, confirm) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-10-15T10:00:00Z'))
    try {
      const wrapper = mountStep('posts', { approval })
      await open(wrapper)
      expect(wrapper.find('input[type="datetime-local"]').exists()).toBe(false)
      await press(wrapper, 'Später veröffentlichen')
      await wrapper.get('input[type="datetime-local"]').setValue('2026-10-16T09:00')
      await press(wrapper, confirm)
      await flushPromises()
      expect(sentPublish()).toEqual({ at: Date.parse('2026-10-16T07:00:00Z') }) // 09:00 in Vienna, summer time
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  // Wrong behaviour caught: a time in the past reached the server, which refused it after the person had left the sheet.
  test('a planned time that has passed is named and nothing is sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-10-15T10:00:00Z'))
    try {
      const wrapper = mountStep('posts')
      await open(wrapper)
      await press(wrapper, 'Später veröffentlichen')
      await wrapper.get('input[type="datetime-local"]').setValue('2026-10-14T09:00')
      await press(wrapper, 'Planen')
      await flushPromises()
      expect(wrapper.get('[data-test="publish-later"] [role="alert"]').text()).toBe('Bitte einen Zeitpunkt in der Zukunft wählen.')
      expect(ops.createEntry).not.toHaveBeenCalled()
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  // Wrong behaviour caught (D196): the sheet where a post is written put one dated in the future online at once without
  // a word, or "Später veröffentlichen" suggested tomorrow, not the post's own day.
  test('a new entry dated in the future gets a note above the buttons, and its day is the one suggested', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-10-15T10:00:00Z'))
    try {
      const wrapper = mountStep('posts')
      await open(wrapper)
      expect(wrapper.find('[data-test="date-ahead"]').exists()).toBe(false)
      await wrapper.get('input[name="date"]').setValue('2026-10-20')
      expect(wrapper.get('[data-test="date-ahead"]').text()).toBe('„Datum“ liegt in der Zukunft (Di., 20. Okt.). Der Eintrag ist trotzdem gleich nach dem Veröffentlichen auf der Website zu sehen. Soll er erst an dem Tag erscheinen, wähle „Später veröffentlichen“.')
      await press(wrapper, 'Später veröffentlichen')
      expect(wrapper.find('[data-test="date-ahead"]').exists()).toBe(false)
      expect((wrapper.get('#sheet-publish-at').element as HTMLInputElement).value).toBe('2026-10-20T09:00')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  // Wrong behaviour caught: Enter in the title field published the entry (implicit form submit hit the primary button).
  test('Enter in a field keeps the entry a draft', async () => {
    const wrapper = mountStep('posts')
    await open(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(ops.createEntry).toHaveBeenCalledTimes(1)
    expect(sentPublish()).toBeUndefined()
    wrapper.unmount()
  })

  // Wrong behaviour caught: with the time open, the big button still published at once next to a second, look-alike confirm.
  test('with the time open the footer has one primary, which plans', async () => {
    const wrapper = mountStep('posts')
    await open(wrapper)
    await press(wrapper, 'Später veröffentlichen')
    expect(footer(wrapper)).toEqual(['Planen', 'Als Entwurf speichern', 'Später veröffentlichen', 'Abbrechen'])
    expect(wrapper.get('[data-test="publish-later"]').findAll('button')).toHaveLength(0)
    wrapper.unmount()
  })

  // Wrong behaviour caught: a task's Veröffentlichen left the change waiting unpublished, or its Speichern (and Ctrl+S)
  // put it on the website.
  test.each([['Veröffentlichen', true], ['Speichern', undefined], ['Ctrl+S', undefined]] as const)('"%s" on an edit of a live entry saves with publish %j', async (how, publish) => {
    const wrapper = mountStep('posts', { task: 1, entry: stored() })
    await open(wrapper)
    if (how === 'Ctrl+S') await wrapper.get('form').trigger('keydown', { key: 's', ctrlKey: true })
    else await press(wrapper, how)
    await flushPromises()
    expect(ops.saveEntry).toHaveBeenCalledTimes(1)
    const [sent] = ops.saveEntry.mock.calls[0] as unknown as [{ publish?: true; fields: unknown }]
    expect([sent.fields, sent.publish]).toEqual([{ title: 'Neuer Beitrag' }, publish])
    wrapper.unmount()
  })

  // Wrong behaviour caught: Ctrl+S on the publish step put the entry on the website.
  test('Ctrl+S keeps the entry a draft', async () => {
    const wrapper = mountStep('posts')
    await open(wrapper)
    await wrapper.get('form').trigger('keydown', { key: 's', ctrlKey: true })
    await flushPromises()
    expect(ops.createEntry).toHaveBeenCalledTimes(1)
    expect(sentPublish()).toBeUndefined()
    wrapper.unmount()
  })
})

describe('"Gilt ab" of a task that asks for the day (D131)', () => {
  const menu = serializeSchema(defineSite({
    site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    pages: { home: { de: '/' } },
    bricks: {
      items: collection({
        label: 'Karte', max: 50, order: 'manual', listing: { title: 'title' }, timeline: { public: ['title'] },
        fields: { title: f.text('Titel', { translate: false }) },
        tasks: [{ id: 'price', label: 'Preis ändern', kind: 'edit', fields: ['title'], pick: true, when: { from: 'ask' } }],
      }),
    },
  }))
  const brick = menu.bricks.items!
  const stored = { _id: 'i1', brick: 'items', kind: 'item', order: 1, rev: 4, lifeRev: 1, fieldRevs: {}, prints: {}, data: { title: 'Alt' } }
  const mountAsk = () => mount(TaskSheet, {
    props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: stored as never },
    global: { stubs: { GinkoField: FieldStub } },
    attachTo: document.body,
  })
  const footer = (wrapper: ReturnType<typeof mountAsk>) => wrapper.get('footer').findAll('button').map((b) => b.text())
  const press = (wrapper: ReturnType<typeof mountAsk>, label: string) => wrapper.get('footer').findAll('button').find((b) => b.text() === label)!.trigger('click')
  // Days are counted from the site's today, not the UTC one: near midnight they differ (E10).
  const inDays = (n: number) => addDays(todayIn('Europe/Vienna'), n)
  const ready = async (wrapper: ReturnType<typeof mountAsk>) => {
    answer({ data: {} })
    await flushPromises()
    await wrapper.get('input[name="title"]').setValue('Neu')
  }
  afterEach(() => { datedRows.value = [] })

  // Wrong behaviour caught (I2.1): a reopened own request for a later day showed an empty day, so Veröffentlichen
  // replaced it with a request for now.
  test('reopening an own dated request puts its day into the field', async () => {
    const day = inDays(10)
    ownProposal.value = { task: 'items.price', status: 'rejected', fits: true, proposal: 'p1', fields: { title: 'Vorschlag' }, from: day, createdAt: 0, reason: 'Zu früh' }
    const wrapper = mountAsk()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Deine Anfrage wieder öffnen')!.trigger('click')
    await flushPromises()
    const short = new Intl.DateTimeFormat('de', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
    expect([(wrapper.get('#sheet-starts-on').element as HTMLInputElement).value, footer(wrapper)[0]]).toEqual([day, `Ab ${short} veröffentlichen`])
    ownProposal.value = null
    wrapper.unmount()
  })

  // Wrong behaviour caught: the field is missing, an empty field plans a change (instead of saving as today), or a day
  // goes out as a publish now, without `from`, or with "Speichern" still offered beside it (it would drop the day).
  test('empty saves as today; a day saves with from', async () => {
    const wrapper = mountAsk()
    await ready(wrapper)
    expect(wrapper.get('label[for="sheet-starts-on"]').text()).toContain('Gilt ab')
    expect(wrapper.text()).toContain('Leer: ab sofort')
    await press(wrapper, 'Veröffentlichen')
    await flushPromises()
    const [now] = ops.saveEntry.mock.calls[0] as unknown as [{ publish?: true; from?: string }]
    expect([now.publish, now.from]).toEqual([true, undefined])
    wrapper.unmount()

    ops.saveEntry.mockClear()
    const second = mountAsk()
    await ready(second)
    const day = inDays(10)
    await second.get('#sheet-starts-on').setValue(day)
    const [primary] = footer(second)
    expect(primary).toMatch(/^Ab .+ veröffentlichen$/)
    expect(footer(second)).not.toContain('Speichern')
    await press(second, primary!)
    await flushPromises()
    const [later] = ops.saveEntry.mock.calls[0] as unknown as [{ publish?: true; from?: string; fields: unknown }]
    expect([later.fields, later.publish, later.from]).toEqual([{ title: 'Neu' }, undefined, day])
    expect(second.emitted('close')).toHaveLength(1)
    second.unmount()
  })

  // Wrong behaviour caught: today goes to the server as a day (it refuses it after the person waited) instead of the
  // field saying so at once.
  test('today is refused in the field', async () => {
    const wrapper = mountAsk()
    await ready(wrapper)
    await wrapper.get('#sheet-starts-on').setValue(inDays(0))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Der Tag muss nach heute liegen.')
    wrapper.unmount()
  })

  // Wrong behaviour caught (I2.3): someone took the entry offline while the sheet was open; the day field went, and the
  // save wrote the value into the draft without a word, though the person had set a later day.
  test('an entry taken offline with a day typed: the save sends the day and shows the refusal', async () => {
    ops.saveEntry.mockImplementationOnce(async () => { throw { code: 'INVALID', message: 'Nur ein Eintrag, der online ist, bekommt eine Änderung ab einem Tag.' } })
    const wrapper = mountAsk()
    await ready(wrapper)
    const day = inDays(10)
    await wrapper.get('#sheet-starts-on').setValue(day)
    await wrapper.setProps({ entry: { ...stored, state: 'draft' } as never })
    expect((wrapper.get('#sheet-starts-on').element as HTMLInputElement).value).toBe(day)
    // J2: the button says what it sends, a change of that day, not "Speichern".
    const short = new Intl.DateTimeFormat('de', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
    expect(footer(wrapper)[0]).toBe(`Ab ${short} veröffentlichen`)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    const calls = ops.saveEntry.mock.calls.map((c) => (c as unknown as [{ from?: string; publish?: true }])[0])
    expect([calls.map((c) => [c.from, c.publish]), wrapper.get('[role="alert"]').text(), wrapper.emitted('close')]).toEqual([[[day, undefined]], 'Nur ein Eintrag, der online ist, bekommt eine Änderung ab einem Tag.', undefined])
    wrapper.unmount()
  })

  // Wrong behaviour caught: on the sheet of a draft entry the primary button was a submit button, so Enter in a field
  // sent the change for the typed day, as a press on the button does (a live entry's Enter never sends).
  test('Enter in the sheet of a draft entry with a day sends nothing and moves to the button', async () => {
    const wrapper = mountAsk()
    await ready(wrapper)
    await wrapper.get('#sheet-starts-on').setValue(inDays(10))
    await wrapper.setProps({ entry: { ...stored, state: 'draft' } as never })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, document.activeElement?.id, wrapper.get('#sheet-primary').attributes('type')]).toEqual([0, 'sheet-primary', 'button'])
    wrapper.unmount()
  })

  // Wrong behaviour caught (E1): a day typed by keyboard and not finished leaves the input empty, which read as "no day",
  // so the button, Enter or Ctrl+S put the value online now, although it was meant for a later day.
  test.each([['the button'], ['Enter'], ['Ctrl+S']] as const)('a day typed and not finished is refused (%s)', async (how) => {
    const wrapper = mountAsk()
    await ready(wrapper)
    const day = wrapper.get('#sheet-starts-on')
    Object.defineProperty(day.element, 'validity', { value: { badInput: true } })
    await day.trigger('keyup')
    if (how === 'the button') await press(wrapper, 'Veröffentlichen')
    else if (how === 'Enter') await wrapper.get('form').trigger('submit')
    else await wrapper.get('input[name="title"]').trigger('keydown', { key: 's', ctrlKey: true })
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Das ist kein Datum. Bitte wähle einen Tag oder leere das Feld.')
    expect(document.activeElement).toBe(day.element)
    wrapper.unmount()
  })

  // Wrong behaviour caught (H1.5): a date typed and not finished had no "Leeren" (the model is empty), so the person had
  // to delete each part of it by hand to save as today.
  test('"Leeren" empties a day typed and not finished', async () => {
    const wrapper = mountAsk()
    await ready(wrapper)
    const day = wrapper.get('#sheet-starts-on')
    Object.defineProperty(day.element, 'validity', { value: { badInput: true }, configurable: true })
    await day.trigger('keyup')
    // The browser drops the typed parts with the value: the emptied input is no longer "not a date".
    Object.defineProperty(day.element, 'validity', { value: { badInput: false }, configurable: true })
    await wrapper.findAll('button').find((b) => b.text() === 'Leeren')!.trigger('click')
    await flushPromises()
    expect([(day.element as HTMLInputElement).value, wrapper.text().includes('Das ist kein Datum.'), document.activeElement === day.element]).toEqual(['', false, true])
    wrapper.unmount()
  })

  // Wrong behaviour caught (I2.2): a browser that keeps the typed parts after "Leeren" still showed nothing wrong, and
  // the next press saved as "today" while the field showed a half-typed day.
  test('"Leeren" keeps "not a date" while the input still reports typed parts', async () => {
    const wrapper = mountAsk()
    await ready(wrapper)
    const day = wrapper.get('#sheet-starts-on')
    Object.defineProperty(day.element, 'validity', { value: { badInput: true }, configurable: true })
    await day.trigger('keyup')
    await wrapper.findAll('button').find((b) => b.text() === 'Leeren')!.trigger('click')
    await flushPromises()
    await press(wrapper, 'Veröffentlichen')
    await flushPromises()
    expect([wrapper.text().includes('Das ist kein Datum.'), ops.saveEntry.mock.calls.length]).toEqual([true, 0])
    wrapper.unmount()
  })

  // Wrong behaviour caught (E1): a reload brought back the typed values without their day, and the next press of the
  // button put them online now.
  test('the local copy brings the day back with the values', async () => {
    localStorage.clear()
    const day = inDays(10)
    const first = mountAsk()
    await ready(first)
    await first.get('#sheet-starts-on').setValue(day)
    first.unmount()

    const second = mountAsk()
    answer({ data: {} })
    await flushPromises()
    await second.findAll('button').find((b) => b.text() === 'Wiederherstellen')!.trigger('click')
    await flushPromises()
    expect([(second.get('input[name="title"]').element as HTMLInputElement).value, (second.get('#sheet-starts-on').element as HTMLInputElement).value]).toEqual(['Neu', day])
    second.unmount()
    localStorage.clear()
  })

  // Wrong behaviour caught (H1.2): restoring a copy without a day emptied the day already typed, so the next press put
  // the values online now.
  test('a local copy without a day keeps the day typed', async () => {
    localStorage.clear()
    const first = mountAsk()
    await ready(first)
    first.unmount()

    const second = mountAsk()
    answer({ data: {} })
    await flushPromises()
    const day = inDays(10)
    await second.get('#sheet-starts-on').setValue(day)
    await second.findAll('button').find((b) => b.text() === 'Wiederherstellen')!.trigger('click')
    await flushPromises()
    expect([(second.get('input[name="title"]').element as HTMLInputElement).value, (second.get('#sheet-starts-on').element as HTMLInputElement).value]).toEqual(['Neu', day])
    second.unmount()
    localStorage.clear()
  })

  // Wrong behaviour caught: someone plans over a waiting change of the same field without being told.
  test('a waiting change of a form field is announced', async () => {
    datedRows.value = [{ id: 'd1', from: '2099-03-05', fields: ['title'], values: { title: 'Später' }, by: null, at: 0, changedSince: [] }]
    const wrapper = mountAsk()
    await ready(wrapper)
    expect(wrapper.get('[data-test="dated-waiting"]').text()).toBe('Ab Donnerstag, 5. März 2099: Titel.')
    wrapper.unmount()
  })

  // Wrong behaviour caught (E3): to change a planned price, the person had to know the day and retype every value, and
  // putting a field back to its online value left the old planned value in that day's change.
  test('"Bearbeiten" fills the day and the values, and the save replaces that day\'s change', async () => {
    const day = inDays(20)
    datedRows.value = [{ id: 'd1', from: day, fields: ['title'], values: { title: 'Später' }, by: null, at: 0, changedSince: [] }]
    const wrapper = mountAsk()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    const day_ = wrapper.get('#sheet-starts-on').element as HTMLInputElement
    expect([(wrapper.get('input[name="title"]').element as HTMLInputElement).value, day_.value, document.activeElement === day_]).toEqual(['Später', day, true])
    await wrapper.get('input[name="title"]').setValue('Alt')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    const [sent] = ops.saveEntry.mock.calls[0] as unknown as [{ fields: unknown; from?: string }]
    expect([sent.fields, sent.from]).toEqual([{ title: 'Alt' }, day])
    wrapper.unmount()
  })

  // Wrong behaviour caught (H1.6): a half-typed day stayed "not a date" after "Bearbeiten" put a day into the field, so
  // the save of that day was refused.
  test('"Bearbeiten" over a day typed and not finished saves with its day', async () => {
    const day = inDays(20)
    datedRows.value = [{ id: 'd1', from: day, fields: ['title'], values: { title: 'Später' }, by: null, at: 0, changedSince: [] }]
    const wrapper = mountAsk()
    answer({ data: {} })
    await flushPromises()
    const field = wrapper.get('#sheet-starts-on')
    Object.defineProperty(field.element, 'validity', { value: { badInput: true }, configurable: true })
    await field.trigger('keyup')
    Object.defineProperty(field.element, 'validity', { value: { badInput: false }, configurable: true })
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Das ist kein Datum.')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => s.from)).toEqual([day])
    wrapper.unmount()
  })

  // Wrong behaviour caught (H1.4): after "Bearbeiten" another day silently planned a second change, and the person
  // believed the edited one was moved.
  test('after "Bearbeiten" another day says the edited change stays', async () => {
    const day = inDays(20)
    datedRows.value = [{ id: 'd1', from: day, fields: ['title'], values: { title: 'Später' }, by: null, at: 0, changedSince: [] }]
    const wrapper = mountAsk()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    const status = () => wrapper.find('#sheet-starts-on-status')
    expect(status().exists()).toBe(false)
    await wrapper.get('#sheet-starts-on').setValue(inDays(21))
    const long = new Intl.DateTimeFormat('de', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
    expect([status().text(), status().attributes('role'), wrapper.get('#sheet-starts-on').attributes('aria-invalid')]).toEqual([`Die geplante Änderung ab ${long} bleibt bestehen. Das hier wird eine zweite Änderung.`, 'status', 'false'])
    await wrapper.get('#sheet-starts-on').setValue(day)
    expect(status().exists()).toBe(false)
    await wrapper.get('#sheet-starts-on').setValue('')
    expect(status().exists()).toBe(false)
    wrapper.unmount()
  })

  // Wrong behaviour caught (I2.4, J3): the edited change was cancelled (or went online) while the sheet was open, yet
  // the sheet still spoke of it as staying and sent its fields as if replacing it, so a value equal to the stored one was
  // planned as a change; or another person's change planned on the same day meanwhile counted as the edited one, and the
  // fields of the cancelled change were forced into it.
  test.each([
    ['cancelled, nothing else on that day', false, 'Alt'],
    ['cancelled, another change on the same day', true, 'Alt'],
    ['cancelled, another change on the same day, a value typed', true, 'Neu'],
  ] as const)('"Bearbeiten" counts only while its own change still waits (%s)', async (_case, other, typed) => {
    const day = inDays(20)
    datedRows.value = [{ id: 'd1', from: day, fields: ['title'], values: { title: 'Später' }, by: null, at: 0, changedSince: [] }]
    const wrapper = mountAsk()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    datedRows.value = other ? [{ id: 'd2', from: day, fields: ['title'], values: { title: 'Fremd' }, by: null, at: 0, changedSince: [] }] : []
    await wrapper.get('#sheet-starts-on').setValue(inDays(21))
    expect(wrapper.find('#sheet-starts-on-status').exists()).toBe(false)
    await wrapper.get('#sheet-starts-on').setValue(day)
    await wrapper.get('input[name="title"]').setValue(typed)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    const fields = ops.saveEntry.mock.calls.map((c) => (c as unknown as [{ fields: object }])[0].fields)
    // A value equal to the stored one is no change: no call, and the field says so. A typed value is the only field sent.
    if (typed === 'Alt') expect([fields, wrapper.get('#sheet-starts-on-status').text()]).toEqual([[], 'Es ist noch nichts geändert. Ändere zuerst einen Wert.'])
    else expect(fields).toEqual([{ title: 'Neu' }])
    wrapper.unmount()
  })

  // Wrong behaviour caught (E4): the sheet of a draft (an entry taken offline) said nothing of its planned changes.
  test('the sheet of a draft announces its planned changes', async () => {
    datedRows.value = [{ id: 'd1', from: '2099-03-05', fields: ['title'], values: { title: 'Später' }, by: null, at: 0, changedSince: [] }]
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: { ...stored, state: 'draft' } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: {} })
    await flushPromises()
    expect(wrapper.get('[data-test="dated-waiting"]').text()).toBe('Ab Donnerstag, 5. März 2099: Titel.')
    wrapper.unmount()
  })

  // Wrong behaviour caught (E5): under approval the button said "Zur Prüfung senden" without the day, so staff could
  // not tell the request was for a later day, or the day was dropped from the call.
  test('under approval the button names the day and the request carries it', async () => {
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: stored as never, approval: true },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    await ready(wrapper)
    const day = inDays(10)
    await wrapper.get('#sheet-starts-on').setValue(day)
    const [primary] = footer(wrapper)
    expect(primary).toMatch(/^Ab .+ zur Prüfung senden$/)
    await press(wrapper, primary!)
    await flushPromises()
    const [sent] = ops.saveEntry.mock.calls[0] as unknown as [{ from?: string; publish?: true }]
    expect([sent.from, sent.publish]).toEqual([day, undefined])
    wrapper.unmount()
  })

  // Wrong behaviour caught (E6): a day set and nothing changed (or only values the day already holds) closed the sheet
  // with "Gespeichert. Auf der Website ab …", so the person believed a change was planned that was not.
  test.each([
    ['no field changed', false],
    ['the server answers that the day already holds the values', true],
  ] as const)('a day with nothing new keeps the sheet open and says so: %s', async (_case, typed) => {
    if (typed) ops.saveEntry.mockImplementationOnce(async () => ({ rev: 4, unchanged: true }) as never)
    const wrapper = mountAsk()
    // The prefill holds the stored values of the task's fields.
    answer({ data: { title: 'Alt' } })
    await flushPromises()
    if (typed) await wrapper.get('input[name="title"]').setValue('Später')
    await wrapper.get('#sheet-starts-on').setValue(inDays(10))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(ops.saveEntry).toHaveBeenCalledTimes(typed ? 1 : 0)
    // H1.9: a status under the field, not its error: the day itself is valid.
    const status = wrapper.get('#sheet-starts-on-status')
    expect([status.text(), status.attributes('role'), wrapper.get('#sheet-starts-on').attributes('aria-invalid')]).toEqual(['Es ist noch nichts geändert. Ändere zuerst einen Wert.', 'status', 'false'])
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(document.activeElement).toBe(wrapper.get('#sheet-starts-on').element)
    wrapper.unmount()
  })

  // Wrong behaviour caught (E8): a value typed while a save with a day was on its way was lost, because the form goes
  // back to the entry when that save lands.
  test('the fields cannot be typed in while a save with a day is on its way', async () => {
    let land!: (value: unknown) => void
    ops.saveEntry.mockImplementationOnce(() => new Promise((resolve) => { land = resolve }) as never)
    const wrapper = mountAsk()
    await ready(wrapper)
    await wrapper.get('#sheet-starts-on').setValue(inDays(10))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    const fields = () => wrapper.get('[data-test="sheet-fields"]').attributes('inert')
    expect(fields()).toBeDefined()
    // H1.8: the day is inert too, and a change of it meanwhile does not end the wait.
    expect(wrapper.find('[data-test="sheet-fields"] #sheet-starts-on').exists()).toBe(true)
    await wrapper.get('#sheet-starts-on').setValue('')
    expect(fields()).toBeDefined()
    land({ rev: 4 })
    await flushPromises()
    expect(fields()).toBeUndefined()
    wrapper.unmount()
  })

  // Wrong behaviour caught (E10): with a day set, Enter in a field or Ctrl+S saved the input without its day (as an
  // unpublished change, or online now), instead of leaving the plan to the button that names the day.
  test.each([['Enter'], ['Ctrl+S']] as const)('%s with a day saves nothing and points to the button', async (how) => {
    const wrapper = mountAsk()
    await ready(wrapper)
    await wrapper.get('#sheet-starts-on').setValue(inDays(10))
    if (how === 'Enter') await wrapper.get('form').trigger('submit')
    else await wrapper.get('input[name="title"]').trigger('keydown', { key: 's', ctrlKey: true })
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('sheet-primary')
    wrapper.unmount()
  })

  // I1: a conflict answer in the sheet only merges. While the conflict was open the entry may have gone online and the
  // day may have changed, so the person presses the button that says what it does now.
  const clash = (data: Record<string, unknown> = { title: 'Fremd' }, conflicts = ['title']) =>
    ops.saveEntry.mockImplementationOnce(async () => { throw { code: 'CHANGED_SINCE', message: 'Geändert.', details: { data, rev: 5, conflicts } } })
  const answerWith = (wrapper: ReturnType<typeof mountAsk>, label: string) => wrapper.findAll('button').find((b) => b.text() === label)!.trigger('click')
  const keepMine = (wrapper: ReturnType<typeof mountAsk>) => answerWith(wrapper, 'Meine Eingaben behalten')
  type Sent = { from?: string; publish?: true; baseRev: number }
  const sent = (): Sent[] => ops.saveEntry.mock.calls.map((c) => (c as unknown as [Sent])[0])
  /** Calls of every op of the ops mock (saves, creates, whatever is added later). */
  const opCalls = () => Object.values(ops).reduce((n, op) => n + (vi.isMockFunction(op) ? op.mock.calls.length : 0), 0)
  /**
   * The answer sent nothing: `calls` op calls so far (all before the answer), a status line says the input is not saved
   * (with `extra` when the entry went online or offline meanwhile), and the focus is on that line, not on a button (J1).
   */
  const onlyMerged = (wrapper: ReturnType<typeof mountAsk>, calls: number, extra = '') => {
    const line = wrapper.get('[data-test="merged-input"]')
    expect([opCalls(), line.text(), line.attributes('role'), document.activeElement === line.element, document.activeElement?.tagName])
      .toEqual([calls, `Deine Eingaben stehen im Formular. Sie sind noch nicht gespeichert.${extra ? ` ${extra}` : ''}`, 'status', true, 'P'])
  }

  // Wrong behaviour caught (I1 a, b; E10): the answer saved again with the step or the day of the first try, so a day set
  // after the conflict was dropped (online now), a day cleared after it was still sent, or a kept day was lost.
  test.each([
    ['a day kept', 10, 10],
    ['a day set after the conflict', '', 10],
    ['a day cleared after the conflict', 10, ''],
  ] as const)('the answer saves nothing; the primary button then sends what it says (%s)', async (_case, first, then) => {
    clash()
    const wrapper = mountAsk()
    await ready(wrapper)
    if (first !== '') await wrapper.get('#sheet-starts-on').setValue(inDays(first))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    if (then !== first) await wrapper.get('#sheet-starts-on').setValue(then === '' ? '' : inDays(then))
    await keepMine(wrapper)
    await flushPromises()
    onlyMerged(wrapper, 1)
    const [primary] = footer(wrapper)
    if (then === '') expect(primary).toBe('Veröffentlichen')
    await press(wrapper, primary!)
    await flushPromises()
    const again = sent()[1]!
    expect([again.from, again.publish, again.baseRev]).toEqual(then === '' ? [undefined, true, 5] : [inDays(then), undefined, 5])
    expect(wrapper.find('[data-test="merged-input"]').exists()).toBe(false)
    wrapper.unmount()
  })

  // Wrong behaviour caught (I1 c, J1): the person saved into a draft; meanwhile someone published the entry, and the
  // answer repeated the step of the first press, which is "publish" on the now online entry: the input went online
  // unasked. Or the focus sat on Veröffentlichen, so the next Enter published, and nothing said the entry was online now.
  test.each([
    ['Speichern keeps the input off the website', 'Speichern', undefined],
    ['Veröffentlichen publishes it', 'Veröffentlichen', true],
  ] as const)('a draft published during the conflict: the answer saves nothing; %s', async (_case, button, publish) => {
    clash()
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: { ...stored, state: 'draft' } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    await ready(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.setProps({ entry: { ...stored, rev: 5, fieldRevs: { title: 5 }, data: { title: 'Fremd' } } as never })
    await keepMine(wrapper)
    await flushPromises()
    onlyMerged(wrapper, 1, 'Der Eintrag ist inzwischen online.')
    expect(footer(wrapper)).toEqual(['Veröffentlichen', 'Speichern', 'Abbrechen'])
    await press(wrapper, button)
    await flushPromises()
    const again = sent()[1]!
    expect([sent().length, again.from, again.publish, again.baseRev]).toEqual([2, undefined, publish, 5])
    wrapper.unmount()
  })

  // Wrong behaviour caught (I1 d): a restored local copy whose field someone saved meanwhile opens the conflict, and the
  // answer saved the copy at once (with a step nobody chose), or lost its day.
  test('after restoring a local copy the answer saves nothing and the day stays', async () => {
    localStorage.clear()
    const day = inDays(10)
    const first = mountAsk()
    await ready(first)
    await first.get('#sheet-starts-on').setValue(day)
    first.unmount()

    const second = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: { ...stored, rev: 5, fieldRevs: { title: 5 }, data: { title: 'Fremd' } } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: {} })
    await flushPromises()
    await answerWith(second, 'Wiederherstellen')
    await flushPromises()
    await keepMine(second)
    await flushPromises()
    onlyMerged(second, 0)
    expect((second.get('#sheet-starts-on').element as HTMLInputElement).value).toBe(day)
    second.unmount()
    localStorage.clear()
  })

  // Slice 7, item 18. Wrong behaviour caught: the copy was typed into a draft; meanwhile the entry went online and
  // someone changed the field. After the restore the conflict answer said nothing about the entry being online now.
  test('after restoring a local copy typed into a draft, the answer says the entry is online now', async () => {
    localStorage.clear()
    const first = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: { ...stored, state: 'draft' } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    await ready(first)
    await first.get('input[name="title"]').setValue('Neu')
    first.unmount()

    const second = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: menu, entry: { ...stored, rev: 5, fieldRevs: { title: 5 }, data: { title: 'Fremd' } } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: { title: 'Fremd' } })
    await flushPromises()
    await answerWith(second, 'Wiederherstellen')
    await flushPromises()
    await keepMine(second)
    await flushPromises()
    onlyMerged(second, 0, 'Der Eintrag ist inzwischen online.')
    second.unmount()
    localStorage.clear()
  })

  // Wrong behaviour caught (I1 e): "Beides behalten" saved at once with the step of the first try, as the other answer did.
  test('"Beides behalten" saves nothing; the primary button then sends the day', async () => {
    const listed = serializeSchema(defineSite({
      site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
      pages: { home: { de: '/' } },
      bricks: {
        items: collection({
          label: 'Karte', max: 50, order: 'manual', listing: { title: 'title' },
          fields: { title: f.text('Titel', { translate: false }), sides: f.list('Beilagen', { of: { name: f.text('Name', { translate: false }) } }) },
          tasks: [{ id: 'sides', label: 'Beilagen ändern', kind: 'edit', fields: ['sides'], pick: true, when: { from: 'ask' } }],
        }),
      },
    }))
    const salad = { _id: 'r1', name: 'Salat' }
    // The list as typed: the stored row and one row more.
    const ListStub = defineComponent({ props: fieldProps, emits: ['update:modelValue'], setup: (props, { emit }) => () => h('input', { name: props.path, onInput: (e: Event) => emit('update:modelValue', [salad, { _id: 'r3', name: (e.target as HTMLInputElement).value }]) }) })
    clash({ title: 'Alt', sides: [salad, { _id: 'r2', name: 'Suppe' }] }, ['sides'])
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: listed.bricks.items!, task: listed.bricks.items!.tasks![0]!, main: 'de', locales: ['de'], schema: listed, entry: { ...stored, data: { title: 'Alt', sides: [salad] } } as never },
      global: { stubs: { GinkoField: ListStub } },
      attachTo: document.body,
    })
    answer({ data: { sides: [salad] } })
    await flushPromises()
    await wrapper.get('input[name="sides"]').setValue('Knödel')
    await press(wrapper, 'Veröffentlichen')
    await flushPromises()
    await wrapper.get('#sheet-starts-on').setValue(inDays(10))
    await answerWith(wrapper, 'Beides behalten')
    await flushPromises()
    onlyMerged(wrapper, 1)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    const again = sent()[1]!
    expect([again.from, again.publish, again.baseRev]).toEqual([inDays(10), undefined, 5])
    wrapper.unmount()
  })

  // Wrong behaviour caught (I1): an answer pressed while a save is on its way merged onto a base that save is changing.
  test('the conflict answers wait while a save is on its way', async () => {
    clash()
    const wrapper = mountAsk()
    await ready(wrapper)
    await press(wrapper, 'Veröffentlichen')
    await flushPromises()
    ops.saveEntry.mockImplementationOnce(() => new Promise(() => {}))
    await press(wrapper, 'Veröffentlichen')
    await flushPromises()
    const answers = ['Meine Eingaben behalten', 'Neuen Stand übernehmen'].map((label) => wrapper.findAll('button').find((b) => b.text() === label)!)
    expect(answers.map((b) => b.attributes('disabled'))).toEqual(['', ''])
    wrapper.unmount()
  })

  // Wrong behaviour caught (E10): in the English view the day field is not shown, and a press there put the German
  // input online now instead of on its day.
  const both = serializeSchema(defineSite({
    site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
    pages: { home: { de: '/', en: '/en' } },
    bricks: {
      items: collection({
        label: 'Karte', max: 50, order: 'manual', listing: { title: 'name' },
        fields: { name: f.text('Name'), price: f.money('Preis') },
        tasks: [{ id: 'price', label: 'Preis ändern', kind: 'edit', fields: ['name', 'price'], pick: true, when: { from: 'ask' } }],
      }),
    },
  }))
  /** A sheet in German and English, the price typed (or not) and the day set in German, then the English view. */
  const inEnglish = async (price: string | undefined, day: string) => {
    const items = both.bricks.items!
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: items, task: items.tasks![0]!, main: 'de', locales: ['de', 'en'], schema: both, entry: { ...stored, data: { name: { de: 'Suppe', en: 'Soup' }, price: { amount: 900 } } } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: { name: { de: 'Suppe', en: 'Soup' }, price: { amount: 900 } } })
    await flushPromises()
    if (price !== undefined) await wrapper.get('input[name="price"]').setValue(price)
    await wrapper.get('#sheet-starts-on').setValue(day)
    await wrapper.findAll('[role="group"] button, [role="radio"]').find((b) => b.text().startsWith('Englisch'))!.trigger('click')
    await flushPromises()
    return wrapper
  }

  test('the second language view keeps the day', async () => {
    const day = inDays(10)
    const wrapper = await inEnglish('990', day)
    expect(wrapper.find('#sheet-starts-on').exists()).toBe(false)
    const [primary] = footer(wrapper)
    expect(primary).toMatch(/^Ab .+ veröffentlichen$/)
    await press(wrapper, primary!)
    await flushPromises()
    const [sent] = ops.saveEntry.mock.calls[0] as unknown as [{ from?: string; publish?: true }]
    expect([sent.from, sent.publish]).toEqual([day, undefined])
    wrapper.unmount()
  })

  // Wrong behaviour caught (H1.7): in the English view a refused day said nothing, because the day field with its message
  // shows only in German and the focus went nowhere.
  test.each([
    ['today', '990', 0, 'Der Tag muss nach heute liegen.'],
    ['nothing changed', undefined, 10, 'Es ist noch nichts geändert. Ändere zuerst einen Wert.'],
  ] as const)('a refused day in the English view goes back to German: %s', async (_case, price, days, message) => {
    const wrapper = await inEnglish(price, inDays(days))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    expect([wrapper.text().includes(message), document.activeElement?.id]).toEqual([true, 'sheet-starts-on'])
    wrapper.unmount()
  })

  // Wrong behaviour caught (E10): the earliest day came from the browser's (or UTC's) today, so shortly after midnight
  // at the site the site's today passed as a later day, and "Morgen" set the site's today.
  test('the earliest day is tomorrow in the site\'s zone, whatever the browser\'s zone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 23:30 UTC on 25 November is 00:30 on 26 November in Vienna.
    vi.setSystemTime(new Date('2026-11-25T23:30:00Z'))
    try {
      const wrapper = mountAsk()
      await ready(wrapper)
      await wrapper.get('#sheet-starts-on').setValue('2026-11-26')
      await press(wrapper, footer(wrapper)[0]!)
      await flushPromises()
      expect(ops.saveEntry).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('Der Tag muss nach heute liegen.')
      await wrapper.findAll('button').find((b) => b.text() === 'Morgen')!.trigger('click')
      expect((wrapper.get('#sheet-starts-on').element as HTMLInputElement).value).toBe('2026-11-27')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})

// Slice 3: a task that asks both days ("Aktionspreis") and a task for today only. Each test names the row of the paper's
// state table it stands for.
describe('"Gilt ab" and "Gilt bis" of a task with an end (slice 3)', () => {
  const offers = serializeSchema(defineSite({
    site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    pages: { home: { de: '/' } },
    bricks: {
      items: collection({
        label: 'Karte', max: 50, order: 'manual', listing: { title: 'title' }, timeline: { public: ['price'] },
        fields: { title: f.text('Titel', { translate: false }), price: f.money('Preis'), soldOut: f.boolean('Aus', { default: false }) },
        tasks: [
          { id: 'offer', label: 'Aktionspreis', kind: 'edit', fields: ['price'], pick: true, when: { from: 'ask', until: 'ask' } },
          { id: 'off', label: 'Heute aus', kind: 'edit', fields: [], pick: true, when: { from: '@today', until: '@today' }, set: { soldOut: true } },
          { id: 'price', label: 'Preis ändern', kind: 'edit', fields: ['price'], pick: true, when: { from: 'ask' } },
          // Slice 6: "Heute geschlossen" asks for its reason.
          { id: 'offWhy', label: 'Heute aus', kind: 'edit', fields: [], pick: true, when: { from: '@today', until: '@today', name: 'ask' }, set: { soldOut: true } },
        ],
      }),
    },
  }))
  const brick = offers.bricks.items!
  const stored = { _id: 'i1', brick: 'items', kind: 'item', order: 1, rev: 4, lifeRev: 1, fieldRevs: {}, prints: {}, data: { title: 'Suppe', price: { amount: 1290 } } }
  const mountTask = (task = 0, over: { approval?: boolean; entry?: unknown } = {}) => mount(TaskSheet, {
    props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![task]!, main: 'de', locales: ['de'], schema: offers, entry: (over.entry ?? stored) as never, ...(over.approval ? { approval: true } : {}) },
    global: { stubs: { GinkoField: FieldStub } },
    attachTo: document.body,
  })
  type Wrapper = ReturnType<typeof mountTask>
  const footer = (wrapper: Wrapper) => wrapper.get('footer').findAll('button').map((b) => b.text())
  const press = (wrapper: Wrapper, label: string) => wrapper.get('footer').findAll('button').find((b) => b.text() === label)!.trigger('click')
  const inDays = (n: number) => addDays(todayIn('Europe/Vienna'), n)
  // The Studio formats German as the site's de-AT ("4. Jän."), as the shim does.
  // A one-off day outside the current year names its year (R12); a yearly day never does.
  const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-AT', { ...o, ...(day.startsWith(String(new Date().getFullYear())) ? {} : { year: 'numeric' as const }), timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
  /** Money keeps a no-break space before the sign: compared with plain spaces. */
  const plain = (text: string) => text.replace(/\s/g, ' ')
  /** "26. Nov.": the days in the button and the hint. */
  const short = (day: string) => fmt(day, { day: 'numeric', month: 'short' })
  /** "So., 6. Dez.": the days of a notice. */
  const withDay = (day: string) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short' })
  const value = (wrapper: Wrapper, id: string) => (wrapper.get(id).element as HTMLInputElement).value
  type Sent = { fields: Record<string, unknown>; from?: string; until?: string; change?: string; publish?: true; baseRev: number }
  const sent = (): Sent[] => ops.saveEntry.mock.calls.map((c) => (c as unknown as [Sent])[0])
  const ready = async (wrapper: Wrapper, price = '9,90') => {
    answer({ data: {} })
    await flushPromises()
    await wrapper.get('input[name="price"]').setValue(price)
  }
  const waitingRow = (over: Record<string, unknown> = {}) => ({ id: 'd1', from: inDays(10), until: inDays(40), fields: ['price'], values: { price: { amount: 990 } }, normal: { price: { amount: 1290 } }, by: null, at: 0, changedSince: [], mayCancel: true, mayMove: true, ...over })
  afterEach(() => { datedRows.value = [] })

  // Row "save, days valid" and "the primary button says what is sent". Wrong behaviour caught: the second day is
  // missing, the button does not say for which days it publishes, "Speichern" (unpublished) stays beside a day and would
  // drop it, or an empty "Gilt ab" is not sent as today.
  test('both days are asked; the button names them; an empty "Gilt ab" is today', async () => {
    const wrapper = mountTask()
    await ready(wrapper)
    expect([wrapper.get('label[for="sheet-starts-on"]').text(), wrapper.get('label[for="sheet-until"]').text()]).toEqual([expect.stringContaining('Gilt ab'), expect.stringContaining('Gilt bis')])
    const [from, until] = [inDays(1), inDays(36)]
    await wrapper.get('#sheet-starts-on').setValue(from)
    await wrapper.get('#sheet-until').setValue(until)
    expect(footer(wrapper)).toEqual([`Für ${short(from)} bis ${short(until)} veröffentlichen`, 'Abbrechen'])
    await wrapper.get('#sheet-until').setValue(from)
    expect(footer(wrapper)[0]).toBe(`Für ${short(from)} veröffentlichen`)
    await wrapper.get('#sheet-until').setValue(until)
    await wrapper.get('#sheet-starts-on').setValue('')
    expect(footer(wrapper)[0]).toBe(`Bis ${short(until)} veröffentlichen`)
    await wrapper.get('#sheet-until').setValue(inDays(0))
    expect(footer(wrapper)[0]).toBe('Für heute veröffentlichen')
    await wrapper.get('#sheet-until').setValue(until)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.fields, s.from, s.until, s.publish])).toEqual([[{ price: '9,90' }, inDays(0), until, undefined]])
    wrapper.unmount()
  })

  // Wrong behaviour caught: after a pick the browser focused "Schließen", so the keyboard user had to Tab to the first
  // field (or to the button of a press that has no field).
  test.each([
    ['a task with a field: the first field', 0, 'INPUT'],
    ['a pure press task: the primary button', 1, 'sheet-primary'],
  ] as const)('a sheet opened by a pick focuses %s', async (_name, task, expected) => {
    const wrapper = mountTask(task)
    answer({ data: {} })
    await flushPromises()
    const active = document.activeElement as HTMLElement
    expect(expected === 'INPUT' ? active.tagName : active.id).toBe(expected)
    wrapper.unmount()
  })

  // Row "the person needs a yes". Wrong behaviour caught: under approval the button claims to publish.
  test('under approval the button sends both days for review', async () => {
    const wrapper = mountTask(0, { approval: true })
    await ready(wrapper)
    await wrapper.get('#sheet-starts-on').setValue(inDays(1))
    await wrapper.get('#sheet-until').setValue(inDays(36))
    expect(footer(wrapper)[0]).toBe(`Für ${short(inDays(1))} bis ${short(inDays(36))} zur Prüfung senden`)
    wrapper.unmount()
  })

  // Row "Gilt bis empty or half typed". Wrong behaviour caught: an offer without an end (or with an end before its start,
  // or half typed) is sent, so the price would change for good; or the focus stays on the button.
  test.each([
    ['empty', '', false, 'Bitte einen Tag wählen.'],
    ['half typed', '', true, 'Das ist kein Datum. Bitte wähle einen Tag oder leere das Feld.'],
    ['before "Gilt ab"', 'before', false, '„Gilt bis“ muss am oder nach „Gilt ab“ liegen.'],
  ] as const)('"Gilt bis" %s: nothing is saved, the field has the focus and says why', async (_case, until, bad, message) => {
    const wrapper = mountTask()
    await ready(wrapper)
    await wrapper.get('#sheet-starts-on').setValue(inDays(5))
    const field = wrapper.get('#sheet-until')
    await field.setValue(until === 'before' ? inDays(4) : until)
    if (bad) {
      Object.defineProperty(field.element, 'validity', { value: { badInput: true }, configurable: true })
      await field.trigger('keyup')
    }
    // Round L6: the button never names a normal publish ("Ab … veröffentlichen") while the days are not both valid.
    expect(footer(wrapper)[0]).toBe('Für bestimmte Tage veröffentlichen')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, document.activeElement?.id, wrapper.text().includes(message)]).toEqual([0, 'sheet-until', true])
    wrapper.unmount()
  })

  // Round L6. Wrong behaviour caught: with "Gilt ab" half typed the button said "Bis … veröffentlichen" (as if from
  // today), and under approval it did not say it sends for review.
  test.each([
    ['publishes', false, 'Für bestimmte Tage veröffentlichen'],
    ['needs a yes', true, 'Für bestimmte Tage zur Prüfung senden'],
  ] as const)('"Gilt ab" half typed with "Gilt bis" set (%s): the button names certain days, the press saves nothing', async (_case, approval, label) => {
    const wrapper = mountTask(0, { approval })
    await ready(wrapper)
    await wrapper.get('#sheet-until').setValue(inDays(9))
    const field = wrapper.get('#sheet-starts-on')
    Object.defineProperty(field.element, 'validity', { value: { badInput: true }, configurable: true })
    await field.trigger('keyup')
    expect(footer(wrapper)[0]).toBe(label)
    await press(wrapper, label)
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, document.activeElement?.id, wrapper.text().includes(catalog.dated.notADate)]).toEqual([0, 'sheet-starts-on', true])
    wrapper.unmount()
  })

  // Row "someone else saved the entry meanwhile" and number 5. Wrong behaviour caught: the conflict answer saved (with the
  // days of the first try), or lost a day; the button no longer names both days.
  test('a conflict answer saves nothing; both days stay and the button names them', async () => {
    ops.saveEntry.mockImplementationOnce(async () => { throw { code: 'CHANGED_SINCE', message: 'Geändert.', details: { data: { title: 'Suppe', price: { amount: 1390 } }, rev: 5, conflicts: ['price'] } } })
    const wrapper = mountTask()
    await ready(wrapper)
    const [from, until] = [inDays(1), inDays(36)]
    await wrapper.get('#sheet-starts-on').setValue(from)
    await wrapper.get('#sheet-until').setValue(until)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Meine Eingaben behalten')!.trigger('click')
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until'), footer(wrapper)[0]])
      .toEqual([1, from, until, `Für ${short(from)} bis ${short(until)} veröffentlichen`])
    expect(document.activeElement?.id).toBe('sheet-merged')
    wrapper.unmount()
  })

  // Row "restored local copy". Wrong behaviour caught: a reload brings the price back without its days, so the next
  // press changes it for good.
  test('the local copy brings both days back with the values', async () => {
    localStorage.clear()
    const [from, until] = [inDays(3), inDays(9)]
    const first = mountTask()
    await ready(first)
    await first.get('#sheet-starts-on').setValue(from)
    await first.get('#sheet-until').setValue(until)
    first.unmount()
    const second = mountTask()
    answer({ data: {} })
    await flushPromises()
    await second.findAll('button').find((b) => b.text() === 'Wiederherstellen')!.trigger('click')
    await flushPromises()
    expect([value(second, 'input[name="price"]'), value(second, '#sheet-starts-on'), value(second, '#sheet-until')]).toEqual(['9,90', from, until])
    second.unmount()
    localStorage.clear()
  })

  // Rows "save" (notices) and "the form always edits the normal value". Wrong behaviour caught: a waiting offer is not
  // shown with both days; a holding offer does not say what visitors see and what comes back; the field under a holding
  // offer pretends the website shows its value.
  test('the notices name both days, what the website shows and the normal value; the covered field has its hint', async () => {
    const until = inDays(20)
    datedRows.value = [
      waitingRow({ id: 'd1', from: inDays(10), until: inDays(40) }),
      waitingRow({ id: 'd2', from: inDays(0), until, holds: true, values: { price: { amount: 990 } } }),
    ]
    const wrapper = mountTask()
    await ready(wrapper, '12,90')
    expect(wrapper.findAll('[data-test="dated-waiting"]').map((n) => plain(n.text()))).toEqual([
      `Von ${withDay(inDays(10))} bis ${withDay(inDays(40))}: Preis € 9,90`,
      `Bis ${withDay(until)} zeigt die Website: Preis € 9,90 (sonst € 12,90)`,
    ])
    expect(plain(wrapper.get('[data-test="covered-hint"]').text())).toBe(`Die Website zeigt bis ${short(until)} € 9,90.`)
    wrapper.unmount()
  })

  // Rows "overlap with another exception" and "a change without an end inside". Wrong behaviour caught: two offers on the
  // same days with no word which one the website shows; a new normal price inside an offer seems to start on its day.
  test('an overlap says which offer the website shows; a normal change inside an offer says it waits for the end', async () => {
    datedRows.value = [
      waitingRow({ id: 'd1', from: inDays(10), until: inDays(40) }),
      waitingRow({ id: 'd2', from: inDays(20), until: inDays(50), values: { price: { amount: 790 } } }),
      { id: 'd3', from: inDays(30), fields: ['price'], values: { price: { amount: 1390 } }, by: null, at: 0, changedSince: [], mayCancel: true, mayMove: true },
    ]
    const wrapper = mountTask()
    await ready(wrapper)
    expect(wrapper.get('[data-test="dated-overlap"]').text()).toBe(`Von ${short(inDays(20))} bis ${short(inDays(40))} gelten beide. Die Website zeigt die Änderung ab ${short(inDays(20)).replace(/\.?$/, '.')}`)
    expect(wrapper.get('[data-test="dated-after-end"]').text()).toBe('Gilt, sobald die befristete Änderung endet')
    wrapper.unmount()
  })

  // Row "Bearbeiten then other days", holds, and decision 4. Wrong behaviour caught: the start of a holding offer can be
  // changed, or the save makes a second offer instead of changing this one.
  test('"Bearbeiten" on a holding offer fixes "Gilt ab" as text and saves into the same offer', async () => {
    datedRows.value = [waitingRow({ id: 'd2', from: inDays(0), until: inDays(20), holds: true })]
    const wrapper = mountTask()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    expect([wrapper.find('#sheet-starts-on').exists(), wrapper.get('[data-test="fixed-from"]').text(), value(wrapper, '#sheet-until'), value(wrapper, 'input[name="price"]')])
      .toEqual([false, expect.stringContaining('Gilt ab'), inDays(20), expect.anything()])
    // Round L12: the fixed day is read as one group named "Gilt ab".
    const fixed = wrapper.get('[data-test="fixed-from"]')
    expect([fixed.attributes('role'), document.getElementById(fixed.attributes('aria-labelledby')!)?.textContent]).toEqual(['group', 'Gilt ab'])
    await wrapper.get('#sheet-until').setValue(inDays(30))
    await wrapper.get('input[name="price"]').setValue('9,50')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.change])).toEqual([[inDays(0), inDays(30), 'd2']])
    wrapper.unmount()
  })

  // Row "Bearbeiten" on a waiting offer. Wrong behaviour caught: "Bearbeiten" fills one day only, so the save makes a
  // change without an end.
  test('"Bearbeiten" on a waiting offer fills both days and the values', async () => {
    datedRows.value = [waitingRow()]
    const wrapper = mountTask()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    expect([value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until')]).toEqual([inDays(10), inDays(40)])
    wrapper.unmount()
  })

  // Round L7. Wrong behaviour caught: a new end for a waiting offer said "Das hier wird eine zweite Änderung" and sent a
  // second offer of the same start (refused by the server), instead of changing the offer being edited.
  test('"Bearbeiten" on a waiting offer, only the end changed: the save edits that offer, with no second-change line', async () => {
    datedRows.value = [waitingRow()]
    const wrapper = mountTask()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    await wrapper.get('#sheet-until').setValue(inDays(50))
    expect(wrapper.find('#sheet-starts-on-status').exists()).toBe(false)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.change, s.fields])).toEqual([[inDays(10), inDays(50), 'd1', { price: { amount: 990 } }]])
    wrapper.unmount()
  })

  // Round L7. Wrong behaviour caught: "Gilt ab" emptied (today) after "Bearbeiten" planned a second offer silently, as
  // the line only counted a day typed in the field.
  test('"Bearbeiten" on a waiting offer, "Gilt ab" emptied: the line says the edited offer stays; the save is a new offer', async () => {
    datedRows.value = [waitingRow()]
    const wrapper = mountTask()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    await wrapper.get('#sheet-starts-on').setValue('')
    expect(wrapper.get('#sheet-starts-on-status').text()).toBe(`Die geplante Änderung ab ${fmt(inDays(10), { weekday: 'long', day: 'numeric', month: 'long' })} bleibt bestehen. Das hier wird eine zweite Änderung.`)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.change])).toEqual([[inDays(0), inDays(40), undefined]])
    wrapper.unmount()
  })

  // Round L9 and L13. Wrong behaviour caught: an end before today for a holding offer went to the server, which refused
  // it after the press; an end of today said "Für heute veröffentlichen" for an offer that started days ago.
  test('"Bearbeiten" on a holding offer: an end before today is refused at the field; an end of today says "Bis heute"', async () => {
    datedRows.value = [waitingRow({ id: 'd2', from: inDays(-3), until: inDays(20), holds: true })]
    const wrapper = mountTask()
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    await wrapper.get('#sheet-until').setValue(inDays(-1))
    expect(footer(wrapper)[0]).toBe('Für bestimmte Tage veröffentlichen')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, document.activeElement?.id, wrapper.text().includes('Der Tag darf nicht vor heute liegen.')]).toEqual([0, 'sheet-until', true])
    await wrapper.get('#sheet-until').setValue(inDays(0))
    expect(footer(wrapper)[0]).toBe('Bis heute veröffentlichen')
    wrapper.unmount()
  })

  // Row "second language shown". Wrong behaviour caught: the day fields show in the English view (where they are not
  // saved), or a save from there drops them.
  test('the second language view hides both day fields and the save keeps them', async () => {
    const both = serializeSchema(defineSite({
      site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
      pages: { home: { de: '/', en: '/en' } },
      bricks: { items: collection({ label: 'Karte', max: 50, order: 'manual', listing: { title: 'name' }, fields: { name: f.text('Name'), price: f.money('Preis') }, tasks: [{ id: 'offer', label: 'Aktionspreis', kind: 'edit', fields: ['name', 'price'], pick: true, when: { from: 'ask', until: 'ask' } }] }) },
    }))
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: both.bricks.items!, task: both.bricks.items!.tasks![0]!, main: 'de', locales: ['de', 'en'], schema: both, entry: { ...stored, data: { name: { de: 'Suppe', en: 'Soup' }, price: { amount: 900 } } } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: { name: { de: 'Suppe', en: 'Soup' }, price: { amount: 900 } } })
    await flushPromises()
    await wrapper.get('input[name="price"]').setValue('990')
    await wrapper.get('#sheet-starts-on').setValue(inDays(2))
    await wrapper.get('#sheet-until').setValue(inDays(9))
    await wrapper.findAll('[role="group"] button, [role="radio"]').find((b) => b.text().startsWith('Englisch'))!.trigger('click')
    await flushPromises()
    expect([wrapper.find('#sheet-starts-on').exists(), wrapper.find('#sheet-until').exists()]).toEqual([false, false])
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until])).toEqual([[inDays(2), inDays(9)]])
    wrapper.unmount()
  })

  // "Task with '@today' and set only" and decision 2. Wrong behaviour caught: a today-only task shows fields or a day, or
  // goes online with the pick alone, without a press on a labelled button.
  test('a today-only task shows the entry, one sentence and one button, and sends today with no field', async () => {
    const wrapper = mountTask(1)
    answer({ data: {} })
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    expect([wrapper.text().includes('Suppe'), wrapper.get('[data-test="today-only"]').text(), wrapper.findAll('[data-test="sheet-fields"] input').length, wrapper.find('#sheet-starts-on').exists()])
      .toEqual([true, catalog.dated.todayOnly, 0, false])
    expect(footer(wrapper)).toEqual(['Für heute veröffentlichen', 'Abbrechen'])
    // Round Q-17: a task without fields names no value ("Aus: ja"): the sheet's title says it.
    expect(wrapper.get('[data-test="today-values"]').text()).toBe('Nur heute.')
    expect(wrapper.text()).not.toContain(': ja')
    await press(wrapper, 'Für heute veröffentlichen')
    await flushPromises()
    expect(sent().map((s) => [s.fields, s.from, s.until])).toEqual([[{}, inDays(0), inDays(0)]])
    wrapper.unmount()
  })

  // Round L8. Wrong behaviour caught: a press that changed nothing (the dish is off today already) kept the sheet open
  // with no word why: the "nothing changed" sentence sat under a day field the sheet does not show.
  test('a today-only press that changes nothing says so by the button and keeps the sheet open', async () => {
    ops.saveEntry.mockResolvedValueOnce({ rev: 4, unchanged: true } as never)
    const wrapper = mountTask(1)
    answer({ data: {} })
    await flushPromises()
    await press(wrapper, 'Für heute veröffentlichen')
    await flushPromises()
    const line = wrapper.get('#sheet-unchanged')
    expect([line.text(), line.attributes('role'), wrapper.get('#sheet-primary').attributes('aria-describedby'), document.activeElement?.id, wrapper.emitted('close')])
      .toEqual([catalog.dated.nothingChanged, 'status', 'sheet-unchanged', 'sheet-primary', undefined])
    wrapper.unmount()
  })

  // Slice 6 Part B, "the sheet of closedToday" and finding (d). Wrong behaviour caught: a today-only task that asks a name
  // shows no line for it (the reason is lost), the line has the label of a season's name, Enter in it sends the press,
  // or the name goes untrimmed.
  test('a today-only task with name: ask shows one optional reason line; Enter does not send; the button sends the trimmed name', async () => {
    const wrapper = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    expect([wrapper.get('[data-test="today-only"]').text(), wrapper.get('label[for="sheet-name"]').text(), wrapper.text().includes(catalog.dated.nameHint), wrapper.find('#sheet-starts-on').exists()])
      .toEqual([catalog.dated.todayOnly, 'Grund (optional)', false, false])
    await wrapper.get('#sheet-name').setValue('  Krankheit ')
    await wrapper.get('#sheet-name').trigger('keydown', { key: 'Enter' })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(ops.saveEntry).not.toHaveBeenCalled()
    expect(footer(wrapper)).toEqual(['Für heute veröffentlichen', 'Abbrechen'])
    await press(wrapper, 'Für heute veröffentlichen')
    await flushPromises()
    expect(sent().map((s) => [s.fields, s.from, s.until, (s as { name?: unknown }).name])).toEqual([[{}, inDays(0), inDays(0), { de: 'Krankheit' }]])
    wrapper.unmount()
  })

  // Slice 6 Part C, the keyboard of the same sheet. Wrong behaviour caught: Escape in the reason line sent the press,
  // dropped a typed reason without asking, or reached the browser as a close request instead of closing the sheet.
  test('Escape in the reason line of a today-only task sends nothing: it closes an untouched sheet, and asks first about a typed reason', async () => {
    const untouched = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    const first = escape(untouched.get('#sheet-name').element)
    await flushPromises()
    expect([first.defaultPrevented, untouched.emitted('close')?.length]).toEqual([true, 1])
    untouched.unmount()

    const typed = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    await typed.get('#sheet-name').setValue('Krankheit')
    const key = escape(typed.get('#sheet-name').element)
    await flushPromises()
    expect([key.defaultPrevented, typed.text().includes('Änderungen verwerfen?'), typed.emitted('close')]).toEqual([true, true, undefined])
    await press(typed, 'Verwerfen')
    expect([typed.emitted('close')?.length, ops.saveEntry.mock.calls.length]).toEqual([1, 0])
    typed.unmount()
  })

  // Keep: a task that asks one day still has one day field and its labels (as built).
  test('a task that asks one day keeps one day field', async () => {
    const wrapper = mountTask(2)
    await ready(wrapper)
    expect([wrapper.find('#sheet-starts-on').exists(), wrapper.find('#sheet-until').exists()]).toEqual([true, false])
    wrapper.unmount()
  })
})

describe('"Jedes Jahr wiederholen" and "Name" of a task that asks for them (slice 4)', () => {
  const seasons = serializeSchema(defineSite({
    site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    pages: { home: { de: '/' } },
    bricks: {
      items: collection({
        label: 'Karte', max: 50, order: 'manual', listing: { title: 'title' }, timeline: { public: ['price'] },
        fields: { title: f.text('Titel', { translate: false }), price: f.money('Preis'), onMenu: f.boolean('Auf der Karte') },
        tasks: [
          { id: 'season', label: 'Saisonpreis', kind: 'edit', fields: ['price'], pick: true, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } },
          { id: 'named', label: 'Betriebsurlaub', kind: 'edit', fields: ['price'], pick: true, when: { from: 'ask', until: 'ask', name: 'ask' } },
          { id: 'offer', label: 'Aktionspreis', kind: 'edit', fields: ['price'], pick: true, when: { from: 'ask', until: 'ask' } },
          // The demo's "Saisongericht": no field to type, its fixed value is the change.
          { id: 'dish', label: 'Saisongericht', kind: 'edit', fields: [], set: { onMenu: true }, pick: true, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } },
        ],
      }),
    },
  }))
  const brick = seasons.bricks.items!
  const stored = { _id: 'i1', brick: 'items', kind: 'item', order: 1, rev: 4, lifeRev: 1, fieldRevs: {}, prints: {}, data: { title: 'Suppe', price: { amount: 1290 } } }
  const mountTask = (task = 0, over: { approval?: boolean } = {}) => mount(TaskSheet, {
    props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![task]!, main: 'de', locales: ['de'], schema: seasons, entry: stored as never, ...(over.approval ? { approval: true } : {}) },
    global: { stubs: { GinkoField: FieldStub } },
    attachTo: document.body,
  })
  type Wrapper = ReturnType<typeof mountTask>
  const footer = (wrapper: Wrapper) => wrapper.get('footer').findAll('button').map((b) => b.text())
  const press = (wrapper: Wrapper, label: string) => wrapper.get('footer').findAll('button').find((b) => b.text() === label)!.trigger('click')
  const inDays = (n: number) => addDays(todayIn('Europe/Vienna'), n)
  const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-AT', { ...o, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
  const short = (day: string) => fmt(day, { day: 'numeric', month: 'short' })
  const value = (wrapper: Wrapper, id: string) => (wrapper.get(id).element as HTMLInputElement).value
  const checked = (wrapper: Wrapper) => wrapper.get('#sheet-yearly').attributes('aria-checked')
  type Sent = { fields: Record<string, unknown>; from?: string; until?: string; yearly?: true; name?: string | Record<string, string>; change?: string }
  const sent = (): Sent[] => ops.saveEntry.mock.calls.map((c) => (c as unknown as [Sent])[0])
  const ready = async (wrapper: Wrapper, price = '9,90') => {
    answer({ data: {} })
    await flushPromises()
    await wrapper.get('input[name="price"]').setValue(price)
  }
  /** Both days, the switch on, and a name. */
  const typeSeason = async (wrapper: Wrapper, from: string, until: string, name = 'Sommer') => {
    await wrapper.get('#sheet-starts-on').setValue(from)
    await wrapper.get('#sheet-until').setValue(until)
    await wrapper.get('#sheet-yearly').trigger('click')
    await wrapper.get('#sheet-name').setValue(name)
  }
  const row = (over: Record<string, unknown> = {}) => ({ id: 'd1', from: inDays(10), until: inDays(40), yearly: true, name: 'Sommer', fields: ['price'], values: { price: { amount: 990 } }, normal: { price: { amount: 1290 } }, by: null, at: 0, changedSince: [], mayCancel: true, mayMove: true, ...over })
  afterEach(() => { datedRows.value = [] })

  // Paper, the Studio: the switch and the name sit under "Gilt bis", in that order. Wrong behaviour caught: a task shows a
  // key it does not ask for (the server refuses it), the order differs, or the labels and the hint are missing.
  test('the switch and the name sit under "Gilt bis", in that order; a task shows only the keys it asks for', async () => {
    const wrapper = mountTask(0)
    await ready(wrapper)
    const ids = [...wrapper.element.querySelectorAll('#sheet-until, #sheet-yearly, #sheet-name')].map((e) => e.id)
    expect(ids).toEqual(['sheet-until', 'sheet-yearly', 'sheet-name'])
    expect([wrapper.get('#sheet-yearly').attributes('role'), checked(wrapper), wrapper.text().includes('Jedes Jahr wiederholen'), wrapper.get('label[for="sheet-name"]').text(), wrapper.text().includes('Zum Beispiel: Sommer')])
      .toEqual(['switch', 'false', true, 'Name (optional)', true])
    wrapper.unmount()
    const named = mountTask(1)
    await ready(named)
    expect([named.find('#sheet-yearly').exists(), named.find('#sheet-name').exists()]).toEqual([false, true])
    named.unmount()
    const offer = mountTask(2)
    await ready(offer)
    expect([offer.find('#sheet-yearly').exists(), offer.find('#sheet-name').exists()]).toEqual([false, false])
    offer.unmount()
  })

  // Wrong behaviour caught: after "Zurückziehen" the stored values came back but the days, the switch and the name of the
  // withdrawn request stayed, so the next Speichern made a dated change nobody asked for.
  test('after the open request goes away the days, the switch and the name go back to what they were', async () => {
    const [from, until] = [inDays(10), inDays(60)]
    ownProposal.value = { task: 'items.season', status: 'open', fits: true, proposal: 'p1', fields: { price: { amount: 990 } }, from, until, yearly: true, name: 'Sommer', createdAt: 0 }
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick, task: brick.tasks![0]!, main: 'de', locales: ['de'], schema: seasons, entry: stored as never },
      global: { stubs: { GinkoField: FieldStub, ProposalWithdraw: true } },
      attachTo: document.body,
    })
    answer({ data: {} })
    await flushPromises()
    expect([value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until'), checked(wrapper), value(wrapper, '#sheet-name')]).toEqual([from, until, 'true', 'Sommer'])
    ownProposal.value = null
    await flushPromises()
    expect([value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until'), checked(wrapper), value(wrapper, '#sheet-name')]).toEqual(['', '', 'false', ''])
    wrapper.unmount()
  })

  // Row "save, yearly on, days ahead" and "the primary button says what is sent". Wrong behaviour caught: the button names
  // a year (a season holds every year), or claims a one-off change; the save drops yearly or sends the name untrimmed.
  test.each([
    ['publishes', false, 'veröffentlichen'],
    ['needs a yes', true, 'zur Prüfung senden'],
  ] as const)('yearly on (%s): the button names the days without a year; the save sends yearly and the trimmed name', async (_case, approval, verb) => {
    const wrapper = mountTask(0, { approval })
    await ready(wrapper)
    const [from, until] = [inDays(10), inDays(60)]
    await typeSeason(wrapper, from, until, '  Sommer ')
    expect(footer(wrapper)[0]).toBe(`Jedes Jahr ${short(from)} bis ${short(until)} ${verb}`)
    // Round N8: one day is named once.
    await wrapper.get('#sheet-until').setValue(from)
    expect(footer(wrapper)[0]).toBe(`Jedes Jahr am ${short(from)} ${verb}`)
    await wrapper.get('#sheet-until').setValue(until)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.yearly, s.name])).toEqual([[from, until, true, { de: 'Sommer' }]])
    wrapper.unmount()
  })

  // Row "save, yearly on, today inside the days (from in the past)" and decision 3. Wrong behaviour caught: with the
  // switch on, a "Gilt ab" in the past is refused (the owner would wait a year or type wrong days); with it off, it passes.
  test('yearly on: "Gilt ab" may lie in the past, with its hint; switched off, the past is refused as before', async () => {
    const wrapper = mountTask(0)
    await ready(wrapper)
    await typeSeason(wrapper, inDays(-20), inDays(20))
    expect(wrapper.text()).toContain('Gilt jedes Jahr an diesen Tagen.')
    await wrapper.get('#sheet-yearly').trigger('click')
    expect(footer(wrapper)[0]).toBe('Für bestimmte Tage veröffentlichen')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, document.activeElement?.id]).toEqual([0, 'sheet-starts-on'])
    await wrapper.get('#sheet-yearly').trigger('click')
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.yearly])).toEqual([[inDays(-20), inDays(20), true]])
    wrapper.unmount()
  })

  // Rows "switch on, days one year or longer" and "name longer than 60", and the server's limit of a year back. Wrong
  // behaviour caught: the save goes to the server and fails after the press, or the focus stays on the button, or the
  // sentence sits elsewhere than under the field it is about.
  test.each([
    ['one year or longer', 1, 366, 'Sommer', 'sheet-until', catalog.dated.yearlyTooLong],
    ['"Gilt ab" more than a year back', -400, 20, 'Sommer', 'sheet-starts-on', catalog.dated.startsTooFarBack],
    ['a name longer than 60', 1, 30, 'x'.repeat(61), 'sheet-name', catalog.dated.nameTooLong.replace('{max}', '60')],
    // Round O4: a pasted right-to-left override would turn the notice around.
    ['a name with a right-to-left override', 1, 30, 'Winter\u202eevil', 'sheet-name', catalog.dated.nameControl],
    // Round N2: on a day in late 2027, so 29 February 2028 lies inside the year ahead.
    ['29 February alone', '2028-02-29', '2028-02-29', 'Schalttag', 'sheet-until', catalog.dated.yearlyLeapDay],
  ] as const)('%s: nothing is saved; the field has the focus and says why', async (_case, from, until, name, focus, message) => {
    if (typeof from === 'string') {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2027-11-25T10:00:00Z'))
    }
    try {
      const day = (d: number | string) => typeof d === 'string' ? d : inDays(d)
      const wrapper = mountTask(0)
      await ready(wrapper)
      await typeSeason(wrapper, day(from), day(until), name)
      await press(wrapper, footer(wrapper)[0]!)
      await flushPromises()
      const described = document.getElementById(focus)?.getAttribute('aria-describedby') ?? ''
      expect([ops.saveEntry.mock.calls.length, document.activeElement?.id, described.split(' ').some((id) => document.getElementById(id)?.textContent?.includes(message))]).toEqual([0, focus, true])
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  // Row "someone else saved meanwhile" and browser test 5. Wrong behaviour caught: the conflict answer saved, or lost the
  // switch or the name.
  test('a conflict answer saves nothing; the days, the switch and the name stay', async () => {
    ops.saveEntry.mockImplementationOnce(async () => { throw { code: 'CHANGED_SINCE', message: 'Geändert.', details: { data: { title: 'Suppe', price: { amount: 1390 } }, rev: 5, conflicts: ['price'] } } })
    const wrapper = mountTask(0)
    await ready(wrapper)
    const [from, until] = [inDays(10), inDays(60)]
    await typeSeason(wrapper, from, until)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Meine Eingaben behalten')!.trigger('click')
    await flushPromises()
    expect([ops.saveEntry.mock.calls.length, value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until'), checked(wrapper), value(wrapper, '#sheet-name')]).toEqual([1, from, until, 'true', 'Sommer'])
    wrapper.unmount()
  })

  // Row "restored local copy". Wrong behaviour caught: a reload brings the days back without the switch or the name, so
  // the next press makes a one-off change.
  test('the local copy brings the switch and the name back with the days', async () => {
    localStorage.clear()
    const [from, until] = [inDays(10), inDays(60)]
    const first = mountTask(0)
    await ready(first)
    await typeSeason(first, from, until)
    first.unmount()
    const second = mountTask(0)
    answer({ data: {} })
    await flushPromises()
    await second.findAll('button').find((b) => b.text() === 'Wiederherstellen')!.trigger('click')
    await flushPromises()
    expect([value(second, '#sheet-starts-on'), value(second, '#sheet-until'), checked(second), value(second, '#sheet-name')]).toEqual([from, until, 'true', 'Sommer'])
    second.unmount()
    localStorage.clear()
  })

  // Round N4: one "typed" flag (a changed field, a typed day, the switch, the name). Wrong behaviour caught: the input of
  // a sheet without fields to change ("Saisongericht") is lost on a reload, or closing drops it without asking first.
  test('days, the switch and the name alone are input: the local copy brings them back', async () => {
    localStorage.clear()
    const [from, until] = [inDays(10), inDays(60)]
    const first = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    await typeSeason(first, from, until)
    first.unmount()
    const second = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    await second.findAll('button').find((b) => b.text() === 'Wiederherstellen')!.trigger('click')
    await flushPromises()
    expect([value(second, '#sheet-starts-on'), value(second, '#sheet-until'), checked(second), value(second, '#sheet-name')]).toEqual([from, until, 'true', 'Sommer'])
    second.unmount()
    localStorage.clear()
  })
  test.each([
    ['only a day typed', true, [true, 0]],
    ['nothing typed', false, [false, 1]],
  ] as const)('closing with %s: "Änderungen verwerfen?" only for input', async (_, typeDay, expected) => {
    const wrapper = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    if (typeDay) await wrapper.get('#sheet-until').setValue(inDays(20))
    await wrapper.get('button[aria-label="Schließen"]').trigger('click')
    await flushPromises()
    expect([wrapper.text().includes('Änderungen verwerfen?'), wrapper.emitted('close')?.length ?? 0]).toEqual(expected)
    wrapper.unmount()
    localStorage.clear()
  })

  // Row "same start again", holds. Wrong behaviour caught: the switch of a holding season can be switched off (the paper
  // keeps it: no "only this year"), with no word why; or the save sends a one-off change.
  // Round O6: the sentence names where the change can be cancelled, by the label the navigation shows (the sheet has no
  // "Änderung aufheben").
  const LOCKED = 'Diese Änderung gilt gerade und kommt jedes Jahr wieder. Das lässt sich jetzt nicht ausschalten; aufheben kannst du sie unter „Inhalte“.'
  test('"Bearbeiten" on a holding season: the switch stays on, a sentence says why; the save keeps yearly', async () => {
    datedRows.value = [row({ id: 'd2', from: inDays(-5), until: inDays(20), holds: true })]
    const wrapper = mountTask(0)
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    expect([checked(wrapper), wrapper.get('#sheet-yearly').attributes('disabled') !== undefined, wrapper.text().includes(LOCKED), value(wrapper, '#sheet-name')]).toEqual(['true', true, true, 'Sommer'])
    await wrapper.get('#sheet-until').setValue(inDays(30))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.yearly, s.name, s.change])).toEqual([[inDays(-5), inDays(30), true, { de: 'Sommer' }, 'd2']])
    wrapper.unmount()
  })

  // Row "same start again", waits. Wrong behaviour caught: "Bearbeiten" fills the days but not the switch or the name.
  test('"Bearbeiten" on a waiting season fills the days, the switch and the name', async () => {
    datedRows.value = [row()]
    const wrapper = mountTask(0)
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    expect([value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until'), checked(wrapper), value(wrapper, '#sheet-name')]).toEqual([inDays(10), inDays(40), 'true', 'Sommer'])
    wrapper.unmount()
  })

  // Round N1, the sheet's half. Wrong behaviour caught: a sheet whose task cannot make a season offers "Bearbeiten" on one
  // (the server refuses the save); or the switch of a holding one-off change can be switched on (the server refuses that
  // too: `yearly` does not change while a row holds).
  test('no "Bearbeiten" on a season through a task without yearly; the switch of a holding one-off change is disabled', async () => {
    datedRows.value = [row()]
    const offer = mountTask(2)
    answer({ data: {} })
    await flushPromises()
    expect(offer.findAll('button').some((b) => b.text() === 'Bearbeiten')).toBe(false)
    offer.unmount()
    datedRows.value = [row({ id: 'd2', from: inDays(-5), until: inDays(20), holds: true, yearly: undefined, name: undefined })]
    const season = mountTask(0)
    answer({ data: {} })
    await flushPromises()
    await season.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    // The lead's N1 follow-up: a sentence says why the switch cannot be turned on now.
    expect([checked(season), season.get('#sheet-yearly').attributes('disabled') !== undefined, season.text().includes(catalog.dated.yearlyOnWhileHolding)]).toEqual(['false', true, true])
    season.unmount()
  })

  // A task whose change is only its fixed values (`set`, the demo's "Saisongericht"), found by the browser test. Wrong
  // behaviour caught: with no field to change the sheet says "Es ist noch nichts geändert" and never saves the days.
  test('a task with only fixed values saves its days: one save, no "nothing changed"', async () => {
    const wrapper = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    await typeSeason(wrapper, inDays(10), inDays(40))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect([wrapper.text().includes(catalog.dated.nothingChanged), sent().map((s) => [s.fields, s.from, s.until, s.yearly, s.name])])
      .toEqual([false, [[{}, inDays(10), inDays(40), true, { de: 'Sommer' }]]])
    wrapper.unmount()
  })

  // Round Q-17, Q-18. Wrong behaviour caught: a task that only fixes values asks for a "Name" with a season's hint
  // ("Sommer") instead of a short reason, or its list of changes repeats the task's own value ("Auf der Karte: ja") that
  // the sheet's title says already; a change with other values loses them.
  test('a task with only fixed values: a reason line with its hint; its own changes by name and days only', async () => {
    datedRows.value = [
      row({ id: 'd1', yearly: false, name: 'Winterkarte', fields: ['onMenu'], values: { onMenu: true }, normal: { onMenu: false } }),
      row({ id: 'd2', from: inDays(50), until: inDays(60), yearly: false, name: 'Pause', fields: ['onMenu'], values: { onMenu: false }, normal: { onMenu: true } }),
    ]
    const wrapper = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    const withDay = (day: string) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short', ...(day.startsWith(String(new Date().getFullYear())) ? {} : { year: 'numeric' as const }) })
    expect([wrapper.get('label[for="sheet-name"]').text(), wrapper.text().includes('Kurz, zum Beispiel: Urlaub.'), wrapper.text().includes('Zum Beispiel: Sommer')])
      .toEqual(['Grund (optional)', true, false])
    expect(wrapper.findAll('[data-test="dated-waiting"]').map((n) => n.text())).toEqual([
      `Winterkarte: von ${withDay(inDays(10))} bis ${withDay(inDays(40))}`,
      `Pause: von ${withDay(inDays(50))} bis ${withDay(inDays(60))}: Auf der Karte: nein`,
    ])
    wrapper.unmount()
  })

  // Round O1(b). Wrong behaviour caught: a season on a dish that is on the menu anyway (no stored `onMenu`, the field's
  // default is true) is planned without a word, though it changes nothing on the website; or the hint shows for a dish
  // that is off the menu, or reads a missing value without the default; or it blocks the press.
  test.each<[string, Record<string, unknown>, boolean, boolean]>([
    ['no stored value, default true', {}, true, true],
    ['stored off', { onMenu: false }, true, false],
    ['stored on', { onMenu: true }, false, true],
    ['no stored value, no default', {}, false, false],
  ])('a task with only fixed values, %s: the "already holds" hint shows when every fixed value holds', async (_case, data, withDefault, hint) => {
    const fields = { ...brick.fields, onMenu: { ...brick.fields.onMenu!, ...(withDefault ? { default: true } : {}) } }
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: { ...brick, fields }, task: brick.tasks![3]!, main: 'de', locales: ['de'], schema: seasons, entry: { ...stored, data: { ...stored.data, ...data } } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: {} })
    await flushPromises()
    const text = 'Das gilt für diesen Eintrag schon jetzt. Auf der Website ändert sich dadurch nichts, solange das so bleibt.'
    expect(wrapper.text().includes(text)).toBe(hint)
    await typeSeason(wrapper, inDays(10), inDays(40))
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.fields, s.from, s.until])).toEqual([[{}, inDays(10), inDays(40)]])
    wrapper.unmount()
  })

  // Round O5. The input of a dated sheet holds days, which a save of the form alone does not send. Wrong behaviour
  // caught: the removed entry's sheet offers "Wiederherstellen und speichern" that saves nothing (or sends the values
  // without their days), or bare "Veröffentlichen" and "Speichern" that do nothing; or a restore loses the typed days.
  test.each([['a task with only fixed values', 3], ['a season price', 0]] as const)('%s, entry removed while the days are typed: only "Wiederherstellen" and "Verwerfen"; a restore saves nothing and keeps the days', async (_case, task) => {
    localStorage.clear()
    const wrapper = mountTask(task)
    await (task === 0 ? ready(wrapper) : (answer({ data: {} }), flushPromises()))
    await typeSeason(wrapper, inDays(10), inDays(40))
    await wrapper.setProps({ removed: true, mayRestore: true })
    await flushPromises()
    const buttons = () => wrapper.findAll('button').map((b) => b.text()).filter(Boolean)
    expect(buttons()).toEqual([catalog.entry.gone.restore, catalog.entry.gone.discard, catalog.entry.cancel])
    await wrapper.findAll('button').find((b) => b.text() === catalog.entry.gone.restore)!.trigger('click')
    await flushPromises()
    expect([ops.restoreEntry.mock.calls.map((c) => (c as unknown[])[3]), ops.saveEntry.mock.calls.length]).toEqual([[catalog.entry.gone.restoredNotSaved], 0])
    await wrapper.setProps({ removed: false })
    await flushPromises()
    expect([value(wrapper, '#sheet-starts-on'), value(wrapper, '#sheet-until'), checked(wrapper), footer(wrapper)[0]]).toEqual([inDays(10), inDays(40), 'true', `Jedes Jahr ${short(inDays(10))} bis ${short(inDays(40))} veröffentlichen`])
    wrapper.unmount()
  })

  // Round O5, the Keep. Wrong behaviour caught: the restore-only mode reaches a sheet without days, whose banner
  // button then restores without saving the typed value.
  test('a sheet without days, entry removed: "Wiederherstellen und speichern" restores and saves the input', async () => {
    localStorage.clear()
    const task = { id: 'price', label: 'Preis ändern', kind: 'edit' as const, fields: ['price'], pick: true }
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: { ...brick, tasks: [task] }, task, main: 'de', locales: ['de'], schema: seasons, entry: stored as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    await ready(wrapper)
    await wrapper.setProps({ removed: true, mayRestore: true })
    await flushPromises()
    // Convex shows the restored entry before the restore resolves (useEntryForm.restoreAndSave).
    ops.restoreEntry.mockImplementationOnce(async () => { await wrapper.setProps({ removed: false }); return true })
    await wrapper.findAll('button').find((b) => b.text() === catalog.entry.gone.restoreAndSave)!.trigger('click')
    await flushPromises()
    expect([ops.restoreEntry.mock.calls.length, sent().map((s) => s.fields)]).toEqual([1, [{ price: '9,90' }]])
    wrapper.unmount()
  })

  // Round N3. A task's notices are about the fields it shows and the ones it sets. Wrong behaviour caught: the
  // "Saisongericht" sheet hides its own holding season (it shows no field), so nobody sees it and a second one is planned.
  test('a task with only fixed values shows its holding season; "Bearbeiten" fills the days, the switch and the name', async () => {
    datedRows.value = [row({ id: 'd2', from: inDays(-5), until: inDays(20), holds: true, fields: ['onMenu'], values: { onMenu: true }, normal: { onMenu: false } })]
    const wrapper = mountTask(3)
    answer({ data: {} })
    await flushPromises()
    expect(['Sommer', 'Kommt jedes Jahr wieder'].map((part) => wrapper.text().includes(part))).toEqual([true, true])
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    // A holding season keeps its start: "Gilt ab" is fixed text (decision 4).
    expect([wrapper.find('[data-test="fixed-from"]').exists(), value(wrapper, '#sheet-until'), checked(wrapper), value(wrapper, '#sheet-name')]).toEqual([true, inDays(20), 'true', 'Sommer'])
    wrapper.unmount()
  })

  // Lead's cell 1, the sheet's half (the server's: dated-yearly.test.ts "a later year"). The list gives a season the days
  // of its current or next time, which in a later year are not its stored first days. Wrong behaviour caught: "Bearbeiten"
  // and a new value only read as a second change on other days ("Es gibt schon eine Änderung ab …"), or the save goes
  // without the row's id, so the server would make a second season.
  test('"Bearbeiten" on a season and only a value changed: no second-change line; one save with the row\'s id', async () => {
    datedRows.value = [row()]
    const wrapper = mountTask(0)
    answer({ data: {} })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
    await flushPromises()
    await wrapper.get('input[name="price"]').setValue('9,50')
    expect(wrapper.find('#sheet-starts-on-status').exists()).toBe(false)
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.yearly, s.name, s.change])).toEqual([[inDays(10), inDays(40), true, { de: 'Sommer' }, 'd1']])
    wrapper.unmount()
  })

  // Lead's cell 2, row "a one-off change inside the yearly days". Wrong behaviour caught: the line under the one-off change
  // names other days than the ones of this year's time of the season (the list's days), so it says the wrong days hold both.
  test('a one-off change inside a holding season: the line names the days of this year\'s time', async () => {
    datedRows.value = [
      row({ id: 'd1', from: inDays(-5), until: inDays(20), holds: true }),
      row({ id: 'd2', from: inDays(5), until: inDays(10), yearly: undefined, name: 'Betriebsurlaub', values: { price: { amount: 500 } } }),
    ]
    const wrapper = mountTask(0)
    await ready(wrapper, '12,90')
    expect(wrapper.get('[data-test="dated-overlap"]').text()).toBe(`Von ${short(inDays(5))} bis ${short(inDays(10))} gelten beide. Die Website zeigt die Änderung ab ${short(inDays(5)).replace(/\.?$/, '.')}`)
    wrapper.unmount()
  })

  describe('the name in the other languages', () => {
    const three = serializeSchema(defineSite({
      site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de', 'en', 'fr'], currency: 'EUR',
      pages: { home: { de: '/', en: '/en', fr: '/fr' } },
      bricks: { items: collection({ label: 'Karte', max: 50, order: 'manual', listing: { title: 'title' }, timeline: { public: ['price'] }, fields: { title: f.text('Titel', { translate: false }), price: f.money('Preis') }, tasks: [{ id: 'season', label: 'Saison', kind: 'edit', fields: ['price'], pick: true, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } }] }) },
    }))
    const mountThree = () => mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: three.bricks.items!, task: three.bricks.items!.tasks![0]!, main: 'de', locales: ['de', 'en', 'fr'], schema: three, entry: stored as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    const lines = (wrapper: Wrapper) => [...wrapper.element.querySelectorAll('input[id^="sheet-name"]')].map((e) => [e.id, document.querySelector(`label[for="${e.id}"]`)?.textContent?.trim()])

    // Wrong behaviour caught: the lines show before there is a name to fall back to, in another order or with the hint
    // under each line; a typed name is not sent, an empty line is sent; emptying the main name loses what the other lines
    // hold, or a save without a main name sends them.
    test('one line per further language once the main name holds text; the save sends the typed names as one map', async () => {
      const wrapper = mountThree()
      await ready(wrapper)
      await wrapper.get('#sheet-starts-on').setValue(inDays(10))
      await wrapper.get('#sheet-until').setValue(inDays(40))
      expect(lines(wrapper)).toEqual([['sheet-name', 'Name (optional)']])
      await wrapper.get('#sheet-name').setValue('Sommer')
      expect(lines(wrapper)).toEqual([['sheet-name', 'Name (optional)'], ['sheet-name-en', 'Name auf Englisch (optional)'], ['sheet-name-fr', 'Name auf Französisch (optional)']])
      const hint = 'Leer: Die Website zeigt dort „Sommer“.'
      const hinted = (id: string) => (document.getElementById(id)?.getAttribute('aria-describedby') ?? '').split(' ').some((d) => document.getElementById(d)?.textContent?.includes(hint))
      expect([wrapper.text().split(hint).length - 1, hinted('sheet-name-en'), hinted('sheet-name-fr')]).toEqual([1, false, true])
      await wrapper.get('#sheet-name-en').setValue(' Summer ')
      await press(wrapper, footer(wrapper)[0]!)
      await flushPromises()
      expect(sent().map((s) => s.name)).toEqual([{ de: 'Sommer', en: 'Summer' }])
      wrapper.unmount()

      const emptied = mountThree()
      await ready(emptied)
      await emptied.get('#sheet-starts-on').setValue(inDays(10))
      await emptied.get('#sheet-until').setValue(inDays(40))
      await emptied.get('#sheet-name').setValue('Sommer')
      await emptied.get('#sheet-name-en').setValue('Summer')
      await emptied.get('#sheet-name').setValue('')
      expect(lines(emptied)).toEqual([['sheet-name', 'Name (optional)']])
      // Select all and retype: the hidden lines kept their text.
      await emptied.get('#sheet-name').setValue('Herbst')
      expect([value(emptied, '#sheet-name-en'), value(emptied, '#sheet-name-fr')]).toEqual(['Summer', ''])
      await emptied.get('#sheet-name').setValue('')
      await press(emptied, footer(emptied)[0]!)
      await flushPromises()
      expect(sent().map((s) => s.name)).toEqual([{ de: 'Sommer', en: 'Summer' }, undefined])
      emptied.unmount()
    })

    // Wrong behaviour caught: "Bearbeiten" shows empty lines for stored names, so they look missing; or a line the person
    // empties is kept, because the save sent only the main name.
    test('"Bearbeiten" fills the lines from the stored names; an emptied line is left out of the map', async () => {
      datedRows.value = [row({ name: 'Sommer', names: { de: 'Sommer', en: 'Summer', fr: 'Été' } })]
      const wrapper = mountThree()
      answer({ data: {} })
      await flushPromises()
      await wrapper.findAll('button').find((b) => b.text() === 'Bearbeiten')!.trigger('click')
      await flushPromises()
      expect([value(wrapper, '#sheet-name'), value(wrapper, '#sheet-name-en'), value(wrapper, '#sheet-name-fr')]).toEqual(['Sommer', 'Summer', 'Été'])
      await wrapper.get('#sheet-name-fr').setValue('')
      await wrapper.get('input[name="price"]').setValue('9,50')
      await press(wrapper, footer(wrapper)[0]!)
      await flushPromises()
      expect(sent().map((s) => [s.name, s.change])).toEqual([[{ de: 'Sommer', en: 'Summer' }, 'd1']])
      wrapper.unmount()
    })
  })

  // Row "second language shown". Wrong behaviour caught: the switch or the name shows in the English view (where they are
  // not saved), or a save from there drops them.
  test('the second language view hides the switch and the name; the save keeps them', async () => {
    const both = serializeSchema(defineSite({
      site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
      pages: { home: { de: '/', en: '/en' } },
      bricks: { items: collection({ label: 'Karte', max: 50, order: 'manual', listing: { title: 'name' }, fields: { name: f.text('Name'), price: f.money('Preis') }, tasks: [{ id: 'season', label: 'Saison', kind: 'edit', fields: ['name', 'price'], pick: true, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } }] }) },
    }))
    const wrapper = mount(TaskSheet, {
      props: { site: 'cafe', brickKey: 'items', brick: both.bricks.items!, task: both.bricks.items!.tasks![0]!, main: 'de', locales: ['de', 'en'], schema: both, entry: { ...stored, data: { name: { de: 'Suppe', en: 'Soup' }, price: { amount: 900 } } } as never },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: { name: { de: 'Suppe', en: 'Soup' }, price: { amount: 900 } } })
    await flushPromises()
    await wrapper.get('input[name="price"]').setValue('990')
    await typeSeason(wrapper, inDays(10), inDays(60))
    await wrapper.findAll('[role="group"] button, [role="radio"]').find((b) => b.text().startsWith('Englisch'))!.trigger('click')
    await flushPromises()
    expect([wrapper.find('#sheet-yearly').exists(), wrapper.find('#sheet-name').exists()]).toEqual([false, false])
    await press(wrapper, footer(wrapper)[0]!)
    await flushPromises()
    expect(sent().map((s) => [s.from, s.until, s.yearly, s.name])).toEqual([[inDays(10), inDays(60), true, { de: 'Sommer' }]])
    wrapper.unmount()
  })

  // Rows "save" (notices, sheet) and "a name only". Wrong behaviour caught: the sheet's notice of a season reads like a
  // one-off change, or the name does not lead.
  test('the sheet\'s notices lead with the name and say a season comes back every year', async () => {
    datedRows.value = [row({ id: 'd1' }), row({ id: 'd2', from: inDays(-5), until: inDays(20), holds: true, name: undefined })]
    const wrapper = mountTask(0)
    await ready(wrapper, '12,90')
    expect(wrapper.findAll('[data-test="dated-waiting"]').map((n) => n.text().replace(/\s/g, ' '))).toEqual([
      `Sommer: jedes Jahr von ${short(inDays(10))} bis ${short(inDays(40))}: Preis € 9,90`,
      `Bis ${fmt(inDays(20), { weekday: 'short', day: 'numeric', month: 'short' })} zeigt die Website: Preis € 9,90 (sonst € 12,90). Kommt jedes Jahr wieder.`,
    ])
    wrapper.unmount()
  })
})

// Slice 7, item 10. Wrong behaviour caught: the server refused a save because of a field that is not in this sheet; the
// sheet marked nothing and said only "Bitte prüfe die markierten Felder.", with nothing marked to check.
describe('a refusal about fields outside the sheet', () => {
  const site = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    pages: { home: { de: '/' } },
    bricks: { banner: single({
      label: 'Banner',
      fields: { text: f.text('Text', { translate: false }), note: f.text('Notiz', { translate: false }), intro: f.text('Einleitung', { translate: false }), outro: f.text('Schluss', { translate: false }), extra: f.text('Zusatz', { translate: false }) },
      tasks: [{ id: 'say', label: 'Banner ändern', kind: 'edit', fields: ['text'] }],
    }) },
  }))
  const generic = 'Bitte prüfe die markierten Felder.'
  const outside = (name: string) => `„${name}“ muss zuerst korrigiert werden. Das geht unter „Inhalte“.`
  test.each([
    [['note'], outside('Notiz')],
    [['note', 'intro', 'outro'], `${outside('Notiz')} ${outside('Einleitung')} ${outside('Schluss')}`],
    [['note', 'intro', 'outro', 'extra'], `${outside('Notiz')} ${outside('Einleitung')} ${outside('Schluss')} ${generic}`],
    [['text'], generic],
  ])('the issues at %j are said as: %s', async (paths, said) => {
    const brick = site.bricks.banner!
    const entry = { _id: 'b1', brick: 'banner', kind: 'single', order: 0, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: { text: 'Gespeichert', note: '', intro: '', outro: '', extra: '' } }
    const wrapper = mount(TaskSheet, {
      props: { site: 'restaurant', brickKey: 'banner', brick, task: brick.tasks![0]!, entry: entry as never, main: 'de', locales: ['de'], schema: site },
      global: { stubs: { GinkoField: FieldStub } },
      attachTo: document.body,
    })
    answer({ data: entry.data })
    await flushPromises()
    await wrapper.get('input[name="text"]').setValue('Neu')
    ops.saveEntry.mockRejectedValueOnce({ code: 'INVALID', key: 'errors.pleaseCheckMarkedFields', message: generic, details: { errors: paths.map((path) => ({ path, code: 'FORMAT', message: 'Das passt so nicht.' })) } })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe(said)
    wrapper.unmount()
  })
})
