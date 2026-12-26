// @vitest-environment happy-dom
// Alles bearbeiten for a new entry: the publish panel asks about the entry as typed, also before its first save.
// The form engine and the German catalog are the real ones; Nuxt's auto-imports become globals, Convex, the
// writes and the field components are replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { describe, expect, test, vi } from 'vitest'
import { ConvexError } from 'convex/values'
import { collection, defineSite, f, single } from '@lupinum/ginko/internal'
import { serializeSchema } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import { TRANSLATION } from '@lupinum/ginko-editor'
import { useEntryForm } from '../app/composables/useEntryForm'
import { localDraftKey, writeLocalDraft } from '../app/composables/useLocalDraft'
import { allAccess } from '../app/composables/useAll'
import EntryEditor from '../app/components/EntryEditor.vue'
import PreviewPane from '../app/components/PreviewPane.vue'
import AppToast from '../app/components/AppToast.vue'
import { providePanelBar } from '../app/composables/usePageHeader'
import restaurantTemplate from '../../../templates/restaurant/ginko.config.ts'

const { computed, defineComponent, inject, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } = vue
Object.entries({ computed, inject, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch, useI18n, useEntryForm }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('useRoute', () => ({ query: {} }))
vi.stubGlobal('onBeforeRouteLeave', () => {})
vi.stubGlobal('onBeforeRouteUpdate', () => {})
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
vi.stubGlobal('useConvexMutation', () => ({ mutate: async () => ({}) }))
vi.stubGlobal('useConvexAuth', () => ({ user: ref({ id: 'u1' }) }))
vi.stubGlobal('useConvexConnectionState', () => ({ isConnected: ref(true) }))
// Nothing is saved here: the writes are never called.
vi.stubGlobal('useOps', () => ({}))

const schema = serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: { blog: collection({ untranslated: 'fallback', label: 'Blog', max: 50, order: 'manual', listing: { title: 'title' }, fields: { title: f.text('Titel'), body: f.longtext('Text', { optional: true }), story: f.markdown('Geschichte', { optional: true }) } }) },
}))

// Wrong behaviour caught: a new draft is asked about by a generic name (the old "Neuer Eintrag" heading), or by its brick label "Blog" while empty.
test('a never saved draft is asked about by the title typed so far', async () => {
  const wrapper = mount(EntryEditor, {
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
  })
  await wrapper.findAll('button').find((b) => b.text() === 'Veröffentlichen …')!.trigger('click')
  expect(wrapper.get('#publish-title').text()).toBe('Wann soll der Eintrag online gehen?')

  wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Herbstfest' })
  await flushPromises()
  expect(wrapper.get('#publish-title').text()).toBe('Wann soll „Herbstfest“ online gehen?')
})

// Wrong behaviour caught (D196): a post dated in the future went online at once under "Jetzt" without a word, the note
// showed for a post dated today (every new post), or "An einem Tag …" suggested tomorrow, not the post's own day.
test('a date to come gets a note under "Jetzt" and is the day suggested to go online', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.parse('2026-10-15T10:00:00Z'))
  try {
    const dated = serializeSchema(defineSite({
      site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
      pages: { home: { de: '/' } },
      bricks: { blog: collection({ untranslated: 'fallback', label: 'Blog', max: 50, order: 'manual', listing: { title: 'title' }, publishedOn: 'date', fields: { title: f.text('Titel'), date: f.date('Datum') } }) },
    }))
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: dated, brickKey: 'blog', brick: dated.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    const click = async (text: string) => { await wrapper.findAll('button').find((b) => b.text() === text)!.trigger('click'); await flushPromises() }
    const openWith = async (day: string) => {
      wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'date', day)
      await flushPromises()
      await click('Veröffentlichen …')
    }
    const later = async () => {
      await wrapper.get('#publish-later').trigger('click')
      await flushPromises()
      return [wrapper.find('[data-test="date-ahead"]').exists(), (wrapper.get('#publish-at').element as HTMLInputElement).value]
    }

    await openWith('2026-10-20')
    expect(wrapper.get('[data-test="date-ahead"]').text()).toBe('„Datum“ liegt in der Zukunft (Di., 20. Okt.). Der Eintrag ist trotzdem gleich nach dem Veröffentlichen auf der Website zu sehen. Soll er erst an dem Tag erscheinen, wähle „An einem Tag …“.')
    expect(await later()).toEqual([false, '2026-10-20T09:00'])

    await click('Abbrechen')
    await openWith('2026-10-15')
    expect(wrapper.find('[data-test="date-ahead"]').exists()).toBe(false)
    expect(await later()).toEqual([false, '2026-10-16T09:00'])
  } finally {
    vi.useRealTimers()
  }
})

// Wrong behaviour caught (E4): an entry taken offline keeps its planned changes, which go into the draft on their day,
// but the draft's editor showed none of them, so nobody could see, move or cancel them.
test('a draft shows its planned changes', () => {
  const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Herbstfest' } }, rev: 3, fieldRevs: {}, lifeRev: 2, prints: {}, state: 'draft' } as const
  const wrapper = mount(EntryEditor, {
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true, DatedNotices: true } },
  })
  expect(wrapper.findComponent({ name: 'DatedNotices' }).exists()).toBe(true)
  wrapper.unmount()
})

// Wrong behaviour caught: opened by a move within the Studio, the panel bar is already shown when the form sets up, and
// the form crashed reading its right column before the status card it depends on existed.
test('a draft entry opened with the panel bar already shown gets its right column', async () => {
  const wide = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList)
  const Shell = defineComponent({
    setup() {
      providePanelBar(() => true)
      const ready = ref(false)
      onMounted(() => { ready.value = true })
      return () => (ready.value ? vue.h(EntryEditor, { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false }) : null)
    },
  })
  const wrapper = mount(Shell, { global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } } })
  await flushPromises()
  expect(wrapper.find('aside.side-col').exists()).toBe(true)
  wrapper.unmount()
  wide.mockRestore()
})

// Wrong behaviour caught: the entry limit spans all fields and languages, so no field counter shows it and the
// person learns of it only when Save is refused. Just over or under the limit, rounding said "480 KB von 480 KB" (volume-6).
test.each([
  { body: 500 * 1024 - 100, text: 'Dieser Eintrag ist zu groß: 500 KB von 480 KB. Kürze ihn um etwa 20 KB, dann lässt er sich speichern.' },
  // A few bytes over (the form's other bytes are fewer than 40).
  { body: 480 * 1024 - 19, text: 'Dieser Eintrag ist zu groß: 481 KB von 480 KB. Kürze ihn um etwa 1 KB, dann lässt er sich speichern.' },
  // A few bytes under.
  { body: 480 * 1024 - 60, text: 'Dieser Eintrag belegt 479 KB von 480 KB.' },
])('the save bar says how full the entry is near the limit and how much to cut over it ($body bytes of text)', async ({ body, text }) => {
  vi.useFakeTimers()
  try {
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'body', { de: 'x'.repeat(body) })
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.get('.bar p').text()).toBe(text)
  } finally {
    vi.useRealTimers()
  }
})

