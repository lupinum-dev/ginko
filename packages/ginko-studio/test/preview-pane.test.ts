// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'
import { computed, ref } from 'vue'
import type { Bundle, Schema } from '@lupinum/ginko/internal'
import PreviewPane from '../app/components/PreviewPane.vue'
import { ICONS } from '../app/components/fields/icons'
import { focusText, previewPageOf } from '../app/utils/previewPage'

afterEach(() => vi.useRealTimers())

// Wrong behaviour caught: a site that never answers (down, refuses framing, no preview route) leaves an empty white box.
test('a preview that never gets ready says so after 8 s and links to the website', async () => {
  vi.useFakeTimers()
  const site = { slug: 'restaurant', url: 'https://linde.test', previewOrigins: [], schemaRev: 1, contentRev: 1 }
  const wrapper = mount(PreviewPane, { props: { site, schema: { locales: ['de'], timeZone: 'Europe/Vienna', bricks: {} } as unknown as Schema, entries: [], locale: 'de', path: '/speisekarte' } })
  vi.advanceTimersByTime(7_000)
  await flushPromises()
  expect(wrapper.text()).not.toContain('Die Vorschau lädt nicht')
  vi.advanceTimersByTime(1_000)
  await flushPromises()
  expect(wrapper.text()).toContain('Die Vorschau lädt nicht. Speichern funktioniert trotzdem wie gewohnt.')
  expect(wrapper.get('a').attributes()).toMatchObject({ href: 'https://linde.test/speisekarte', target: '_blank' })
})

// Wrong behaviour caught: a dish (a brick without a route) previewed the events page, the first key of `pages` as
// Convex stores it (keys sorted), instead of the menu page; or a brick keyed like a page opened that page without
// saying so in `preview` (design V2 guess 13).
test.each([
  ['menu', 'de', '/speisekarte'],
  ['menu', 'en', '/en/menu'],
  ['notices', 'en', '/en'],
  ['gallery', 'de', '/'],
  ['gallery', 'en', '/en'],
])('the preview of a %s entry opens %s %s', (brick, locale, page) => {
  const schema = {
    locales: ['de', 'en'],
    pages: { events: { de: '/veranstaltungen', en: '/en/events' }, gallery: { de: '/galerie' }, start: { de: '/', en: '/en' }, lunch: { de: '/mittagsmenue' }, menu: { de: '/speisekarte', en: '/en/menu' } },
    bricks: {
      notices: { kind: 'collection', fields: {} },
      lunch: { kind: 'single', preview: 'lunch', fields: {} },
      menu: { kind: 'collection', preview: 'menu', fields: {} },
      gallery: { kind: 'single', fields: {} },
    },
  } as unknown as Schema
  expect(previewPageOf(schema, brick, locale)).toBe(page)
})

// Wrong behaviour caught: the page shows Markdown without its marks, one paragraph per element, so the raw source is
// found nowhere; a choice key or a number found as a word in another text would outline the wrong place.
test.each([
  ['text', { de: 'Wiener Schnitzel', en: 'Schnitzel' }, 'Wiener Schnitzel'],
  ['markdown', { de: '::hero\n## Unser **Garten**\n\nSeit 1890' }, 'Unser Garten'],
  ['longtext', 'Frisch vom Markt.\nJeden Tag.', 'Frisch vom Markt.'],
  ['markdown', { de: 'Siehe [die Karte](/speisekarte).' }, 'Siehe die Karte.'],
  ['choice', 'vegan', ''],
  ['number', 12, ''],
])('a focused %s field is outlined by %j', (type, value, text) => {
  expect(focusText(type, value, 'de')).toBe(text)
})

