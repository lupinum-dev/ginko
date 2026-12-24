// @vitest-environment happy-dom
// "Mit KI verbinden": the lead's examples and each key's switch "Änderungen warten auf ein Ja". The German catalog is the real one; Nuxt's
// auto-imports become globals, and Convex is replaced.
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import { useI18n } from '#imports'
import AiPage from '../app/pages/s/[site]/ai/index.vue'

const { computed, defineComponent, h, ref, Suspense } = vue
Object.entries({ computed, ref, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('definePageMeta', () => {})
// Mounted into the page so the focus can move; each test starts with an empty page.
enableAutoUnmount(afterEach)
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useConvexConfig', () => ({ siteUrl: 'https://convex.test' }))
/** What the page sent, as [function, args]. */
const sent: [string, unknown][] = []
vi.stubGlobal('useConvexMutation', (fn: unknown) => ({ pending: ref(false), mutate: async (args: unknown) => { sent.push([String(fn), args]); return {} } }))
const keys = ref<unknown[]>([])
vi.stubGlobal('useConvexQuery', () => ({ data: keys, error: ref(undefined) }))

interface Task { id: string; kind: string; label: { de: string } }
const task = (id: string, kind: string, de: string): Task => ({ id, kind, label: { de } })
// An agency site: removing comes first in the schema, but the examples name creating and editing first.
const bricks: [string, { tasks: Task[] }][] = [
  ['team', { tasks: [task('remove', 'remove', 'Person entfernen')] }],
  ['posts', { tasks: [task('write', 'create', 'Beitrag schreiben')] }],
  ['faq', { tasks: [task('add', 'create', 'Frage hinzufügen')] }],
]
const key = (id: string, review: boolean) => ({ id, label: id, createdAt: Date.UTC(2026, 9, 1), lastUsedAt: null, revokedAt: null, review })

function mountAs(role: string, held: string[], withYes: string[]) {
  vi.stubGlobal('useSiteData', async () => ({
    slug: ref('lupinum'), schema: ref({ timeZone: 'Europe/Vienna', locales: ['de'] }), site: ref({ name: 'Lupinum' }), main: ref('de'),
    bricks: ref(bricks), role: ref(role), isManager: ref(role !== 'staff'), may: (brick: string, t: Task) => role !== 'staff' || held.includes(`${brick}.${t.id}`),
    needsYes: (brick: string, t: Task) => withYes.includes(`${brick}.${t.id}`),
  }))
  return mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(AiPage) }) }), { attachTo: document.body })
}
/** Per key row: whether its switch is on, whether it can be used, and its hint (or null); a hint the switch does not point to (aria-describedby) reads "not linked". */
const switches = (wrapper: ReturnType<typeof mountAs>) => wrapper.findAll('section[aria-labelledby="keys-title"] li').map((li) => {
  const control = li.get('[role="switch"]')
  const hint = li.find('[data-test="review-hint"]')
  return [control.attributes('aria-checked') === 'true', control.attributes('disabled') === undefined, hint.exists() ? (control.attributes('aria-describedby') === hint.attributes('id') ? hint.text() : 'not linked') : null]
})

// Wrong behaviour caught: an agency site read "zum Beispiel „Setz Heute ausgebucht“ oder „Trag das Mittagsmenü vom
// Foto ein“"; a cook switched off their own key's review, or was not told that what waits for them waits for the key.
test.each([
  {
    name: 'an owner: her own tasks as examples, and each key\'s switch as stored',
    role: 'owner', held: [], withYes: [], keys: [key('Claude Code', false), key('ChatGPT', true)],
    examples: 'zum Beispiel „Beitrag schreiben“ oder „Frage hinzufügen“.',
    switches: [[false, true, null], [true, true, null]],
  },
  {
    name: 'staff with one task that needs a yes: the generic examples; a key that is on is locked, one that is off says it waits where she would',
    role: 'staff', held: ['faq.add'], withYes: ['faq.add'], keys: [key('Claude Code', true), key('Cursor', false)],
    examples: 'zum Beispiel „Korrigier einen Tippfehler“ oder „Kürz den ersten Absatz“.',
    switches: [[true, false, 'Nur ein Inhaber kann das ausschalten.'], [false, true, 'Was bei dir auf ein Ja wartet, wartet auch hier. Alles andere geht ohne Ja online.']],
  },
])('$name', async ({ role, held, withYes, keys: rows, examples, switches: expected }) => {
  keys.value = rows
  const wrapper = mountAs(role, held, withYes)
  await flushPromises()
  expect(wrapper.get('h1 + p').text()).toContain(examples)
  expect(switches(wrapper)).toEqual(expected)
})

// Wrong behaviour caught (slice 3): a key went online without a yes from one stray tap, or "Abbrechen" still switched
// it off; switching back on asked a question nobody needs. Lead's look L3/L4: the switch showed off while nothing was
// saved, and the focus fell to the container instead of the safe answer and back to the switch.
test('switching a key off asks first and Cancel sends nothing; switching on sends at once', async () => {
  keys.value = [key('Claude Code', true)]
  sent.length = 0
  const wrapper = mountAs('owner', [], [])
  await flushPromises()
  const row = () => wrapper.get('section[aria-labelledby="keys-title"] li')
  const control = () => row().get('[role="switch"]')
  await control().trigger('click')
  await flushPromises()
  const question = row().get('[id$="-question"]')
  expect([question.text(), control().attributes('aria-checked'), document.activeElement?.textContent?.trim(), document.activeElement?.getAttribute('aria-describedby'), sent])
    .toEqual(['Dann stellt „Claude Code“ Änderungen ohne Ja online. Das gilt nur für diesen Schlüssel.', 'true', 'Abbrechen', question.attributes('id'), []])
  await row().findAll('button').find((b) => b.text() === 'Abbrechen')!.trigger('click')
  await flushPromises()
  expect([control().attributes('aria-checked'), row().text().includes('Dann stellt'), document.activeElement === control().element, sent]).toEqual(['true', false, true, []])
  await row().get('[role="switch"]').trigger('click')
  await row().findAll('button').find((b) => b.text() === 'Ohne Ja erlauben')!.trigger('click')
  await flushPromises()
  expect([sent, document.activeElement === control().element]).toEqual([[['agent.setKeyReview', { site: 'lupinum', key: 'Claude Code', review: false }]], true])
  keys.value = [key('Claude Code', false)]
  await flushPromises()
  await row().get('[role="switch"]').trigger('click')
  await flushPromises()
  expect(sent.at(-1)).toEqual(['agent.setKeyReview', { site: 'lupinum', key: 'Claude Code', review: true }])
})