// Wrong behaviour caught: the preview shows the site without its entries while they are still loading.
test('the preview sends the site only once its entries have loaded', async () => {
  vi.useFakeTimers()
  try {
    const entries = ref<unknown[] | undefined>(undefined)
    vi.stubGlobal('useConvexQuery', () => ({ data: entries, error: ref(undefined) }))
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, NuxtLink: true }, components: { PreviewPane } },
    })
    await wrapper.findAll('button').find((b) => b.text() === 'Vorschau')!.trigger('click')
    // Not attached, so nothing loads the site; the frame's window is a stand-in that records what it is sent.
    const frame = wrapper.get('iframe').element
    const source = new MessageChannel().port1
    const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
    Object.defineProperty(frame, 'contentWindow', { value: source })
    const session = new URL(frame.getAttribute('src')!).searchParams.get('session')
    window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://restaurant.test', data: { type: 'ginko:ready', session } }))
    await vi.advanceTimersByTimeAsync(300)
    expect(post).not.toHaveBeenCalled()

    entries.value = []
    await vi.advanceTimersByTimeAsync(300)
    expect(post).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

const site = { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }
/** useConvexQuery that answers `name` with `data` (once its arguments are not 'skip'), and every other query with nothing. */
function answering(name: string, data: vue.Ref<unknown>, asked: unknown[] = []) {
  return (query: unknown, args: unknown) => {
    const value = typeof args === 'function' ? args() : args
    if (String(query) !== name || value === 'skip') return { data: ref(undefined), error: ref(undefined) }
    asked.push(value)
    return { data, error: ref(undefined) }
  }
}

// Wrong behaviour caught (J9, romi-13): Alles bearbeiten opened a new post empty and titled "Neuer Eintrag", while the
// task sheet started with today's date, so the first save failed on the required date. A late prefill must not wipe
// what the person typed meanwhile, and with several create tasks the standard one counts (id `add`, design V2 guess 11),
// not the first one or the one without prefill: else every new notice of the gastro preset opened as "Heute ausgebucht".
test('a new entry starts like its create task: the task title and the prefill the server resolves', async () => {
  const blog = (tasks: NonNullable<Parameters<typeof collection>[0]['tasks']>) => serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: { blog: collection({ untranslated: 'fallback', label: 'Blog', max: 50, order: 'manual', listing: { title: 'title' }, tasks, fields: { title: f.text('Titel'), date: f.date('Datum') } }) },
  }))
  const posts = blog([{ id: 'add', label: 'Beitrag schreiben', kind: 'create', prefill: { date: '@today' } }])
  const open = (schema: ReturnType<typeof blog>) => mount(EntryEditor, {
    props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
  })
  const prefill = ref<unknown>(undefined)
  const asked: unknown[] = []
  vi.stubGlobal('useConvexQuery', answering('tasks.prefill', prefill, asked))
  try {
    const wrapper = open(posts)
    expect(wrapper.get('h1').text()).toBe('Beitrag schreiben')
    expect(asked).toEqual([{ site: 'restaurant', task: 'blog.add' }])
    // The answer arrives after the form opened.
    prefill.value = { date: '2026-10-15' }
    await flushPromises()
    expect(wrapper.findComponent({ name: 'EntryFields' }).props('draft')).toEqual({ date: '2026-10-15' })

    // Typed before the answer arrived: the input stays.
    prefill.value = undefined
    const typed = open(posts)
    typed.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Herbst' })
    prefill.value = { date: '2026-10-15' }
    await flushPromises()
    expect(typed.findComponent({ name: 'EntryFields' }).props('draft')).toEqual({ title: { de: 'Herbst' } })

    asked.length = 0
    const several = open(blog([
      { id: 'soldOut', label: 'Heute ausgebucht', kind: 'create' },
      { id: 'add', label: 'Beitrag schreiben', kind: 'create', prefill: { date: '@today' } },
    ]))
    expect(several.get('h1').text()).toBe('Beitrag schreiben')
    expect(asked).toEqual([{ site: 'restaurant', task: 'blog.add' }])
  } finally {
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }

  // Without a create task the heading names the area.
  const plain = mount(EntryEditor, {
    props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
  })
  expect(plain.get('h1').text()).toBe('Neu in Blog')
})

// Wrong behaviour caught (A13): closing "Mehr" › "Eintrag entfernen …" with Escape sent the focus to the start of the
// page (reka returns it to the menu item, which left with the menu), and a keyboard user tabbed some 20 stops back.
test('closing the remove question returns the focus to "Mehr"', async () => {
  // reka-ui positions the menu with it; happy-dom has none.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
  const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 1, rev: 1, lifeRev: 1, fieldRevs: {}, prints: {}, data: { title: { de: 'Herbstfest' } } }
  const wrapper = mount(EntryEditor, {
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: true },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    attachTo: document.body,
  })
  const more = wrapper.findAll('button').find((b) => b.text() === 'Mehr')!
  ;(more.element as HTMLElement).focus()
  await more.trigger('keydown', { key: 'Enter' })
  await flushPromises()
  ;[...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.startsWith('Eintrag entfernen'))!.click()
  await flushPromises()
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Eintrag entfernen')

  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await flushPromises()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(more.element)
  wrapper.unmount()
})

// Wrong behaviour caught (Astra 11): a row someone removed meanwhile still had its translation confirmed with "Englisch stimmt noch",
// and the save named a text that no longer exists, which the server refuses (leafNotTranslatable): nothing saved.
test('a confirmed translation of a row removed meanwhile is left out of the save', async () => {
  const bilingual = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/', en: '/en' } },
    bricks: { lunch: single({ label: 'Mittagsmenü', fields: { days: f.list('Tage', { itemLabel: 'Tag', max: 5, fields: { dish: f.text('Gericht') } }) } }) },
  }))
  const day = (id: string, de: string) => ({ _id: id, dish: { de, en: 'Soup' } })
  const entry = (rev: number, days: unknown[]) => ({ _id: 'l1', brick: 'lunch', kind: 'single', order: 0, rev, lifeRev: 1, fieldRevs: { days: rev }, prints: {}, data: { days } })
  const saveEntry = vi.fn(async () => ({ rev: 3 }))
  vi.stubGlobal('useOps', () => ({ opId: () => 'op1', saveEntry }))
  vi.stubGlobal('useRoute', () => ({ query: { lang: 'en' } }))
  // The fields: "Englisch stimmt noch" on both rows' dish, as GinkoField offers it in the English view.
  const Fields = vue.defineComponent({
    setup: () => {
      const translation = inject(TRANSLATION)!
      return () => vue.h('div', ['days.d1.dish', 'days.d2.dish'].map((leaf) => vue.h('button', { type: 'button', 'data-leaf': leaf, onClick: () => translation.confirm!(leaf) }, 'Englisch stimmt noch')))
    },
  })
  try {
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: bilingual, brickKey: 'lunch', brick: bilingual.bricks.lunch!, entry: entry(1, [day('d1', 'Suppe'), day('d2', 'Brühe')]), canRemove: false },
      global: { stubs: { EntryFields: Fields, PreviewPane: true, NuxtLink: true } },
    })
    for (const button of wrapper.findAll('button[data-leaf]')) await button.trigger('click')
    // Someone removes the first day meanwhile.
    await wrapper.setProps({ entry: entry(2, [day('d2', 'Brühe')]) })
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledTimes(1)
    expect((saveEntry.mock.calls[0] as unknown as [{ confirm?: string[] }])[0].confirm).toEqual(['days.d2.dish'])
  } finally {
    vi.stubGlobal('useOps', () => ({}))
    vi.stubGlobal('useRoute', () => ({ query: {} }))
  }
})