// The frame fed by a ready bundle (the website view). Wrong behaviour caught: the frame gets a bundle built from entries
// instead of the one given (a draft would show), the site is not told to follow links or which marks to draw, a click on
// a mark or a page the frame went to never reaches the page that holds the pane, or the frame reloads when it only
// followed a link.
test('a pane fed by a ready bundle sends it with follow and the marks, and reports marks and pages', async () => {
  vi.useFakeTimers()
  const site = { slug: 'restaurant', url: 'https://restaurant.test', previewOrigins: [], schemaRev: 1, contentRev: 1 }
  const online = (rev: number) => ({ format: 4, schemaRev: 1, contentRev: rev, locale: 'de', bricks: {} }) as unknown as Bundle
  const schema = { locales: ['de'], timeZone: 'Europe/Vienna', bricks: {} } as unknown as Schema
  const wrapper = mount(PreviewPane, { props: { site, schema, entries: undefined, locale: 'de', path: '/', online: online(1), follow: true, marks: { on: true, bricks: ['menu'] } } })
  const frame = wrapper.get('iframe').element
  const source = new MessageChannel().port1
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
  Object.defineProperty(frame, 'contentWindow', { value: source })
  const src = frame.getAttribute('src')!
  const session = new URL(src).searchParams.get('session')
  const from = (data: object) => window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://restaurant.test', data: { session, ...data } }))
  const sent = () => post.mock.calls.map(([m]) => m as Record<string, unknown>)

  from({ type: 'ginko:ready', can: ['marks'] })
  await flushPromises()
  expect(sent()).toEqual([
    { type: 'ginko:preview', session, site: 'restaurant', locale: 'de', bundle: online(1), follow: true },
    { type: 'ginko:marks', session, site: 'restaurant', on: true, bricks: ['menu'] },
  ])
  expect(wrapper.emitted('ready')).toEqual([[['marks']]])

  // What is online changed (a save went live): the new bundle goes to the same frame.
  await wrapper.setProps({ online: online(2) })
  await vi.advanceTimersByTimeAsync(300)
  expect(sent().at(-1)).toMatchObject({ type: 'ginko:preview', bundle: online(2) })
  await wrapper.setProps({ marks: { on: true, bricks: ['menu'], selected: 'menu-1' } })
  expect(sent().at(-1)).toEqual({ type: 'ginko:marks', session, site: 'restaurant', on: true, bricks: ['menu'], selected: 'menu-1' })

  from({ type: 'ginko:mark', id: 'menu-1' })
  from({ type: 'ginko:at', path: '/speisekarte', marks: 2 })
  await flushPromises()
  expect([wrapper.emitted('mark'), wrapper.emitted('at')]).toEqual([[['menu-1']], [['/speisekarte', 2]]])
  // The header names the page the frame went to; the frame is the same one (no reload, no new session).
  await wrapper.setProps({ path: '/speisekarte' })
  expect([wrapper.get('header').text().includes('/speisekarte'), wrapper.get('iframe').attributes('src')]).toEqual([true, src])

  // A message from another origin, or from another window with the site's origin (a page script, another frame), does
  // nothing: no panel opens, the address keeps its page.
  window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://other.example', data: { session, type: 'ginko:mark', id: 'menu-2' } }))
  window.dispatchEvent(new MessageEvent('message', { source: new MessageChannel().port1, origin: 'https://restaurant.test', data: { session, type: 'ginko:at', path: '/kontakt', marks: 0 } }))
  await flushPromises()
  expect([wrapper.emitted('mark')?.length, wrapper.emitted('at')?.length]).toEqual([1, 1])

  // Another language (V4): the pane only reports it; the page's new path and locale load the frame once, in that language.
  from({ type: 'ginko:navigate', path: '/en/menu' })
  await flushPromises()
  expect([wrapper.emitted('navigate'), wrapper.get('iframe').attributes('src')]).toEqual([[['/en/menu']], src])
  await wrapper.setProps({ path: '/en/menu', locale: 'en' })
  const next = new URL(wrapper.get('iframe').attributes('src')!).searchParams
  expect([next.get('path'), next.get('locale'), next.get('session') !== session]).toEqual(['/en/menu', 'en', true])
})

// Wrong behaviour caught: the bundle the pane builds from the entries and the form has no drawings, so an icon just
// picked (not saved) or a draft's icon draws nothing on the preview page, though `<GinkoIcon>` draws it once online.
test('a built bundle carries the drawings of the icons its entries and the form use', async () => {
  vi.useFakeTimers()
  const site = { slug: 'gaertnerei', url: 'https://gaertnerei.test', previewOrigins: [], schemaRev: 1, contentRev: 1 }
  const schema = {
    locales: ['de'], timeZone: 'Europe/Vienna', week: { firstDay: 'mo', workdays: ['mo'] },
    bricks: { services: { kind: 'collection', label: 'Leistungen', order: { field: 'manual', direction: 'asc' }, fields: { icon: { type: 'text', label: 'Symbol', format: 'icon', optional: true } } } },
  } as unknown as Schema
  const entries = [
    { _id: 'beratung', bundleId: 'services/beratung', brick: 'services', order: 1, data: { icon: 'lucide:sprout' }, prints: {} },
    { _id: 'pflege', bundleId: 'services/pflege', brick: 'services', order: 2, data: { icon: 'docs:github' }, prints: {} },
  ]
  const asked: string[][] = []
  const known = ref<Record<string, { body: string; viewBox: string }> | undefined>(undefined)
  const drawings = (names: () => string[]) => computed(() => { asked.push(names()); return known.value })
  const wrapper = mount(PreviewPane, {
    props: { site, schema, entries: entries as never, editing: { brick: 'services', entry: 'pflege', data: { icon: 'leaf' }, fields: ['icon'] }, locale: 'de', path: '/' },
    global: { provide: { [ICONS as symbol]: { find: () => computed(() => undefined), drawings } } },
  })
  const frame = wrapper.get('iframe').element
  const source = new MessageChannel().port1
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
  Object.defineProperty(frame, 'contentWindow', { value: source })
  const session = new URL(frame.getAttribute('src')!).searchParams.get('session')
  window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://gaertnerei.test', data: { session, type: 'ginko:ready', can: [] } }))
  await flushPromises()
  // The names asked for: the stored `lucide:sprout` and the picked `leaf` (it replaced `docs:github`, which is never asked).
  expect(asked.at(-1)).toEqual(['leaf', 'sprout'])
  const leaf = { body: '<path d="leaf"/>', viewBox: '0 0 24 24' }
  const sprout = { body: '<path d="sprout"/>', viewBox: '0 0 24 24' }
  known.value = { leaf, sprout }
  await vi.advanceTimersByTimeAsync(300)
  const last = post.mock.calls.at(-1)![0] as { bundle: Bundle }
  expect(last.bundle.icons).toEqual({ leaf, sprout })
})

