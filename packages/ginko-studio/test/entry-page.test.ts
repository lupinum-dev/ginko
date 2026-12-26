// @vitest-environment happy-dom
// The page of one entry (Alles bearbeiten → an entry). The German catalog is the real one; Nuxt's auto-imports
// become globals, Convex and the editor are replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import { collection, defineSite, f } from '@lupinum/ginko/internal'
import { serializeSchema } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import { shownLabel } from '../app/utils/labels'
import { useKeptEntry } from '../app/composables/useKeptEntry'
import { localDraftKey, writeLocalDraft } from '../app/composables/useLocalDraft'
import { allAccess } from '../app/composables/useAll'
import EntryPage from '../app/pages/s/[site]/all/[brick]/[entry].vue'

const { computed, defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, Suspense, watch } = vue
Object.entries({ computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, useI18n, useKeptEntry, shownLabel }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

const schema = serializeSchema(defineSite({
  site: 'restaurant', name: 'Restaurant', url: 'https://restaurant.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: { dishes: collection({ label: 'Gerichte', max: 500, order: 'manual', listing: { title: 'title' }, fields: { title: f.text('Name') } }) },
}))
const brick = schema.bricks.dishes!

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('useRoute', () => ({ params: { site: 'restaurant', brick: 'dishes', entry: 'e1' }, query: {} }))
vi.stubGlobal('useStudioSite', () => ({ shown: (label: string) => label }))
vi.stubGlobal('useOps', () => ({}))
vi.stubGlobal('useConvexAuth', () => ({ user: ref({ id: 'u1' }) }))
vi.stubGlobal('useSiteData', async () => ({ slug: ref('restaurant'), schema: ref(schema), site: ref({ slug: 'restaurant' }), main: ref('de') }))
vi.stubGlobal('allAccess', () => ({ editable: computed(() => [['dishes', brick]]), tasksFor: () => ({ all: true }) }))
// entries.get answers a removed entry with `deleted` (the trash still holds it).
vi.stubGlobal('useConvexQuery', () => ({ data: ref({ _id: 'e1', brick: 'dishes', rev: 4, lifeRev: 2, deleted: true, state: 'live', data: { title: { de: 'Saibling' } } }), error: ref() }))

// Wrong behaviour caught: after a reload the page said only "Diesen Eintrag gibt es nicht (mehr)." and hid the
// unsaved input this browser still held for the removed entry; only the live case offered to restore or copy it out.
test('a removed entry opened again with unsaved input in this browser opens in the editor as removed', async () => {
  writeLocalDraft(localDraftKey('restaurant', 'u1', 'e1'), { v: 1, savedAt: Date.now(), baseRev: 4, locale: 'de', fields: { title: { de: 'Saibling gebeizt' } } })
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(EntryPage) }) }), {
    global: { stubs: { AllShell: { template: '<div><slot /></div>' }, EntryEditor: { name: 'EntryEditor', props: ['entry', 'removed'], template: '<div />' } } },
  })
  await flushPromises()
  expect(wrapper.text()).not.toContain('Diesen Eintrag gibt es nicht (mehr).')
  const editor = wrapper.findComponent({ name: 'EntryEditor' })
  expect(editor.props('removed')).toBe(true)
  expect(editor.props('entry')).toMatchObject({ _id: 'e1', deleted: true })
})

// Wrong behaviour caught: right after "Gericht hinzufügen" the author lands on the new dish and finds a form without
// fields and a dead Speichern, because staff without an edit task could change nothing, not even what they wrote.
test.each([
  { own: true, tasks: { save: 'dishes.add', fields: undefined } },
  { own: false, tasks: { save: undefined, fields: [] } },
])('staff with only a create task change an entry they created with it, every field (own: $own)', async ({ own, tasks }) => {
  const staffBrick = { ...brick, tasks: [{ id: 'add', label: 'Gericht hinzufügen', kind: 'create' as const }] }
  vi.stubGlobal('allAccess', allAccess)
  vi.stubGlobal('useSiteData', async () => ({
    slug: ref('restaurant'), schema: ref({ ...schema, bricks: { dishes: staffBrick } }), site: ref({ slug: 'restaurant' }), main: ref('de'),
    isManager: ref(false), bricks: ref([['dishes', staffBrick]]), may: (key: string, task: { id: string }) => key === 'dishes' && task.id === 'add', needsYes: () => false,
  }))
  vi.stubGlobal('useConvexQuery', () => ({ data: ref({ _id: 'e1', brick: 'dishes', rev: 1, lifeRev: 1, state: 'live', data: { title: { de: 'Saibling' } }, ...(own ? { own } : {}) }), error: ref() }))
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(EntryPage) }) }), {
      global: { stubs: { AllShell: { template: '<div><slot /></div>' }, EntryEditor: { name: 'EntryEditor', props: ['entry', 'tasks'], template: '<div />' } } },
    })
    await flushPromises()
    expect(wrapper.findComponent({ name: 'EntryEditor' }).props('tasks')).toMatchObject({ ...tasks, create: 'dishes.add' })
  } finally {
    vi.stubGlobal('allAccess', () => ({ editable: computed(() => [['dishes', brick]]), tasksFor: () => ({ all: true }) }))
    vi.stubGlobal('useSiteData', async () => ({ slug: ref('restaurant'), schema: ref(schema), site: ref({ slug: 'restaurant' }), main: ref('de') }))
  }
})