// Wrong behaviour caught: while a save waited for the network, the bar said "Speichert …" next to "Nicht gespeichert"
// and nothing said the input was safe, so people clicked again or closed the tab.
test('a save on its way shows no "Nicht gespeichert"; without network the bar says the input is kept', async () => {
  let land!: () => void
  vi.stubGlobal('useOps', () => ({ opId: () => 'op1', createEntry: () => new Promise((resolve) => { land = () => resolve({ entry: 'e1' }) }) }))
  try {
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Herbstfest' })
    await flushPromises()
    expect(wrapper.get('.bar').text()).toContain('Nicht gespeichert')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.bar').text()).toContain('Speichert …')
    expect(wrapper.get('.bar').text()).not.toContain('Nicht gespeichert')
    expect(wrapper.find('.bar [role="status"]').exists()).toBe(false)

    window.dispatchEvent(new Event('offline'))
    await flushPromises()
    expect(wrapper.get('.bar [type="submit"]').text()).toBe('Wartet auf Verbindung …')
    expect(wrapper.get('.bar [role="status"]').text()).toBe('Keine Verbindung. Deine Eingaben sind in diesem Browser gesichert. Lass diese Seite offen, dann wird gespeichert, sobald du wieder online bist.')
    window.dispatchEvent(new Event('online'))
    land()
    await flushPromises()
  } finally {
    vi.stubGlobal('useOps', () => ({}))
  }
})

// Wrong behaviour caught: Cmd/Ctrl+S in a changed form did nothing here, and in a browser it opened "Save page as".
test('Ctrl+S in the form saves a change once, and an unchanged form not at all', async () => {
  const saveEntry = vi.fn(async () => ({ rev: 2 }))
  vi.stubGlobal('useOps', () => ({ opId: () => 'op1', saveEntry }))
  try {
    const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Alt' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' } as const
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    const pressSave = async () => {
      const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
      wrapper.get('form').element.dispatchEvent(event)
      await flushPromises()
      return event
    }
    expect((await pressSave()).defaultPrevented).toBe(true)
    expect(saveEntry).not.toHaveBeenCalled()

    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Neu' })
    await flushPromises()
    await pressSave()
    expect(saveEntry).toHaveBeenCalledTimes(1)
    expect(saveEntry.mock.calls[0]![0]).toMatchObject({ entry: 'e1', fields: { title: { de: 'Neu' } } })
  } finally {
    vi.stubGlobal('useOps', () => ({}))
  }
})

// Wrong behaviour caught (H1.3): a copy typed in a task sheet for a later day was offered here without its day, so a
// restore and Speichern made a value for a later day an unpublished change of now, unnoticed.
test('the offer of a local copy planned for a day names the day', async () => {
  localStorage.clear()
  writeLocalDraft(localDraftKey('restaurant', 'u1', 'e1'), { v: 1, savedAt: Date.now(), baseRev: 1, locale: 'de', fields: { title: { de: 'Neu' } }, from: '2099-12-06' })
  const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Alt' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' } as const
  const wrapper = mount(EntryEditor, {
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
  })
  await flushPromises()
  expect(wrapper.get('[data-test="local-planned-from"]').text()).toBe('Die Eingaben waren ab Sonntag, 6. Dezember 2099 geplant. Den Tag musst du hier neu wählen.')
  wrapper.unmount()
  localStorage.clear()
})

// Wrong behaviour caught (H1 guard): once the form's conflict answer only merges, "Meine Eingaben speichern" here merged
// and saved nothing, or saved on the old base.
test('the conflict answer saves the input again on the new base', async () => {
  const saveEntry = vi.fn(async () => ({ rev: 6 }))
  saveEntry.mockImplementationOnce(async () => { throw { code: 'CHANGED_SINCE', message: 'Geändert.', details: { data: { title: { de: 'Fremd' } }, rev: 5, conflicts: ['title'] } } })
  vi.stubGlobal('useOps', () => ({ opId: () => `op${saveEntry.mock.calls.length}`, saveEntry }))
  try {
    const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Alt' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' } as const
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Neu' })
    await flushPromises()
    wrapper.get('form').element.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Meine Eingaben speichern')!.trigger('click')
    await flushPromises()
    expect(saveEntry.mock.calls.map((c) => (c as unknown as [{ baseRev: number; fields: unknown }])[0]).map((c) => [c.baseRev, c.fields])).toEqual([[1, { title: { de: 'Neu' } }], [5, { title: { de: 'Neu' } }]])
  } finally {
    vi.stubGlobal('useOps', () => ({}))
  }
})

// Wrong behaviour caught: the toast after a save ("Gespeichert … Rückgängig") sat on top of the save bar, so the bar
// showed only "G…"; or it stayed up there after the editor closed.
test('while the editor is open the toast sits above its save bar, and goes back down when it closes', async () => {
  const Toaster = defineComponent({ name: 'Toaster', props: ['offset', 'mobileOffset'], render: () => null })
  // happy-dom lays nothing out: its observer reports the save bar 72px high, as a browser would (both boxes, since
  // the editor also measures its own content width).
  const observer = window.ResizeObserver
  window.ResizeObserver = class {
    constructor(private report: ResizeObserverCallback) {}
    observe(el: Element) {
      const blockSize = el.classList.contains('bar') ? 72 : 0
      const box = [{ inlineSize: 600, blockSize }]
      queueMicrotask(() => this.report([{ target: el, borderBoxSize: box, contentBoxSize: box, contentRect: { width: 600, height: blockSize } }] as never, this as never))
    }
    unobserve() {}
    disconnect() {}
  } as never
  try {
    const toast = mount(AppToast, { global: { components: { Toaster } } })
    const editor = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    await flushPromises()
    expect(toast.getComponent(Toaster).props()).toEqual({ offset: { bottom: '84px' }, mobileOffset: { bottom: '84px' } })

    editor.unmount()
    await flushPromises()
    // Back to the defaults: phones above the tab bar again.
    expect(toast.getComponent(Toaster).props()).toEqual({ offset: undefined, mobileOffset: { bottom: 'calc(4.75rem + env(safe-area-inset-bottom))' } })
  } finally {
    window.ResizeObserver = observer
  }
})