// Wrong behaviour caught (D162): the preview names entries by their Convex id while the website's own bundle names them
// `<brick>/<name>`, so a page that finds an entry or a ref by id shows nothing in the preview.
test('a built bundle names the entries by their bundle id, the form\'s new entry as new', async () => {
  vi.useFakeTimers()
  const site = { slug: 'gaertnerei', url: 'https://gaertnerei.test', previewOrigins: [], schemaRev: 1, contentRev: 1 }
  const schema = {
    locales: ['de'], timeZone: 'Europe/Vienna', week: { firstDay: 'mo', workdays: ['mo'] },
    bricks: { services: { kind: 'collection', label: 'Leistungen', order: { field: 'manual', direction: 'asc' }, fields: { title: { type: 'text', label: 'Titel', translate: false } } } },
  } as unknown as Schema
  const entries = [
    { _id: 'k7beratung', bundleId: 'services/beratung', brick: 'services', order: 1, data: { title: 'Beratung' }, prints: {} },
    { _id: 'k7pflege', bundleId: 'services/pflege', brick: 'services', order: 2, data: { title: 'Pflege' }, prints: {} },
  ]
  const wrapper = mount(PreviewPane, { props: { site, schema, entries: entries as never, editing: { brick: 'services', data: { title: 'Neu' }, fields: ['title'] }, locale: 'de', path: '/' } })
  const frame = wrapper.get('iframe').element
  const source = new MessageChannel().port1
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
  Object.defineProperty(frame, 'contentWindow', { value: source })
  const session = new URL(frame.getAttribute('src')!).searchParams.get('session')
  window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://gaertnerei.test', data: { session, type: 'ginko:ready', can: [] } }))
  await flushPromises()
  await vi.advanceTimersByTimeAsync(300)
  const last = post.mock.calls.at(-1)![0] as { bundle: Bundle }
  const services = last.bundle.bricks.services as { items: { id: string }[] }
  expect(services.items.map((i) => i.id).sort()).toEqual(['new', 'services/beratung', 'services/pflege'])
})

// Wrong behaviour caught: a cleared optional field has no key in the form's values, so the stored value showed through
// on the preview page (a cleared note or icon stayed) until the entry was saved.
test.each([
  ['note', { icon: 'lucide:sprout', note: { de: 'Nur mit Termin' } }, { icon: 'lucide:sprout' }, { icon: 'lucide:sprout' }, ['sprout']],
  ['icon', { icon: 'lucide:sprout', note: { de: 'Nur mit Termin' } }, { note: { de: 'Nur mit Termin' } }, { note: 'Nur mit Termin' }, []],
])('a cleared %s does not show its stored value in the preview', async (_field, stored, typed, shown, icons) => {
  vi.useFakeTimers()
  const site = { slug: 'gaertnerei', url: 'https://gaertnerei.test', previewOrigins: [], schemaRev: 1, contentRev: 1 }
  const schema = {
    locales: ['de'], timeZone: 'Europe/Vienna', week: { firstDay: 'mo', workdays: ['mo'] },
    bricks: { services: { kind: 'collection', label: 'Leistungen', order: { field: 'manual', direction: 'asc' }, fields: {
      icon: { type: 'text', label: 'Symbol', format: 'icon', optional: true },
      note: { type: 'text', label: 'Hinweis', optional: true },
    } } },
  } as unknown as Schema
  const entries = [{ _id: 'pflege', bundleId: 'services/pflege', brick: 'services', order: 1, data: stored, prints: {} }]
  const asked: string[][] = []
  const drawings = (names: () => string[]) => computed(() => { asked.push(names()); return undefined })
  const wrapper = mount(PreviewPane, {
    props: { site, schema, entries: entries as never, editing: { brick: 'services', entry: 'pflege', data: typed, fields: ['icon', 'note'] }, locale: 'de', path: '/' },
    global: { provide: { [ICONS as symbol]: { find: () => computed(() => undefined), drawings } } },
  })
  const frame = wrapper.get('iframe').element
  const source = new MessageChannel().port1
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
  Object.defineProperty(frame, 'contentWindow', { value: source })
  const session = new URL(frame.getAttribute('src')!).searchParams.get('session')
  window.dispatchEvent(new MessageEvent('message', { source, origin: 'https://gaertnerei.test', data: { session, type: 'ginko:ready', can: [] } }))
  await flushPromises()
  const last = post.mock.calls.at(-1)![0] as { bundle: Bundle }
  // The page gets the typed values only; the icons asked for follow them (the `withIcons` wrap still runs).
  expect((last.bundle.bricks.services as { items: { data: unknown }[] }).items.map((item) => item.data)).toEqual([shown])
  expect(asked.at(-1)).toEqual(icons)
})
