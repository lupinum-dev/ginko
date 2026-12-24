// @vitest-environment happy-dom
// The docs navigation tree (NavTree): what it shows and which move it sends. The German catalog is the real one;
// Nuxt's auto-imports become globals, Convex is replaced by the rows below, the write by a spy.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import { collection, defineSite, f } from '@lupinum/ginko/internal'
import { serializeSchema, type CollectionBrick } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import NavTree from '../app/components/NavTree.vue'

const { computed, nextTick, ref, watch } = vue
Object.entries({ computed, nextTick, ref, watch, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const brick = serializeSchema(defineSite({
  site: 'docs', name: 'Docs', url: 'https://docs.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: {},
  bricks: { docs: collection({ listing: { title: 'title' }, tree: { parent: 'parent', section: 'section', tab: 'tab' }, label: 'Doku', max: 100, order: 'manual', fields: { title: f.text('Titel'), section: f.text('Abschnitt', { optional: true }), tab: f.text('Reiter', { optional: true }), parent: f.ref('Über', { to: 'docs', optional: true }), slug: f.slug('Adresse', { from: 'title' }) } }) },
})).bricks.docs as CollectionBrick

type Row = { _id: string; rev?: number; state?: string; parent?: string; section?: string; tab?: string }
const data = ref<unknown>()
const pages = (rows: Row[]) => {
  data.value = rows.map((r) => ({
    id: r._id, ...(r.parent ? { parent: r.parent } : {}), ...(r.section ? { section: r.section } : {}), ...(r.tab ? { tab: r.tab } : {}), ...(r.state === 'draft' ? { draft: true } : {}),
    rev: r.rev ?? 3, state: r.state ?? 'live', publishAt: null, title: r._id, label: null, badge: null, sectionLabel: r.section ?? null, tabLabel: r.tab ?? null,
  }))
}
const placeEntry = vi.fn(async () => true)
const setHeading = vi.fn(async () => true)
const navigateTo = vi.fn()
vi.stubGlobal('useConvexQuery', () => ({ data, error: ref() }))
vi.stubGlobal('useOps', () => ({ placeEntry, setHeading }))
vi.stubGlobal('useToast', () => ({ show: vi.fn() }))
vi.stubGlobal('useRoute', () => ({ query: {} }))
vi.stubGlobal('navigateTo', navigateTo)
const mounted: { unmount: () => void }[] = []
afterEach(() => { placeEntry.mockClear(); setHeading.mockClear(); navigateTo.mockClear(); mounted.splice(0).forEach((w) => w.unmount()) })

const view = async (rows: Row[]) => {
  pages(rows)
  const wrapper = mount(NavTree, {
    props: { slug: 'docs', brickKey: 'docs', brick, canArrange: true, canCreate: true, language: 'de' },
    global: { stubs: { NuxtLink: { inheritAttrs: true, template: '<a><slot /></a>' } } },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}
const order = (wrapper: Awaited<ReturnType<typeof view>>) => wrapper.findAll('[data-tree-row]').map((r) => r.attributes('data-tree-row'))
const alt = (wrapper: Awaited<ReturnType<typeof view>>, id: string, key: string) => wrapper.find(`[data-tree-link="${id}"]`).trigger('keydown', { key, altKey: true })

// Wrong behaviour caught: the tree shows the stored list instead of the website, so a page nested under one of another
// section appears in the wrong section, a live page whose parent is still a draft (top level on the website) looks
// fine, and a draft's heading (not on the website) groups the live pages after it, or is not seen at all, so a heading
// just started on a new page looks lost.
test('shows pages where the website shows them, flags a live page under a draft parent and shows a draft\'s heading as waiting', async () => {
  const wrapper = await view([
    { _id: 'intro', section: 'Start' }, { _id: 'errors' }, { _id: 'auth', section: 'Anleitungen' },
    { _id: 'budget', parent: 'errors' }, { _id: 'limits', state: 'draft' }, { _id: 'rate', parent: 'limits' },
    { _id: 'soon', state: 'draft', section: 'Bald' }, { _id: 'paging' },
  ])
  expect(order(wrapper)).toEqual(['intro', 'errors', 'budget', 'auth', 'limits', 'rate', 'soon', 'paging'])
  expect(wrapper.findAll('h3').map((h) => h.text())).toEqual(['Start', 'Anleitungen'])
  expect(wrapper.find('[data-tree-row="rate"]').text()).toContain('Auf der Website auf der obersten Ebene, bis „limits“ veröffentlicht ist.')
  expect(wrapper.findAll('[data-tree-waiting]').map((w) => w.text())).toEqual(['BaldAbschnitt · erscheint, sobald „soon“ veröffentlicht ist'])
  expect(wrapper.find('[data-tree-waiting] + li').attributes('data-tree-row')).toBe('soon')
  expect(['limits', 'soon', 'intro'].map((id) => wrapper.find(`[data-tree-row="${id}"]`).text().includes('Entwurf'))).toEqual([true, true, false])
  expect(wrapper.find('[data-tree-row="budget"]').text()).not.toContain('Steht woanders')
})

// Wrong behaviour caught: Alt+↓ on the last page of a section swaps it behind the next heading's first page instead of
// making it the first page under that heading, sends a stale revision, or Undo puts it somewhere else.
test('Alt+↓ on the last page of a section makes it first under the next heading; Undo puts it back', async () => {
  const wrapper = await view([{ _id: 'intro', section: 'Start' }, { _id: 'setup', rev: 7 }, { _id: 'auth', section: 'Anleitungen' }, { _id: 'paging' }])
  await alt(wrapper, 'setup', 'ArrowDown')
  expect(placeEntry).toHaveBeenCalledWith('setup', 7, { before: 'auth' }, expect.objectContaining({ message: '„setup“ ist jetzt in „Anleitungen“.' }))
  const undo = (placeEntry.mock.calls[0] as unknown as [string, number, unknown, { undo: () => Promise<void> }])[3].undo
  pages([{ _id: 'intro', section: 'Start' }, { _id: 'setup', rev: 8, section: 'Anleitungen' }, { _id: 'auth' }, { _id: 'paging' }])
  await flushPromises()
  await undo()
  expect(placeEntry).toHaveBeenLastCalledWith('setup', 8, { after: 'intro' })
})

// Wrong behaviour caught: moving the only page under a heading silently removes that heading from the website, or
// then offers an Undo that cannot bring the heading back.
test('moving the only page under a heading asks first, moves only after the yes, and offers no Undo', async () => {
  const wrapper = await view([{ _id: 'a', section: 'Start' }, { _id: 'b' }, { _id: 'c', section: 'Mehr' }])
  await alt(wrapper, 'c', 'ArrowUp')
  await flushPromises()
  expect(placeEntry).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('„c“ ist die einzige Seite unter „Mehr“.')
  const yes = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Verschieben und Überschrift entfernen'))!
  yes.click()
  await flushPromises()
  expect(placeEntry).toHaveBeenCalledWith('c', 3, { after: 'b' }, expect.anything())
  expect((placeEntry.mock.calls[0] as unknown as [string, number, unknown, { undo?: unknown }])[3].undo).toBeUndefined()
})

// Wrong behaviour caught: dropping a page onto the middle of another puts it next to that page instead of inside it.
test('dropping onto the middle of a page puts the dragged page inside it, after its subpages', async () => {
  const wrapper = await view([{ _id: 'auth' }, { _id: 'keys', parent: 'auth' }, { _id: 'paging' }])
  const target = wrapper.find('[data-tree-row="auth"]')
  ;(target.element as HTMLElement).getBoundingClientRect = () => ({ top: 0, height: 40, bottom: 40, left: 0, right: 300, width: 300, x: 0, y: 0, toJSON: () => ({}) })
  // Collapsed, so the lower part of the row is "inside" too (an open row's lower part means its first subpage).
  await wrapper.find('[data-tree-row="auth"] button[tabindex="-1"]').trigger('click')
  await wrapper.find('[data-tree-row="paging"]').trigger('dragstart', { dataTransfer: { setData: () => {}, effectAllowed: '' } })
  await wrapper.find('[data-tree-row="auth"]').trigger('dragover', { clientX: 50, clientY: 20 })
  await wrapper.find('section > div.rounded-xl').trigger('drop')
  expect(placeEntry).toHaveBeenCalledWith('paging', 3, { parent: 'auth', after: 'keys' }, expect.anything())
})

// Wrong behaviour caught: a drop on the empty part of the list moves the page to the last row it passed over.
test('a drop away from rows and headings moves nothing', async () => {
  const wrapper = await view([{ _id: 'auth' }, { _id: 'paging' }])
  await wrapper.find('[data-tree-row="paging"]').trigger('dragstart', { dataTransfer: { setData: () => {}, effectAllowed: '' } })
  await wrapper.find('[data-tree-row="auth"]').trigger('dragover', { clientX: 50, clientY: 5 })
  const list = wrapper.find('section > div.rounded-xl')
  await list.trigger('dragover')
  await list.trigger('drop')
  expect(placeEntry).not.toHaveBeenCalled()
})

// Wrong behaviour caught: a keyboard user cannot open or close a page's subpages (only a mouse reaches the arrow).
test('→ opens a closed page, ← closes it', async () => {
  const wrapper = await view([{ _id: 'auth' }, { _id: 'keys', parent: 'auth' }])
  await wrapper.find('[data-tree-row="auth"] button[tabindex="-1"]').trigger('click')
  expect(order(wrapper)).toEqual(['auth'])
  await wrapper.find('[data-tree-link="auth"]').trigger('keydown', { key: 'ArrowRight' })
  expect(order(wrapper)).toEqual(['auth', 'keys'])
  await wrapper.find('[data-tree-link="auth"]').trigger('keydown', { key: 'ArrowLeft' })
  expect(order(wrapper)).toEqual(['auth'])
})

// The dialog of "New section" / "New tab" (teleported to the body): its fields by id, and its form.
const field = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!
const type = async (id: string, text: string) => { const el = field<HTMLInputElement>(id); el.value = text; el.dispatchEvent(new Event('input')); await flushPromises() }
const choose = async (value: string) => { const el = field<HTMLSelectElement>('heading-start'); el.value = value; el.dispatchEvent(new Event('change')); await flushPromises() }
const submit = async () => { field('heading-name').closest('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await flushPromises() }
const openDialog = async (wrapper: Awaited<ReturnType<typeof view>>, kind: 'section' | 'tab') => { (wrapper.vm as unknown as { startHeading: (kind: 'section' | 'tab') => void }).startHeading(kind); await flushPromises() }

// Wrong behaviour caught: the first tab is written to one page only. The website shows tabs from two and puts the
// pages before the first tab into it, so that one tab shows nowhere and "New tab" looks broken.
test('the first tab also names the pages before it, on the first page of the website, so that two tabs exist', async () => {
  const wrapper = await view([{ _id: 'old', state: 'draft' }, { _id: 'a', section: 'Start' }, { _id: 'b' }, { _id: 'c' }, { _id: 'd' }])
  await openDialog(wrapper, 'tab')
  // The first live page takes the name for the pages before, so it cannot start the new tab.
  expect([...field<HTMLSelectElement>('heading-start').options].map((o) => o.value)).toEqual(['', 'old', 'b', 'c', 'd', '+new'])
  await type('heading-name', 'Vertiefung')
  await choose('c')
  expect(document.body.textContent).toContain('Dazu gehören dann: „c“, „d“.')
  await submit()
  expect(setHeading).not.toHaveBeenCalled()
  await type('heading-lead', 'Grundlagen')
  await submit()
  expect(setHeading.mock.calls).toEqual([['a', 3, 'tab', 'de', 'Grundlagen'], ['c', 3, 'tab', 'de', 'Vertiefung', 'Reiter „Vertiefung“ beginnt mit „c“.']])
})

// Wrong behaviour caught: the tree promises a tab the website will not show (one tab alone shows nowhere), or hides
// that tab, so its owner sees nothing after starting it. With a tab that waits, the first page can start the second.
test('a tab that is alone is shown with the reason, and a waiting tab says when it needs a second one', async () => {
  const lone = await view([{ _id: 'a' }, { _id: 'b', tab: 'Eins' }])
  expect(lone.find('[data-tree-lone-tab]').text()).toBe('EinsEin Reiter allein erscheint auf der Website nicht. Mit einem zweiten Reiter werden beide angezeigt.')
  const waiting = await view([{ _id: 'a' }, { _id: 'n', state: 'draft', tab: 'Neu' }])
  expect(waiting.find('[data-tree-waiting]').text()).toBe('NeuReiter · erscheint, sobald „n“ veröffentlicht ist und es einen zweiten Reiter gibt')
  await openDialog(waiting, 'tab')
  expect(field('heading-lead')).toBeNull()
  expect([...field<HTMLSelectElement>('heading-start').options].map((o) => o.value)).toEqual(['', 'a', '+new'])
  // The draft keeps its own tab once it is published, so it is not counted to the new one.
  await choose('a')
  expect(document.body.textContent).toContain('Dazu gehören dann: „a“.')
  const both = await view([{ _id: 'a', tab: 'Eins' }, { _id: 'n', state: 'draft', tab: 'Neu' }])
  expect(both.find('[data-tree-waiting]').text()).toBe('NeuReiter · erscheint, sobald „n“ veröffentlicht ist')
})

// Wrong behaviour caught: with tabs on the website a second name is asked again (and written over the first tab), or a
// section for a page that does not exist yet loses its heading on the way to the new-page form.
test('a section with a new page sends its place and its heading to the new-page form; no second name once tabs exist', async () => {
  const wrapper = await view([{ _id: 'a', tab: 'Eins' }, { _id: 'b', section: 'Mehr' }, { _id: 'c', tab: 'Zwei' }])
  await openDialog(wrapper, 'tab')
  expect(field('heading-lead')).toBeNull()
  await openDialog(wrapper, 'section')
  // "b" starts a section already; "c" is in the other tab but a top-level page all the same.
  expect([...field<HTMLSelectElement>('heading-start').options].map((o) => o.value)).toEqual(['', 'a', 'c', '+new'])
  await type('heading-name', 'Anhang')
  await choose('+new')
  await submit()
  expect(setHeading).not.toHaveBeenCalled()
  expect(navigateTo).toHaveBeenCalledWith({ path: '/s/docs/all/docs/new', query: { place: '{"after":"b"}', heading: '{"field":"section","text":"Anhang","locale":"de"}' } })
})