// Wrong behaviour caught: "Vorschau" on a new, unsaved post showed the site's first page (/ueber-uns), not the post,
// so the person thought the post was lost; on a collection without drafts saving publishes at once (romi-10, J7).
test('the preview of a new entry shows its own page once the title is typed, and says what it waits for until then', async () => {
  vi.useFakeTimers()
  try {
    const routed = serializeSchema(defineSite({
      site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
      pages: { about: { de: '/ueber-uns' } },
      bricks: { blog: collection({ untranslated: 'hide', label: 'Blog', max: 50, order: 'manual', listing: { title: 'title' }, route: { de: '/blog/[slug]' }, fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }) } }) },
    }))
    vi.stubGlobal('useConvexQuery', () => ({ data: ref([]), error: ref(undefined) }))
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: routed, brickKey: 'blog', brick: routed.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, NuxtLink: true }, components: { PreviewPane } },
    })
    await wrapper.findAll('button').find((b) => b.text() === 'Vorschau')!.trigger('click')
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.text()).toContain('Die Vorschau zeigt die Seite, sobald „Titel“ ausgefüllt ist.')

    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Neuer Beitrag' })
    await vi.advanceTimersByTimeAsync(300)
    const frame = wrapper.get('iframe').element
    expect(new URL(frame.getAttribute('src')!).searchParams.get('path')).toBe('/blog/neuer-beitrag')
    // The site gets the new entry at that address: it finds the post there.
    const source = new MessageChannel().port1
    const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
    Object.defineProperty(frame, 'contentWindow', { value: source })
    const session = new URL(frame.getAttribute('src')!).searchParams.get('session')
    window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://restaurant.test', data: { type: 'ginko:ready', session } }))
    await vi.advanceTimersByTimeAsync(300)
    const sent = post.mock.calls.at(-1)![0] as { bundle: { bricks: { blog: { items: { id: string; urls?: Record<string, string> }[] } } } }
    expect(sent.bundle.bricks.blog.items.find((item) => item.id === 'new')?.urls).toEqual({ de: '/blog/neuer-beitrag' })
  } finally {
    vi.useRealTimers()
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

// Wrong behaviour caught: removing a draft asked as if it "leaves the website", where it never was.
test.each([
  ['live' as const, '„Herbstfest“ geht von der Website. Du findest es 30 Tage lang im Papierkorb und kannst es dort wiederherstellen.'],
  ['draft' as const, '„Herbstfest“ kommt in den Papierkorb. Du kannst es 30 Tage lang wiederherstellen.'],
])('the remove question of a %s entry says where it goes', async (state, text) => {
  vi.stubGlobal('useConvexQuery', () => ({ data: ref([]), error: ref(undefined) }))
  try {
    const entry = { _id: 'e1', brick: 'blog', kind: 'item' as const, order: 1, data: { title: { de: 'Herbstfest' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state }
    const pass = { template: '<div><slot /></div>' }
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: true },
      global: {
        stubs: {
          EntryFields: true, PreviewPane: true, NuxtLink: true,
          DropdownMenu: pass, DropdownMenuTrigger: pass, DropdownMenuContent: pass,
          Dialog: { props: ['open'], template: '<div v-if="open"><slot /></div>' }, DialogContent: pass, DialogTitle: pass, DialogDescription: pass,
          DropdownMenuItem: { emits: ['select'], template: '<button type="button" @click="$emit(\'select\')"><slot /></button>' },
        },
      },
    })
    await wrapper.findAll('button').find((b) => b.text() === 'Eintrag entfernen …')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain(text)
  } finally {
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

// Wrong behaviour caught: the preview of an entry not translated into the language shown fell back to the site's first
// page (/en/about-us) without a word, so the person saw an unrelated page (romi-10, J7 in another language).
test.each([
  ['hidden', 'hide' as const, 'Noch nicht auf Englisch übersetzt. Bis dahin ist der Eintrag auf der Website in dieser Sprache nicht zu sehen.'],
  ['listed in the main language', 'fallback' as const, 'Noch nicht auf Englisch übersetzt. Bis dahin hat der Eintrag in dieser Sprache keine eigene Seite. Listen zeigen ihn auf Deutsch.'],
])('the English preview of an untranslated new entry says it is %s there, and shows its page once translated', async (_name, untranslated, text) => {
  vi.useFakeTimers()
  vi.stubGlobal('useRoute', () => ({ query: { lang: 'en' } }))
  try {
    const routed = serializeSchema(defineSite({
      site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
      pages: { about: { de: '/ueber-uns', en: '/en/about-us' } },
      bricks: { blog: collection({ label: 'Blog', max: 50, order: 'manual', listing: { title: 'title' }, route: { de: '/blog/[slug]', en: '/en/blog/[slug]' }, untranslated, fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }) } }) },
    }))
    vi.stubGlobal('useConvexQuery', () => ({ data: ref([]), error: ref(undefined) }))
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: routed, brickKey: 'blog', brick: routed.bricks.blog!, canRemove: false },
      global: { stubs: { EntryFields: true, NuxtLink: true }, components: { PreviewPane } },
    })
    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Neuer Beitrag' })
    await vi.advanceTimersByTimeAsync(300)
    await wrapper.findAll('button').find((b) => b.text() === 'Vorschau')!.trigger('click')
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.text()).toContain(text)

    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Neuer Beitrag', en: 'New post' })
    await vi.advanceTimersByTimeAsync(300)
    expect(new URL(wrapper.get('iframe').attributes('src')!).searchParams.get('path')).toBe('/en/blog/new-post')
  } finally {
    vi.useRealTimers()
    vi.stubGlobal('useRoute', () => ({ query: {} }))
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

// Wrong behaviour caught: a slip in Markdown mode replaced a long text with one line, and the save bar said nothing
// until the site had lost two paragraphs and four photos; or a lost link to a price list was counted as a picture.
const PICTURES = ['k1', 'k2', 'k3'].map((id) => `![Bild]($file.${id})`).join('\n\n') + '\n\n[Preisliste]($file.k4)'
const long = (pictures: boolean, length: number) => { const start = pictures ? `${PICTURES}\n\n` : ''; return start + 'x'.repeat(length - start.length) }
test.each([
  { before: long(true, 2400), after: 'y'.repeat(80), hint: /„Geschichte“ ist viel kürzer als vorher: 80 statt 2\D?400 Zeichen\. 4 Dateien weniger\./ },
  { before: long(true, 2400), after: long(true, 1500), hint: undefined },
  { before: 'x'.repeat(200), after: 'y'.repeat(10), hint: undefined },
])('the save bar points out a text that lost most of its length ($before.length → $after.length characters)', async ({ before, after, hint }) => {
  vi.useFakeTimers()
  try {
    const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Alt' }, story: { de: before } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' } as const
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'story', { de: after })
    await vi.advanceTimersByTimeAsync(300)
    const bar = wrapper.get('.bar').text()
    // The thousands separator is the Studio language's own (a narrow space in de-AT).
    if (hint) expect(bar).toMatch(hint)
    else expect(bar).not.toContain('kürzer als vorher')
  } finally {
    vi.useRealTimers()
  }
})

