// @vitest-environment happy-dom
// The team page with one open invitation. The German catalog is the real one; Nuxt's auto-imports become globals,
// and Convex is replaced: a mutation stays pending until the test ends, like a slow server, unless a test settles it.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { beforeEach, expect, test, vi } from 'vitest'
import { useI18n } from '#imports'
import TeamPage from '../app/pages/s/[site]/team/index.vue'

const { computed, defineComponent, h, nextTick, reactive, ref, Suspense } = vue
Object.entries({ computed, nextTick, reactive, ref, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
const toasts: string[] = []
vi.stubGlobal('useToast', () => ({ show: (text: string) => toasts.push(text) }))
const faq = { kind: 'collection', label: 'Häufige Fragen', fields: {}, tasks: [{ id: 'add', label: 'Frage hinzufügen', kind: 'create' }] }
/** The site file's roles; a test may keep only some of them before it mounts the page. */
const allRoles = {
  faqDesk: { label: { de: 'FAQ-Pflege' }, alone: ['faq.add'], withYes: [] },
  faqAsk: { label: { de: 'FAQ mit Ja' }, alone: [], withYes: ['faq.add'] },
  readers: { label: { de: 'Lesen' }, alone: [], withYes: [] },
}
let roles: Partial<typeof allRoles> = allRoles
vi.stubGlobal('useSiteData', async () => ({
  slug: ref('restaurant'), schema: ref({ timeZone: 'Europe/Vienna', bricks: { faq }, roles }), site: ref({ name: 'Restaurant' }), main: ref('de'), bricks: ref([['faq', faq]]), isManager: ref(true), role: ref('owner'),
}))
const team = {
  members: [] as { id: string; email: string | null; name?: string | null; role: 'owner' | 'staff'; roleKey: string | null; you: boolean }[],
  keys: [] as { id: string; label: string; scopes: string[]; by: { email: string }; member: null; createdAt: number; lastUsedAt: null }[],
  invites: [{ id: 'i1', email: 'anna@example.test', role: 'staff', roleKey: 'readers' as string | null, expiresAt: Date.UTC(2026, 9, 22) }],
}
vi.stubGlobal('useConvexQuery', () => ({ data: ref(team), error: ref(undefined) }))
const calls: string[] = []
const sent = new Map<string, unknown>()
/** What a quick server answers, by function; `{}` for the others. */
const answers: Record<string, unknown> = { 'release.createPushKey': { id: 'k1', key: 'ginko_restaurant_abcdefghijkmnpqrstuvwxyz23456789ab' } }
/** true: mutations answer at once, as a quick server does. */
let settles = false
vi.stubGlobal('useConvexMutation', (fn: unknown) => {
  const pending = ref(false)
  return {
    pending,
    mutate: (args: unknown) => {
      calls.push(String(fn))
      sent.set(String(fn), args)
      pending.value = true
      return settles ? Promise.resolve(answers[String(fn)] ?? {}).finally(() => { pending.value = false }) : new Promise(() => {})
    },
  }
})

beforeEach(() => {
  calls.length = 0
  sent.clear()
  toasts.length = 0
  team.keys = []
  settles = false
  team.members = []
  team.invites[0]!.roleKey = 'readers'
  roles = allRoles
})

// A row's menu renders its items in place: each item is a button that runs its action, as choosing it does.
const pass = { template: '<div><slot /></div>' }
const menu = {
  DropdownMenu: pass, DropdownMenuTrigger: pass, DropdownMenuContent: pass,
  DropdownMenuItem: { emits: ['select'], template: '<button type="button" @click="$emit(\'select\')"><slot /></button>' },
}
const mountPage = () => mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(TeamPage) }) }), {
  global: { stubs: { I18nT: true, SiteBackup: true, DeleteSite: true, ...menu } },
  attachTo: document.body,
})

// Wrong behaviour caught: a double click on "Einladung zurückziehen" sent the revoke twice; the second call found
// no invitation and showed an error although the first one worked.
test('revoking an invitation sends one call, also on a double click', async () => {
  const wrapper = mountPage()
  await flushPromises()
  const revoke = wrapper.find('section[aria-labelledby="invites-title"] button')
  await revoke.trigger('click')
  await revoke.trigger('click')
  expect(calls).toEqual(['invites.revoke'])
  wrapper.unmount()
})

// Wrong behaviour caught (admin-11): after "Einladung zurücknehmen" nothing said it worked, and the focus fell to the page body
// with the row it was on.
test('a revoked invitation is confirmed and the focus moves to "Einladen"', async () => {
  settles = true
  const wrapper = mountPage()
  await flushPromises()
  await wrapper.find('section[aria-labelledby="invites-title"] button').trigger('click')
  await flushPromises()
  expect(toasts).toEqual(['Einladung an anna@example.test zurückgenommen.'])
  expect(document.activeElement?.textContent?.trim()).toBe('Einladen')
  wrapper.unmount()
})