// Wrong behaviour caught: "New section" with a new page (NavTree) loses its heading on the way: the page is made and
// placed, but the section is never started, or it is started before the page is at its place.
test('a new page made for a new section is placed, then starts the heading its address names', async () => {
  const calls: unknown[][] = []
  const navigateTo = vi.fn()
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useRoute', () => ({ params: { site: 'restaurant', brick: 'dishes', entry: 'new' }, query: { place: '{"after":"e7"}', heading: '{"field":"section","text":"Anhang","locale":"de"}' } }))
  vi.stubGlobal('useOps', () => ({ placeEntry: async (...args: unknown[]) => { calls.push(['place', ...args]); return true }, setHeading: async (...args: unknown[]) => { calls.push(['heading', ...args]); return true } }))
  vi.stubGlobal('useConvexQuery', () => ({ data: ref(null), error: ref() }))
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(EntryPage) }) }), {
      global: { stubs: { AllShell: { template: '<div><slot /></div>' }, EntryEditor: { name: 'EntryEditor', emits: ['created'], template: '<div />' } } },
    })
    await flushPromises()
    wrapper.findComponent({ name: 'EntryEditor' }).vm.$emit('created', 'e9')
    await flushPromises()
    expect(calls).toEqual([['place', 'e9', 1, { after: 'e7' }], ['heading', 'e9', 1, 'section', 'de', 'Anhang']])
    expect(navigateTo).toHaveBeenCalledWith('/s/restaurant/all/dishes/e9', { replace: true })
  } finally {
    vi.stubGlobal('useRoute', () => ({ params: { site: 'restaurant', brick: 'dishes', entry: 'e1' }, query: {} }))
    vi.stubGlobal('useOps', () => ({}))
  }
})

// Slice 4, R2. Wrong behaviour caught: after a no to their add, a person with only the add task finds no way to delete
// the draft in the editor (the server allows it); or the editor offers it for an entry the server would refuse.
test.each([
  { removeWith: 'dishes.add', canRemove: true },
  { removeWith: undefined, canRemove: false },
])('staff with only a create task get the remove action when the read names the task for it ($removeWith)', async ({ removeWith, canRemove }) => {
  const staffBrick = { ...brick, tasks: [{ id: 'add', label: 'Gericht hinzufügen', kind: 'create' as const }] }
  vi.stubGlobal('allAccess', allAccess)
  vi.stubGlobal('useSiteData', async () => ({
    slug: ref('restaurant'), schema: ref({ ...schema, bricks: { dishes: staffBrick } }), site: ref({ slug: 'restaurant' }), main: ref('de'),
    isManager: ref(false), bricks: ref([['dishes', staffBrick]]), may: (key: string, task: { id: string }) => key === 'dishes' && task.id === 'add', needsYes: () => false,
  }))
  vi.stubGlobal('useConvexQuery', () => ({ data: ref({ _id: 'e1', brick: 'dishes', rev: 1, lifeRev: 1, state: 'draft', own: true, data: { title: { de: 'Saibling' } }, ...(removeWith ? { removeWith } : {}) }), error: ref() }))
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(EntryPage) }) }), {
      global: { stubs: { AllShell: { template: '<div><slot /></div>' }, EntryEditor: { name: 'EntryEditor', props: ['entry', 'tasks', 'canRemove'], template: '<div />' } } },
    })
    await flushPromises()
    const editor = wrapper.findComponent({ name: 'EntryEditor' })
    expect(editor.props('canRemove')).toBe(canRemove)
    expect(editor.props('tasks').remove).toBe(removeWith)
  } finally {
    vi.stubGlobal('allAccess', () => ({ editable: computed(() => [['dishes', brick]]), tasksFor: () => ({ all: true }) }))
    vi.stubGlobal('useSiteData', async () => ({ slug: ref('restaurant'), schema: ref(schema), site: ref({ slug: 'restaurant' }), main: ref('de') }))
  }
})