// Wrong behaviour caught: staff without a right to change an entry opened it and saw only the title, a dead Speichern and
// no word why, so it looked as if the text was deleted (J2).
test.each([
  {
    held: [{ id: 'write', label: 'Beitrag schreiben', kind: 'create' as const }], create: 'blog.write',
    note: 'Diesen Eintrag kannst du nicht ändern: Hier änderst du nur Einträge, die du selbst angelegt hast. Muss hier etwas geändert werden, frag die Person, die dich eingeladen hat.',
  },
  {
    held: [{ id: 'remove', label: 'Beitrag entfernen', kind: 'remove' as const }], create: undefined,
    note: 'Diesen Eintrag kannst du nicht ändern. Deine Rechte in „Blog“: Beitrag entfernen. Muss hier etwas geändert werden, frag die Person, die dich eingeladen hat.',
  },
])('staff who may not change an entry see why and whom to ask, and no Speichern ($held.0.id)', async ({ held, create, note }) => {
  const entry = { _id: 'e1', brick: 'blog', kind: 'item' as const, order: 1, data: { title: { de: 'Herbstfest' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' as const }
  const wrapper = mount(EntryEditor, {
    props: {
      site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry,
      tasks: { save: undefined, fields: [], create, held }, canRemove: false,
    },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
  })
  await flushPromises()
  expect(wrapper.get('[role="status"]').text()).toBe(note)
  expect(wrapper.find('button[type="submit"]').exists()).toBe(false)
})

// The restaurant template's lunch week for a person who holds only "Mittagsmenü dieser Woche" (moved here from the e2e
// repeats.spec test 4, review of slice 2). Wrong behaviour caught: a period task opens the list's "Neu" (a create
// right) or the full editor of a week, so the person enters next week past the task.
test('staff who hold only this week\'s lunch task get no Neu and a week they cannot change, with no Speichern or Veröffentlichen', async () => {
  const lunchSchema = serializeSchema(restaurantTemplate)
  const brick = lunchSchema.bricks.lunch!
  const { tasksFor } = allAccess({ isManager: ref(false), bricks: ref([['lunch', brick]]), may: (_: string, task: { id: string }) => task.id === 'thisWeek', needsYes: () => false } as never)
  const entry = { _id: 'w1', brick: 'lunch', kind: 'item' as const, order: 0, data: { weekOf: '2026-11-23' }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' as const }
  const tasks = tasksFor('lunch', brick, entry)
  expect(tasks).toMatchObject({ create: undefined, save: undefined })
  const wrapper = mount(EntryEditor, {
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: lunchSchema, brickKey: 'lunch', brick, entry, tasks, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
  })
  await flushPromises()
  expect(wrapper.get('[role="status"]').text()).toBe('Diesen Eintrag kannst du nicht ändern. Deine Rechte in „Mittagsmenü“: Mittagsmenü dieser Woche. Muss hier etwas geändert werden, frag die Person, die dich eingeladen hat.')
  expect(wrapper.findAll('button').map((b) => b.text()).filter((text) => /veröffentlichen|speichern/i.test(text))).toEqual([])
})

// Wrong behaviour caught: on an entry they created, staff who also hold an edit task saved every change through the
// create task, so a typo fix waited for approval when only the create task needs it (the agent door saved it
// directly through the edit task).
test('staff save an entry they created through the edit task that covers the change, and through the create task otherwise', async () => {
  const brick = { ...schema.bricks.blog!, tasks: [
    { id: 'write', label: 'Beitrag schreiben', kind: 'create' as const },
    { id: 'title', label: 'Titel ändern', kind: 'edit' as const, fields: ['title'] },
  ] }
  const { tasksFor } = allAccess({ isManager: ref(false), bricks: ref([['blog', brick]]), may: () => true, needsYes: (_: string, task: { id: string }) => task.id === 'write' } as never)
  const sent: (string | undefined)[] = []
  vi.stubGlobal('useOps', () => ({ opId: () => `op${sent.length}`, saveEntry: async ({ task }: { task?: string }) => ({ rev: sent.push(task) + 1 }) }))
  try {
    const entry = { _id: 'e1', brick: 'blog', kind: 'item' as const, order: 1, data: { title: { de: 'Herbstfest' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live' as const, own: true }
    const wrapper = mount(EntryEditor, {
      props: {
        site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick, entry,
        tasks: tasksFor('blog', brick, entry), canRemove: false,
      },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true } },
    })
    await flushPromises()
    for (const [field, value] of [['title', 'Herbstfest am 26.'], ['body', 'Mit Musik.']] as const) {
      wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', field, { de: value })
      await wrapper.get('form').trigger('submit')
      await flushPromises()
    }
    expect(sent).toEqual(['blog.title', 'blog.write'])
  } finally {
    vi.stubGlobal('useOps', () => ({}))
  }
})

// Wrong behaviour caught: the field note of a cleared required text of an entry that is online in English said the website
// shows the German text, although the brick hides untranslated entries, so the entry vanishes from the English site.
// EntryEditor must hand the note the brick (hidesUntranslated) and the entry's main-language title.
test('Alles bearbeiten on the English tab says a cleared title takes the entry off the English site', async () => {
  vi.stubGlobal('useRoute', () => ({ query: { lang: 'en' } }))
  try {
    const routed = serializeSchema(defineSite({
      site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
      pages: { home: { de: '/', en: '/en' } },
      bricks: { events: collection({ untranslated: 'hide', label: 'Events', max: 50, order: 'manual', listing: { title: 'title' }, route: { de: '/events/[slug]', en: '/en/events/[slug]' }, fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }) } }) },
    }))
    const entry = { _id: 'e1', brick: 'events', kind: 'item', order: 0, data: { title: { de: 'Kürbisabend', en: 'Pumpkin night' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'live', translation: { en: { page: 'shown', blocking: [], missing: [], outdated: [] } } } as const
    // The fields: the note under the title, as GinkoField reads it from the translation view.
    const Fields = vue.defineComponent({
      emits: ['update'],
      setup: () => {
        const translation = inject(TRANSLATION)!
        return () => vue.h('p', { 'data-leaf': 'title' }, translation.missingNote!('title'))
      },
    })
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: routed, brickKey: 'events', brick: routed.bricks.events!, entry, canRemove: false },
      global: { stubs: { EntryFields: Fields, PreviewPane: true, NuxtLink: true } },
    })
    // The English title is cleared; the server's state for the stored entry now lists it as blocking.
    await wrapper.setProps({ entry: { ...entry, data: { title: { de: 'Kürbisabend' } }, translation: { en: { page: 'shown', blocking: ['title'], missing: ['title'], outdated: [] } } } })
    await flushPromises()
    expect(wrapper.get('[data-leaf="title"]').text()).toBe('Noch nicht übersetzt. Ohne diesen Text fehlt „Kürbisabend“ auf der Website auf Englisch.')
  } finally {
    vi.stubGlobal('useRoute', () => ({ query: {} }))
  }
})

// Save without publishing (D60): on every live entry and single, Speichern keeps the changes unpublished.
describe('the footer of a live entry with unpublished changes', () => {
  const withSingle = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: { contact: single({ label: 'Kontakt', fields: { title: f.text('Titel') } }) },
  }))
  const pass = { template: '<div><slot /></div>' }
  const stubs = {
    EntryFields: true, PreviewPane: true, NuxtLink: true, DropdownMenu: pass, DropdownMenuTrigger: pass, DropdownMenuContent: pass,
    DropdownMenuItem: { emits: ['select'], template: '<button type="button" @click="$emit(\'select\')"><slot /></button>' },
  }
  const site = { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }
  const at = Date.parse('2026-11-02T08:00:00Z')
  const entryOf = (extra: Record<string, unknown> = {}) => ({ _id: 'e1', brick: 'blog', kind: 'item' as const, order: 1, data: { title: { de: 'Herbstfest' } }, rev: 3, fieldRevs: {}, lifeRev: 1, prints: {}, ...extra })
  const buttons = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('button').map((b) => b.text())

  // Wrong behaviour caught: the page says "Online" while saved changes wait, offers no way to publish or discard them,
  // a single (Startseite, Preise) has no Veröffentlichen, or a single offers to go offline.
  test.each([
    { name: 'live, nothing waiting', key: 'blog', entry: entryOf(), status: 'Online', save: 'Speichern', publish: false, discard: false, unpublish: true },
    { name: 'live with unpublished changes', key: 'blog', entry: entryOf({ pending: { since: at, at, fields: ['title'] } }), status: 'Änderungen nicht veröffentlicht', save: 'Speichern', publish: 'Veröffentlichen …', discard: true, unpublish: true },
    { name: 'a change waiting for a later day', key: 'blog', entry: entryOf({ changes: [{ from: '2099-03-05', fields: ['title'] }] }), status: 'Änderungen ab 5. März 2099', save: 'Speichern', publish: false, discard: false, unpublish: true },
    // F3: the editor reads the entry's waiting requests (entries.get), as its row does.
    { name: 'live with a waiting save request of someone else', key: 'blog', entry: entryOf({ requests: [{ op: 'save' }] }), status: 'Änderungen warten auf ein Ja', save: 'Speichern', publish: false, discard: false, unpublish: true },
    { name: 'a draft', key: 'blog', entry: entryOf({ state: 'draft' }), status: 'Entwurf', save: 'Entwurf speichern', publish: 'Veröffentlichen …', discard: false, unpublish: false },
    { name: 'a single, nothing waiting', key: 'contact', entry: entryOf({ brick: 'contact', kind: 'single' }), status: 'Online', save: 'Speichern', publish: false, discard: false, unpublish: false },
    { name: 'a single with unpublished changes', key: 'contact', entry: entryOf({ brick: 'contact', kind: 'single', pending: { since: at, at, fields: ['title'] } }), status: 'Änderungen nicht veröffentlicht', save: 'Speichern', publish: 'Veröffentlichen …', discard: true, unpublish: false },
  ])('$name', async ({ key, entry, status, save, publish, discard, unpublish }) => {
    const s = key === 'contact' ? withSingle : schema
    const wrapper = mount(EntryEditor, { props: { site, schema: s, brickKey: key, brick: s.bricks[key]!, entry, canRemove: false }, global: { stubs } })
    await flushPromises()
    expect(wrapper.get('[data-slot="badge"]').text()).toContain(status)
    expect(buttons(wrapper)).toContain(save)
    if (publish) expect(buttons(wrapper)).toContain(publish)
    else expect(buttons(wrapper).some((b) => b.startsWith('Veröffentlichen') || b.startsWith('Plan ändern'))).toBe(false)
    expect(buttons(wrapper).includes('Änderungen verwerfen …')).toBe(discard)
    expect(buttons(wrapper).includes('Offline nehmen')).toBe(unpublish)
  })

  // Wrong behaviour caught: "Jetzt veröffentlichen" with new input saved first and published in a second call. For staff
  // who need a yes the save became a request, and the second call failed or asked for something else.
  test.each([
    { name: 'publishes in the save', result: { rev: 4 }, fields: ['title'], publishes: 0 },
    { name: 'stops at a save that needs a yes', result: { proposal: 'p1' }, fields: ['title'], publishes: 0 },
    // A field this form does not show waits too: the second step takes it along.
    { name: 'publishes changes of a field the form does not show in a second step', result: { rev: 4 }, fields: ['title', 'gone'], publishes: 1 },
    { name: 'takes no second step after a request', result: { proposal: 'p1' }, fields: ['title', 'gone'], publishes: 0 },
  ])('"Jetzt veröffentlichen" with typed input $name', async ({ result, fields, publishes }) => {
    const saveEntry = vi.fn(async (_sent: Record<string, unknown>) => result)
    const publishChanges = vi.fn(async () => ({}))
    vi.stubGlobal('useOps', () => ({ opId: () => 'op', saveEntry, publishChanges }))
    try {
      const entry = entryOf({ pending: { since: at, at, fields } })
      const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false }, global: { stubs } })
      await flushPromises()
      wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Winterfest' })
      const click = async (text: string) => { await wrapper.findAll('button').find((b) => b.text() === text)!.trigger('click'); await flushPromises() }
      await click('Veröffentlichen …')
      await click('Jetzt veröffentlichen')
      expect(saveEntry).toHaveBeenCalledTimes(1)
      expect(saveEntry.mock.calls[0]![0].publish).toBe(fields.length === 1 ? true : undefined)
      expect(publishChanges).toHaveBeenCalledTimes(publishes)
      expect(wrapper.find('#publish-title').exists()).toBe(false)
      wrapper.unmount()
    } finally {
      vi.stubGlobal('useOps', () => ({}))
    }
  })

  // Wrong behaviour caught: the person left the editor while the save waited for the connection; a refusal then went
  // nowhere, and the page made by a create never got its place.
  test('a save on its way after the person left reports its refusal, and a create still hands over its entry', async () => {
    const shown: string[] = []
    let settle!: { resolve: (value: unknown) => void; reject: (error: unknown) => void }
    const pending = () => new Promise((resolve, reject) => { settle = { resolve, reject } })
    vi.stubGlobal('useToast', () => ({ show: (text: string) => shown.push(text) }))
    vi.stubGlobal('useOps', () => ({ opId: () => 'op', saveEntry: pending, createEntry: pending }))
    const onCreated = vi.fn()
    const leave = async (entry?: ReturnType<typeof entryOf>) => {
      const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false, onCreated }, global: { stubs } })
      await flushPromises()
      wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'title', { de: 'Winterfest' })
      await flushPromises()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      wrapper.unmount()
    }
    try {
      await leave(entryOf())
      settle.reject({ code: 'FORBIDDEN', message: 'Das darfst du nicht.' })
      await flushPromises()
      expect(shown).toEqual(['Nicht gespeichert: Das darfst du nicht.'])
      await leave()
      settle.resolve({ entry: 'new1' })
      await flushPromises()
      expect(onCreated).toHaveBeenCalledExactlyOnceWith('new1')
    } finally {
      vi.stubGlobal('useOps', () => ({}))
      vi.stubGlobal('useToast', () => ({ show: () => {} }))
    }
  })

  // Wrong behaviour caught (D116): a publish of a draft refused for an empty required field says so only in the panel,
  // and the field itself stays without its error (or keeps it as a note).
  test('a publish refused for the fields marks them as errors', async () => {
    const errors = [{ path: 'title.de', code: 'REQUIRED', key: 'issues.fieldMissing', params: { label: 'Titel' }, message: '„Titel“ fehlt.' }]
    const publishEntry = vi.fn(async () => { throw new ConvexError({ code: 'INVALID', key: 'errors.pleaseCheckMarkedFields', message: 'Bitte prüfe die markierten Felder.', details: { errors } }) })
    vi.stubGlobal('useOps', () => ({ publishEntry }))
    try {
      const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry: entryOf({ state: 'draft', data: {} }), canRemove: false }, global: { stubs } })
      await flushPromises()
      const click = async (text: string) => { await wrapper.findAll('button').find((b) => b.text() === text)!.trigger('click'); await flushPromises() }
      await click('Veröffentlichen …')
      await click('Jetzt veröffentlichen')
      expect(publishEntry).toHaveBeenCalled()
      expect(wrapper.findComponent({ name: 'EntryFields' }).props('issues')).toEqual(errors)
    } finally {
      vi.stubGlobal('useOps', () => ({}))
    }
  })

  // Wrong behaviour caught: opening "Veröffentlichen …" or "Offline nehmen" removed the pressed button, and so did
  // "Abbrechen", so the focus fell to the top of the page and a screen reader never read the question.
  test('the publish and offline questions take the focus, and "Abbrechen" gives it back to their button', async () => {
    const entry = entryOf({ pending: { since: at, at, fields: ['title'] } })
    const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false }, global: { stubs }, attachTo: document.body })
    await flushPromises()
    const press = async (text: string) => {
      const button = wrapper.findAll('button').find((b) => b.text() === text)!
      ;(button.element as HTMLElement).focus()
      await button.trigger('click')
      await flushPromises()
    }
    for (const [open, question] of [['Veröffentlichen …', 'publish-title'], ['Offline nehmen', 'unpublish-warning']] as const) {
      await press(open)
      expect(document.activeElement?.getAttribute('aria-labelledby')).toBe(question)
      await press('Abbrechen')
      expect(document.activeElement?.textContent).toBe(open)
    }
    wrapper.unmount()
  })

  // Wrong behaviour caught: Veröffentlichen takes the page offline (the draft path) or puts live a version the person
  // never saw; Verwerfen throws the changes away without asking.
  test('publish sends the saved changes with the rev the form saw; discard asks first', async () => {
    const publishChanges = vi.fn(async () => ({}))
    const publishEntry = vi.fn(async () => ({}))
    const discardChanges = vi.fn(async () => ({}))
    vi.stubGlobal('useOps', () => ({ publishChanges, publishEntry, discardChanges }))
    try {
      const entry = entryOf({ pending: { since: at, at, fields: ['title'] } })
      const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false }, global: { stubs } })
      await flushPromises()
      const click = async (text: string) => { await wrapper.findAll('button').find((b) => b.text() === text)!.trigger('click'); await flushPromises() }

      await click('Veröffentlichen …')
      expect(wrapper.get('#publish-title').text()).toBe('Wann sollen die Änderungen an „Herbstfest“ online gehen?')
      await click('Jetzt veröffentlichen')
      expect(publishChanges).toHaveBeenCalledWith('e1', 1, 3, expect.objectContaining({ from: undefined }))
      expect(publishEntry).not.toHaveBeenCalled()

      await click('Änderungen verwerfen …')
      expect(discardChanges).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('Die unveröffentlichten Änderungen an „Herbstfest“ gehen verloren.')
      await click('Verwerfen')
      expect(discardChanges).toHaveBeenCalledWith('e1', 3, undefined)
    } finally {
      vi.stubGlobal('useOps', () => ({}))
    }
  })

  // Wrong behaviour caught (D131): an online entry's changes still ask for a time (the server refuses it), a day of
  // today or no day goes to the server, or the day is lost on the way.
  test('publishing the changes later asks for a day and sends it as from', async () => {
    const publishChanges = vi.fn(async () => ({}))
    vi.stubGlobal('useOps', () => ({ publishChanges }))
    try {
      const entry = entryOf({ pending: { since: at, at, fields: ['title'] } })
      const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false }, global: { stubs } })
      await flushPromises()
      const click = async (text: string) => { await wrapper.findAll('button').find((b) => b.text() === text)!.trigger('click'); await flushPromises() }
      await click('Veröffentlichen …')
      await wrapper.get('#publish-later').trigger('click')
      await flushPromises()
      expect(wrapper.find('#publish-at').exists()).toBe(false)
      expect(wrapper.get('label[for="publish-day"]').text()).toContain('Gilt ab')
      await click('Planen')
      expect(wrapper.text()).toContain('Bitte einen Tag wählen.')
      await wrapper.get('#publish-day').setValue('2020-01-01')
      await click('Planen')
      expect(wrapper.text()).toContain('Der Tag muss nach heute liegen.')
      expect(publishChanges).not.toHaveBeenCalled()
      const day = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      await wrapper.get('#publish-day').setValue(day)
      await click('Planen')
      expect(publishChanges).toHaveBeenCalledWith('e1', 1, 3, expect.objectContaining({ from: day }))
    } finally {
      vi.stubGlobal('useOps', () => ({}))
    }
  })

  // Wrong behaviour caught (H1.10): under approval the day's button said "Planen", so staff could not tell the changes
  // go to review, not online on that day.
  test('under approval the day\'s button names review and the day', async () => {
    const tasks = { save: 'blog.edit', held: [{ id: 'edit', label: 'Bearbeiten', kind: 'edit' as const }], withYes: ['blog.edit'] }
    const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry: entryOf({ pending: { since: at, at, fields: ['title'] } }), canRemove: false, tasks }, global: { stubs } })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Veröffentlichen …')!.trigger('click')
    await flushPromises()
    await wrapper.get('#publish-later').trigger('click')
    await flushPromises()
    expect(buttons(wrapper)).toContain('Planen')
    await wrapper.get('#publish-day').setValue(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10))
    expect(buttons(wrapper).filter((b) => /^Ab .+ zur Prüfung senden$/.test(b))).toHaveLength(1)
  })

  // Review R3. Wrong behaviour caught: the button reads one task (the save task) while the server asks for a yes when
  // any held create or edit task of the brick is under withYes, so it says "Veröffentlichen" and makes a request.
  test('a publish by day names review when another held edit task is under withYes', async () => {
    const held = [{ id: 'edit', label: 'Bearbeiten', kind: 'edit' as const, fields: ['title'] }, { id: 'price', label: 'Preis ändern', kind: 'edit' as const, fields: ['title'] }]
    const tasks = { save: 'blog.edit', held, withYes: ['blog.price'] }
    const wrapper = mount(EntryEditor, { props: { site, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry: entryOf({ pending: { since: at, at, fields: ['title'] } }), canRemove: false, tasks }, global: { stubs } })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Veröffentlichen …')!.trigger('click')
    await flushPromises()
    await wrapper.get('#publish-later').trigger('click')
    await flushPromises()
    await wrapper.get('#publish-day').setValue(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10))
    expect(buttons(wrapper).filter((b) => /^Ab .+ zur Prüfung senden$/.test(b))).toHaveLength(1)
  })
})