// Wrong behaviour caught (A17): the signed-in owner's own row offered "Entfernen" and looked like everyone else's,
// so an owner could lock themselves out by mistake.
test('the own row is marked "Du" and offers no removal', async () => {
  team.members = [
    { id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true },
    { id: 'm2', email: 'chef@example.test', role: 'owner', roleKey: null, you: false },
  ]
  const wrapper = mountPage()
  await flushPromises()
  const [own, other] = wrapper.findAll('section[aria-labelledby="members-title"] > ul > li')
  expect(own!.text()).toContain('Du')
  expect(own!.findAll('button').map((b) => b.text())).not.toContain('Entfernen')
  expect(other!.findAll('button').map((b) => b.text())).toContain('Entfernen')
  wrapper.unmount()
})

// Wrong behaviour caught: the row shows the name a person set, but the removal said "maria@example.test hat keinen
// Zugang mehr.", and for a member without an address "Ohne E-Mail-Adresse hat keinen Zugang mehr."
test.each([
  { email: 'maria@example.test', name: 'Maria Huber', toast: 'Maria Huber hat keinen Zugang mehr.' },
  { email: null, name: null, toast: 'Ein Mitglied hat keinen Zugang mehr.' },
])('a removed member is named as their row names them ($toast)', async ({ email, name, toast }) => {
  settles = true
  team.members = [
    { id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true },
    { id: 'm2', email, name, role: 'staff', roleKey: 'readers', you: false },
  ]
  const wrapper = mountPage()
  await flushPromises()
  const row = () => wrapper.findAll('section[aria-labelledby="members-title"] > ul > li')[1]!
  await row().findAll('button').find((b) => b.text() === 'Entfernen')!.trigger('click')
  await row().findAll('button').find((b) => b.text() === 'Entfernen')!.trigger('click')
  await flushPromises()
  expect(toasts).toEqual([toast])
  wrapper.unmount()
})

// Wrong behaviour caught (onboard-8): the owner could not check what a role may do before inviting someone to it.
// Slice 3: each role says what it may do alone and what waits for a yes; a role with no task says so.
test.each([
  ['three roles', allRoles, '4', ['Inhaber', 'Alles. Sagt Ja oder Nein zu den Änderungen anderer.',
    'FAQ-Pflege', 'Darf allein', 'Häufige Fragen: Frage hinzufügen',
    'FAQ mit Ja', 'Darf mit dem Ja eines Inhabers', 'Häufige Fragen: Frage hinzufügen',
    'Lesen', 'Diese Rolle hat im Studio noch keine Aufgabe. Ihre Bereiche pflegt bisher die Website-Betreuung.',
    'Was eine Rolle darf, gehört zur Einrichtung der Website. Für eine Änderung frag deine Website-Betreuung.']],
  ['no roles', {}, '1', ['Inhaber', 'Alles. Sagt Ja oder Nein zu den Änderungen anderer.',
    'Diese Website hat noch keine Rollen. Rollen stehen in der Website-Datei unter studio.roles.']],
])('the roles section with %s: the owner first, then what each role may do', async (_, kept, count, texts) => {
  roles = kept
  const wrapper = mountPage()
  await flushPromises()
  const section = wrapper.get('section[aria-labelledby="roles-title"]')
  expect(section.get('h2').text()).toBe('Die Rollen dieser Website')
  expect(section.get('h2 + span').text()).toBe(count)
  expect(section.findAll('h3, li p, li li, section > p').map((n) => n.text())).toEqual(texts)
  expect(section.text()).not.toContain('Alles andere nicht')
  wrapper.unmount()
})

// Wrong behaviour caught (slice 3, ruling 5): the select started on the first role, so one click on "Einladung
// senden" gave rights nobody chose; a role with no task in the Studio was offered, so the person could only look.
test.each([
  ['two roles with tasks', allRoles, ['Rolle wählen', 'FAQ-Pflege', 'FAQ mit Ja'], '', true],
  ['one role with tasks', { faqDesk: allRoles.faqDesk, readers: allRoles.readers }, ['FAQ-Pflege'], 'faqDesk', false],
])('the invitation select with %s', async (_, kept, options, value, off) => {
  roles = kept
  const wrapper = mountPage()
  await flushPromises()
  await wrapper.findAll('button').find((b) => b.text() === 'Einladen')!.trigger('click')
  const send = wrapper.findAll('button').find((b) => b.text() === 'Einladung senden')!
  expect([wrapper.findAll('#invite-role option').map((o) => o.text()), wrapper.get<HTMLSelectElement>('#invite-role').element.value, send.attributes('disabled') !== undefined]).toEqual([options, value, off])
  wrapper.unmount()
})

// Wrong behaviour caught (slice 3, ruling 5): with only task-less roles the form offered a role that gives nothing.
test('with no role left to offer, the form reads as on a site with no roles', async () => {
  roles = { readers: allRoles.readers }
  const wrapper = mountPage()
  await flushPromises()
  await wrapper.findAll('button').find((b) => b.text() === 'Einladen')!.trigger('click')
  expect([wrapper.find('select#invite-role').exists(), wrapper.get('#invite-role').text()]).toEqual([false, 'Diese Website hat noch keine Rollen. Rollen stehen in der Website-Datei unter studio.roles.'])
  wrapper.unmount()
})