// Round L11, the rule "the form always edits the normal value". Wrong behaviour caught: in Alles bearbeiten the price
// field under a holding offer looked like what the website shows (only the task sheet said otherwise), or the hint
// was not read with the field.
test('a field a holding offer covers says what the website shows until when, read with the field', async () => {
  const offers = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: { menu: collection({ label: 'Karte', max: 50, order: 'manual', listing: { title: 'title' }, timeline: { public: ['price'] }, fields: { title: f.text('Titel', { translate: false }), price: f.money('Preis') } }) },
  }))
  const until = '2099-12-31'
  const rows = [{ id: 'd1', from: '2026-11-01', until, holds: true, fields: ['price'], values: { price: { amount: 990 } }, normal: { price: { amount: 1290 } }, by: null, at: 0, changedSince: [], mayCancel: true, mayMove: true }]
  vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: ref(String(fn) === 'datedChanges.list' ? rows : undefined), error: ref(undefined) }))
  try {
    const entry = { _id: 'e1', brick: 'menu', kind: 'item' as const, order: 1, data: { title: 'Suppe', price: { amount: 1290 } }, rev: 3, fieldRevs: {}, lifeRev: 1, prints: {} }
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: offers, brickKey: 'menu', brick: offers.bricks.menu!, entry, canRemove: false },
      global: { stubs: { PreviewPane: true, NuxtLink: true, DatedNotices: true } },
      attachTo: document.body,
    })
    await flushPromises()
    const hint = wrapper.get('[data-test="covered-hint"]')
    const short = new Intl.DateTimeFormat('de-AT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${until}T12:00:00Z`)) // 2099: not this year (R12)
    expect([hint.text().replace(/\s/g, ' '), wrapper.get('#f-price').attributes('aria-describedby')?.split(' ')]).toEqual([`Die Website zeigt bis ${short} € 9,90.`, expect.arrayContaining([hint.attributes('id')])])
    wrapper.unmount()
  } finally {
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

// P-6. Wrong behaviour caught: a copy of a week (Duplicate leaves the start out) shows no choice of a week, and a save
// stores an entry without a week, which no period shows and the editor never asks about again.
test('an entry of a repeating collection without a week shows the choice, and no save goes out until a week is picked', async () => {
  const weekly = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: { lunch: collection({ label: 'Mittagsmenü', listing: { title: 'weekOf' }, order: { field: 'weekOf', dir: 'desc' }, repeats: { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }, fields: { weekOf: f.date('Woche ab'), note: f.text('Hinweis', { optional: true }) } }) },
  }))
  const saveEntry = vi.fn(async () => ({ rev: 2 }))
  vi.stubGlobal('useOps', () => ({ opId: () => 'op1', saveEntry }))
  // No entry of the brick has a week: this week and the next are free.
  vi.stubGlobal('useConvexQuery', () => ({ data: ref([]), error: ref(undefined) }))
  try {
    const copy = { _id: 'c1', brick: 'lunch', kind: 'item', order: 0, data: { note: { de: 'Suppe inklusive' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'draft' } as const
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: weekly, brickKey: 'lunch', brick: weekly.bricks.lunch!, entry: copy, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true, DatedNotices: true } },
      attachTo: document.body,
    })
    await flushPromises()
    const pick = wrapper.get('[data-test="period-pick"]')
    wrapper.findComponent({ name: 'EntryFields' }).vm.$emit('update', 'note', { de: 'Ohne Suppe' })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect([saveEntry.mock.calls.length, pick.get('#period-pick-error').text(), pick.get('[role="radiogroup"]').attributes('aria-invalid')]).toEqual([0, '„Woche ab“ fehlt.', 'true'])
    const first = pick.findAll('[role="radio"]')[0]!
    await first.trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(saveEntry.mock.calls.map((c) => (c as unknown as [{ fields: Record<string, unknown> }])[0].fields)).toEqual([{ weekOf: first.attributes('value'), note: { de: 'Ohne Suppe' } }])
    wrapper.unmount()
  } finally {
    vi.stubGlobal('useOps', () => ({}))
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

// P-11. Wrong behaviour caught: with this week and next week entered, the sentence says "Öffne ihn" (one entry) while
// two weeks are meant, so the person does not know which one to open.
test('an entry without a week when both weeks are entered says to open the week in the list', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-15T10:00:00Z'))
  const weekly = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: { lunch: collection({ label: 'Mittagsmenü', listing: { title: 'weekOf' }, order: { field: 'weekOf', dir: 'desc' }, repeats: { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }, fields: { weekOf: f.date('Woche ab'), note: f.text('Hinweis', { optional: true }) } }) },
  }))
  // The running week (12 Oct) and the coming one (19 Oct) have their entries.
  const week = (id: string, weekOf: string) => ({ _id: id, brick: 'lunch', kind: 'item', order: 0, data: { weekOf }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {} })
  vi.stubGlobal('useConvexQuery', () => ({ data: ref([week('w1', '2026-10-12'), week('w2', '2026-10-19')]), error: ref(undefined) }))
  try {
    const copy = { _id: 'c1', brick: 'lunch', kind: 'item', order: 0, data: { note: { de: 'Suppe inklusive' } }, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, state: 'draft' } as const
    const wrapper = mount(EntryEditor, {
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: weekly, brickKey: 'lunch', brick: weekly.bricks.lunch!, entry: copy, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true, DatedNotices: true } },
    })
    await flushPromises()
    expect(wrapper.get('[data-test="period-pick"] [role="status"]').text()).toBe('Diese und nächste Woche sind schon eingetragen. Öffne die Woche in der Liste, um sie zu ändern.')
    wrapper.unmount()
  } finally {
    vi.useRealTimers()
    vi.stubGlobal('useConvexQuery', () => ({ data: ref(undefined), error: ref(undefined) }))
  }
})

// Wrong behaviour caught (R15): the editor of a plan that did not go online said only "Entwurf", so a person who follows
// "Beheben" from the list does not learn why; and `?do=fix` left the focus at the top of the form.
test('a stopped plan says why it did not go online, and ?do=fix puts the focus on the reason', async () => {
  vi.stubGlobal('useRoute', () => ({ query: { do: 'fix' } }))
  vi.stubGlobal('useRouter', () => ({ replace: () => {} }))
  const at = Date.parse('2026-11-26T08:00:00Z')
  const stopped = { at, reason: { code: 'link', href: '/menu/fehlt' }, cause: { key: 'stopped.cause.link', params: { href: '/menu/fehlt' } } }
  const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Herbstfest' } }, rev: 3, fieldRevs: {}, lifeRev: 2, prints: {}, state: 'draft', stopped } as const
  const wrapper = mount(EntryEditor, {
    attachTo: document.body,
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true, DatedNotices: true } },
  })
  await flushPromises()
  const notice = wrapper.get('#entry-stopped')
  expect(notice.findAll('p').map((p) => p.text())).toEqual(['Nicht veröffentlicht', 'Geplant für 26. Nov., 09:00. Er verlinkt auf eine Seite, die es nicht gibt: /menu/fehlt'])
  expect(document.activeElement).toBe(notice.element)
  wrapper.unmount()
  vi.stubGlobal('useRoute', () => ({ query: {} }))
})