// Wrong behaviour caught (slice 2): the invitation still sent a list of tasks, or no role, so the person got rights
// the site file does not name; an owner (not an admin) could pick "Inhaber", which the server refuses.
test('an invitation is an address and one role', async () => {
  settles = true
  const wrapper = mountPage()
  await flushPromises()
  await wrapper.findAll('button').find((b) => b.text() === 'Einladen')!.trigger('click')
  await wrapper.get('#invite-email').setValue('anna@example.test')
  await wrapper.get('#invite-role').setValue('faqAsk')
  expect(wrapper.get('form [data-test="role-summary"]').text()).toBe('Darf mit dem Ja eines InhabersHäufige Fragen: Frage hinzufügenAlles andere nicht, auch nicht Personen einladen oder Rollen ändern.')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(sent.get('invites.create')).toEqual({ site: 'restaurant', email: 'anna@example.test', role: 'faqAsk' })
  wrapper.unmount()
})

// Wrong behaviour caught (slice 2): changing a member's rights still sent ticked tasks instead of the chosen role.
test('"Rolle ändern" sends the chosen role', async () => {
  settles = true
  team.members = [
    { id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true },
    { id: 'm2', email: 'koch@example.test', role: 'staff', roleKey: 'readers', you: false },
  ]
  const wrapper = mountPage()
  await flushPromises()
  const row = () => wrapper.findAll('section[aria-labelledby="members-title"] > ul > li')[1]!
  expect(row().text()).toContain('Lesen')
  await row().findAll('button').find((b) => b.text() === 'Rolle ändern')!.trigger('click')
  await flushPromises()
  await row().get('#member-role-m2').setValue('faqDesk')
  await row().findAll('button').find((b) => b.text() === 'Speichern')!.trigger('click')
  await flushPromises()
  expect(sent.get('members.setRole')).toEqual({ site: 'restaurant', member: 'm2', role: 'faqDesk' })
  wrapper.unmount()
})

// Review R4 (ruling 4). Wrong behaviour caught: a member whose role the site file lost, or who still holds the old
// value `staff`, shows a raw key; editing them preselects a role, so one click on "Speichern" gives rights nobody chose.
test.each([
  ['a role the site file no longer has', 'kitchen', 'Die Rolle „kitchen“ gibt es nicht mehr. Diese Person kann nur ansehen.'],
  ['the old value staff', 'staff', 'Noch keine Rolle. Diese Person kann nur ansehen.'],
])('a member with %s: one sentence, and editing starts with no role', async (_, roleKey, sentence) => {
  team.members = [
    { id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true },
    { id: 'm2', email: 'koch@example.test', role: 'staff', roleKey, you: false },
  ]
  const wrapper = mountPage()
  await flushPromises()
  const row = () => wrapper.findAll('section[aria-labelledby="members-title"] > ul > li')[1]!
  expect([row().text().includes(sentence), row().text().includes(roleKey)]).toEqual([true, roleKey === 'kitchen'])
  await row().findAll('button').find((b) => b.text() === 'Rolle ändern')!.trigger('click')
  await flushPromises()
  const select = row().get<HTMLSelectElement>('#member-role-m2')
  const save = row().findAll('button').find((b) => b.text() === 'Speichern')!
  expect([select.element.value, select.find('option[value=""]').text(), save.attributes('disabled') !== undefined]).toEqual(['', 'Rolle wählen', true])
  await select.setValue('readers')
  expect(save.attributes('disabled')).toBeUndefined()
  wrapper.unmount()
})

// Wrong behaviour caught (admin-2): the keys section showed only with keys and offered no way to make one, so a site's
// admin could not set up the automatic publishing or a backup; and a backup key must not be able to publish.
test('a manager makes a backup-only key and sees it once', async () => {
  settles = true
  const wrapper = mountPage()
  await flushPromises()
  const keys = () => wrapper.get('section[aria-labelledby="keys-title"]')
  expect(keys().text()).toContain('Noch keine Schlüssel.')
  await keys().findAll('button').find((b) => b.text() === 'Neuer Schlüssel')!.trigger('click')
  await keys().get('#key-label').setValue('GitHub Actions')
  await keys().get('#key-purpose-export').trigger('click')
  await keys().get('form').trigger('submit')
  await flushPromises()
  expect(sent.get('release.createPushKey')).toEqual({ site: 'restaurant', label: 'GitHub Actions', scopes: ['export'] })
  expect(keys().get('pre').text()).toBe('ginko_restaurant_abcdefghijkmnpqrstuvwxyz23456789ab')
  // The form went away with its focused button: the focus moves on to copying the key, then back to "Neuer Schlüssel".
  expect(document.activeElement?.textContent?.trim()).toBe('Schlüssel kopieren')
  await keys().findAll('button').find((b) => b.text() === 'Fertig')!.trigger('click')
  await flushPromises()
  expect(keys().find('pre').exists()).toBe(false)
  expect(document.activeElement?.textContent?.trim()).toBe('Neuer Schlüssel')
  wrapper.unmount()
})