// Wrong behaviour caught (F8): `?do=` stays in the address, so a reload or Back does it again; "Tag ändern" puts the
// focus on a change that holds today or on "Änderung aufheben" instead of the day button of the change the row named.
describe('?do= from a list row', () => {
  const events = serializeSchema(defineSite({
    site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
    pages: { home: { de: '/' } },
    bricks: { events: collection({ label: 'Termine', listing: { title: 'title' }, fields: { title: f.text('Titel'), when: f.daterange('Wann') }, showUntil: { field: 'when' } }) },
  }))
  // The notices as DatedNotices draws them: a change that holds today (also with a day button), then the waiting one.
  const DatedNotices = { template: `<div data-test="dated-notices">
    <div data-notice="h" data-from="2026-11-01" data-holds><button id="dated-day-h-open">Tage ändern</button></div>
    <div data-notice="w" data-from="2099-03-05"><button id="dated-cancel-w-open">Änderung aufheben</button><button id="dated-day-w-open">Tag ändern</button></div>
  </div>` }
  test.each([
    ['day', { changes: [{ from: '2099-03-05', fields: ['title'] }] }, 'dated-day-w-open'],
    // Nothing waits any more: the focus stays where it was.
    ['day', {}, undefined],
  ])('?do=%s', async (wanted, extra, focused) => {
    const replace = vi.fn()
    vi.stubGlobal('useRoute', () => ({ query: { do: wanted, lang: 'de' } }))
    vi.stubGlobal('useRouter', () => ({ replace }))
    const entry = { _id: 'e1', brick: 'events', kind: 'item', order: 0, data: { title: { de: 'Herbstfest' }, when: { from: '2099-01-01', to: '2099-12-31' } }, rev: 3, fieldRevs: {}, lifeRev: 2, prints: {}, ...extra } as const
    const wrapper = mount(EntryEditor, {
      attachTo: document.body,
      props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant' }, schema: events, brickKey: 'events', brick: events.bricks.events!, entry, canRemove: false },
      global: { stubs: { EntryFields: true, PreviewPane: true, NuxtLink: true, DatedNotices } },
    })
    await flushPromises()
    expect(document.activeElement?.id || undefined).toBe(focused)
    expect(replace).toHaveBeenCalledWith({ query: { lang: 'de' } })
    wrapper.unmount()
    vi.stubGlobal('useRoute', () => ({ query: {} }))
  })
})

// Wrong behaviour caught: "Auf der Website zeigen" shows for an entry that is not online (the website view would not
// show it), opens the website view on a phone (which has only the one line there) instead of the public page, or
// loses the entry, so the view opens with nothing selected.
test.each([
  ['an online entry from 768 px opens the website view with it selected', 'live', 1024, { href: '/s/restaurant/website?path=%2F&locale=de&entry=e1' }],
  ['an online entry on a phone opens the public page in a new tab', 'live', 375, { href: 'https://restaurant.test/', target: '_blank' }],
  ['a draft has no link', 'draft', 1024, undefined],
] as const)('%s', async (_name, state, width, link) => {
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    return { matches: !min || width >= Number(min[1]), media: query, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList
  })
  const entry = { _id: 'e1', brick: 'blog', kind: 'item', order: 0, data: { title: { de: 'Herbstfest' } }, rev: 3, fieldRevs: {}, lifeRev: 2, prints: {}, state } as const
  const wrapper = mount(EntryEditor, {
    props: { site: { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1, name: 'Restaurant', release: 1 }, schema, brickKey: 'blog', brick: schema.bricks.blog!, entry, canRemove: false },
    global: { stubs: { EntryFields: true, PreviewPane: true, DatedNotices: true } },
  })
  // The screen width counts once mounted (before, the editor assumes a wide one).
  await flushPromises()
  const found = wrapper.findAll('a').find((a) => a.text().startsWith('Auf der Website zeigen'))
  expect(found && { href: found.attributes('href'), ...(found.attributes('target') ? { target: found.attributes('target') } : {}) }).toEqual(link)
  wrapper.unmount()
  media.mockRestore()
})
