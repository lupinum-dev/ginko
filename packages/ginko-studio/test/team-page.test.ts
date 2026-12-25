// @vitest-environment happy-dom
// The team page with one open invitation. The German catalog is the real one; Nuxt's auto-imports become globals,
// and Convex is replaced: a mutation stays pending until the test ends, like a slow server, unless a test settles it.
import { flushPromises, mount, type DOMWrapper } from '@vue/test-utils'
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
/** Who looks at the page: the owner, unless a test signs in a person with a role. */
const owner = { role: 'owner', roleKey: null as string | null, roleLabel: null as { de: string } | null, ownerNames: [] as string[] }
let viewer = owner
vi.stubGlobal('useSiteData', async () => ({
  slug: ref('restaurant'), schema: ref({ timeZone: 'Europe/Vienna', bricks: { faq }, roles }), site: ref({ name: 'Restaurant' }), main: ref('de'), bricks: ref([['faq', faq]]), isManager: ref(viewer.role !== 'staff'), role: ref(viewer.role), roleKey: ref(viewer.roleKey), roleLabel: ref(viewer.roleLabel), ownerNames: ref(viewer.ownerNames),
}))
type Assistant = { id: string; label: string; review: boolean; createdAt: number; lastUsedAt: number | null }
type Member = { id: string; email: string | null; name: string | null; role: 'owner' | 'staff'; roleKey: string | null; you: boolean; assistants: Assistant[] }
/** A member row as `members.list` gives it; no name and no AI assistants unless the test says so. */
const member = (m: Pick<Member, 'id' | 'email' | 'role' | 'roleKey' | 'you'> & Partial<Member>): Member => ({ name: null, assistants: [], ...m })
const team = {
  members: [] as Member[],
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
  viewer = owner
})

const pass = { template: '<div><slot /></div>' }
// The person's panel renders in place while it is open; its title is a heading the tests read.
const sheet = {
  Sheet: { props: ['open'], template: '<div v-if="open"><slot /></div>' },
  SheetContent: { template: '<div data-test="panel"><slot /></div>' },
  SheetHeader: pass,
  SheetTitle: { template: '<h2 data-test="panel-title"><slot /></h2>' },
}
const mountPage = () => mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(TeamPage) }) }), {
  global: { stubs: { I18nT: true, SiteBackup: true, DeleteSite: true, ...sheet } },
  attachTo: document.body,
})
const rows = (wrapper: ReturnType<typeof mountPage>) => wrapper.findAll('section[aria-labelledby="members-title"] > ul > li')
/** A tap on the row: its one button opens the person's panel. */
async function openPanel(wrapper: ReturnType<typeof mountPage>, index: number) {
  await rows(wrapper)[index]!.get('button').trigger('click')
  await flushPromises()
  return wrapper.get('[data-test="panel"]')
}
const buttonIn = (el: Pick<DOMWrapper<Element>, 'findAll'>, text: string) => el.findAll('button').find((b) => b.text() === text)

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

// Wrong behaviour caught: a lost invitation mail could only be fixed by revoking and typing the address and role again,
// or "Erneut senden" sent another role or asked first.
test('"Erneut senden" creates the invitation again with the same address and role, and says so', async () => {
  settles = true
  const wrapper = mountPage()
  await flushPromises()
  await buttonIn(wrapper.get('section[aria-labelledby="invites-title"]'), 'Erneut senden')!.trigger('click')
  await flushPromises()
  expect([calls, sent.get('invites.create'), toasts]).toEqual([['invites.create'], { site: 'restaurant', email: 'anna@example.test', role: 'readers' }, ['Einladung erneut gesendet.']])
  wrapper.unmount()
})

// Wrong behaviour caught (A17): the signed-in owner's own row offered removal and looked like everyone else's, so an
// owner could lock themselves out by mistake. Slice 3: the panel names the person, by address when they have no name.
test('the own panel says "Du hast die Rolle Inhaber" and offers no removal', async () => {
  team.members = [
    member({ id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true }),
    member({ id: 'm2', email: 'chef@example.test', role: 'owner', roleKey: null, you: false }),
  ]
  const wrapper = mountPage()
  await flushPromises()
  expect(rows(wrapper)[0]!.text()).toContain('Du')
  const own = await openPanel(wrapper, 0)
  expect([own.get('[data-test="panel-title"]').text(), own.text().includes('Alles. Sagt Ja oder Nein'), own.findAll('button').some((b) => b.text().includes('entfernen'))]).toEqual(['Du hast die Rolle Inhaber', true, false])
  const other = await openPanel(wrapper, 1)
  expect([other.get('[data-test="panel-title"]').text(), other.findAll('button').map((b) => b.text())]).toEqual(['chef@example.test hat die Rolle Inhaber', ['chef@example.test aus dem Team entfernen']])
  wrapper.unmount()
})

// Wrong behaviour caught: the row shows the name a person set, but the removal said "maria@example.test hat keinen
// Zugang mehr.", and for a member without an address "Ohne E-Mail-Adresse hat keinen Zugang mehr."
test.each([
  { email: 'maria@example.test', name: 'Maria Huber', person: 'Maria Huber', toast: 'Maria Huber hat keinen Zugang mehr.' },
  { email: null, name: null, person: 'Ein Mitglied', toast: 'Ein Mitglied hat keinen Zugang mehr.' },
])('a removed member is named as their row names them ($toast)', async ({ email, name, person, toast }) => {
  settles = true
  team.members = [
    member({ id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true }),
    member({ id: 'm2', email, name, role: 'staff', roleKey: 'readers', you: false }),
  ]
  const wrapper = mountPage()
  await flushPromises()
  const panel = await openPanel(wrapper, 1)
  await buttonIn(panel, `${person} aus dem Team entfernen`)!.trigger('click')
  await buttonIn(panel, 'Entfernen')!.trigger('click')
  await flushPromises()
  expect([toasts, wrapper.find('[data-test="panel"]').exists()]).toEqual([[toast], false])
  wrapper.unmount()
})

// Wrong behaviour caught (slice 3): the owner could not see a person's AI assistants, or switching one off said
// nothing about whose rights it then has; the panel said a key's times in another format than the AI page.
test("a member's AI assistants: counted in the row, listed in the panel, and switching one off names the person", async () => {
  vi.setSystemTime(Date.UTC(2026, 10, 29, 15))
  const key = (id: string, label: string) => ({ id, label, review: true, createdAt: Date.UTC(2026, 10, 29, 11, 4), lastUsedAt: null })
  team.members = [
    member({ id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true, assistants: [key('k0', 'Cursor')] }),
    member({ id: 'm2', email: 'maria@example.test', name: 'Maria Huber', role: 'staff', roleKey: 'faqAsk', you: false, assistants: [key('k1', 'Claude'), key('k2', 'ChatGPT')] }),
    member({ id: 'm3', email: 'koch@example.test', role: 'staff', roleKey: 'faqDesk', you: false }),
  ]
  const wrapper = mountPage()
  await flushPromises()
  expect(rows(wrapper).map((r) => /(?:maria@example\.test · )?hat \d KI-Assistenten/.exec(r.text())?.[0] ?? null)).toEqual(['hat 1 KI-Assistenten', 'maria@example.test · hat 2 KI-Assistenten', null])
  expect((await openPanel(wrapper, 0)).get('h3').text()).toBe('Deine KI-Assistenten')
  expect((await openPanel(wrapper, 2)).find('h3').exists()).toBe(false)
  const panel = await openPanel(wrapper, 1)
  expect([panel.get('h3').text(), panel.get('#key-review-k1').element.closest('li')!.querySelector('p.tabular-nums')!.textContent]).toEqual(['KI-Assistenten von Maria Huber', 'Erstellt 29. Nov., 12:04, noch nie benutzt'])
  await panel.get('#key-review-k1').trigger('click')
  expect(panel.text()).toContain('Dann darf „Claude“, was Maria Huber darf. Was Maria Huber nur mit Ja darf, wartet weiter.')
  wrapper.unmount()
  vi.useRealTimers()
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
  ['two roles with tasks', allRoles, ['Rolle wählen', 'FAQ-Pflege', 'FAQ mit Ja'], '', false],
  ['one role with tasks', { faqDesk: allRoles.faqDesk, readers: allRoles.readers }, ['FAQ-Pflege'], 'faqDesk', true],
])('the invitation select with %s', async (_, kept, options, value, valid) => {
  roles = kept
  const wrapper = mountPage()
  await flushPromises()
  await wrapper.findAll('button').find((b) => b.text() === 'Einladen')!.trigger('click')
  const send = wrapper.findAll('button').find((b) => b.text() === 'Einladung senden')!
  expect([wrapper.findAll('#invite-role option').map((o) => o.text()), wrapper.get<HTMLSelectElement>('#invite-role').element.value, wrapper.get<HTMLSelectElement>('#invite-role').element.checkValidity(), send.attributes('disabled')]).toEqual([options, value, valid, undefined])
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
test('"Rolle ändern" in the panel sends the chosen role', async () => {
  settles = true
  team.members = [
    member({ id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true }),
    member({ id: 'm2', email: 'koch@example.test', role: 'staff', roleKey: 'readers', you: false }),
  ]
  const wrapper = mountPage()
  await flushPromises()
  expect(rows(wrapper)[1]!.text()).toContain('Lesen')
  const panel = await openPanel(wrapper, 1)
  expect(panel.get('[data-test="panel-title"]').text()).toBe('koch@example.test hat die Rolle Lesen')
  await panel.get('#member-role-m2').setValue('faqDesk')
  await buttonIn(panel, 'Speichern')!.trigger('click')
  await flushPromises()
  expect(sent.get('members.setRole')).toEqual({ site: 'restaurant', member: 'm2', role: 'faqDesk' })
  wrapper.unmount()
})

// Review R4 (ruling 4). Wrong behaviour caught: a member whose role the site file lost, or who still holds the old
// value `staff`, shows a raw key; editing them preselects a role, so one click on "Speichern" gives rights nobody chose.
// Slice 3: the panel's heading is then the name alone, followed by the same sentence.
test.each([
  ['a role the site file no longer has', 'kitchen', 'Die Rolle „kitchen“ gibt es nicht mehr. Diese Person kann nur ansehen.'],
  ['the old value staff', 'staff', 'Noch keine Rolle. Diese Person kann nur ansehen.'],
])('a member with %s: one sentence, and editing starts with no role', async (_, roleKey, sentence) => {
  team.members = [
    member({ id: 'm1', email: 'wirtin@example.test', role: 'owner', roleKey: null, you: true }),
    member({ id: 'm2', email: 'koch@example.test', role: 'staff', roleKey, you: false }),
  ]
  const wrapper = mountPage()
  await flushPromises()
  const row = rows(wrapper)[1]!
  expect([row.text().includes(sentence), row.text().includes(roleKey)]).toEqual([true, roleKey === 'kitchen'])
  const panel = await openPanel(wrapper, 1)
  const select = panel.get<HTMLSelectElement>('#member-role-m2')
  const save = () => buttonIn(panel, 'Speichern')!
  expect([panel.get('[data-test="panel-title"]').text(), panel.text().includes(sentence), select.element.value, select.find('option[value=""]').text(), save().attributes('disabled') !== undefined]).toEqual(['koch@example.test', true, '', 'Rolle wählen', true])
  await select.setValue('readers')
  expect(save().attributes('disabled')).toBeUndefined()
  wrapper.unmount()
})

// Wrong behaviour caught (slice 3): a person with a role read "only owners" on Team and had no answer to "why did my
// change not go online, and who says yes?"; or the page showed the owners' addresses.
test.each([
  ['a role with a task that waits, two named owners', 'faqAsk', { de: 'FAQ mit Ja' }, ['Anna Wirtin', 'Bernd Wirt'],
    ['Deine Rolle: FAQ mit Ja', 'Das darfst du mit dem Ja eines Inhabers', 'Häufige Fragen: Frage hinzufügen', 'Alles andere nicht, auch nicht Personen einladen oder Rollen ändern.', 'Ein Ja kommt von: Anna Wirtin und Bernd Wirt', 'Was eine Rolle darf, gehört zur Einrichtung der Website. Für eine Änderung frag deine Website-Betreuung.']],
  ['a role with a task that waits, no owner with a name', 'faqAsk', { de: 'FAQ mit Ja' }, [],
    ['Deine Rolle: FAQ mit Ja', 'Das darfst du mit dem Ja eines Inhabers', 'Häufige Fragen: Frage hinzufügen', 'Alles andere nicht, auch nicht Personen einladen oder Rollen ändern.', 'Ein Ja kommt von einem Inhaber der Website.', 'Was eine Rolle darf, gehört zur Einrichtung der Website. Für eine Änderung frag deine Website-Betreuung.']],
  ['a role with nothing that waits', 'faqDesk', { de: 'FAQ-Pflege' }, ['Anna Wirtin'],
    ['Deine Rolle: FAQ-Pflege', 'Das darfst du allein', 'Häufige Fragen: Frage hinzufügen', 'Alles andere nicht, auch nicht Personen einladen oder Rollen ändern.', 'Was eine Rolle darf, gehört zur Einrichtung der Website. Für eine Änderung frag deine Website-Betreuung.']],
  ['a role the site file lost', 'staff', null, ['Anna Wirtin'],
    ['Deine Rolle', 'Du hast noch keine Rolle. Du kannst nur ansehen. Bitte einen Inhaber, dir eine Rolle zu geben.']],
])('a person with %s sees their own panel and nothing else of Team', async (_, roleKey, roleLabel, ownerNames, texts) => {
  viewer = { role: 'staff', roleKey, roleLabel, ownerNames }
  const wrapper = mountPage()
  await flushPromises()
  const panel = wrapper.get('section[aria-labelledby="own-role-title"]')
  expect(panel.findAll('h2, p, li').map((n) => n.text())).toEqual(texts)
  expect([wrapper.findAll('section').length, wrapper.findAll('button').map((b) => b.text())]).toEqual([1, []])
  wrapper.unmount()
})

// Wrong behaviour caught (D3): the key for `ginko push` lacks a scope push needs beside writing (release, check, pull,
// export), or a listed key that can write is shown as one that only publishes.
test('a manager makes a key that also writes content, third in the list, and the list names its purpose', async () => {
  settles = true
  const wrapper = mountPage()
  await flushPromises()
  const keys = () => wrapper.get('section[aria-labelledby="keys-title"]')
  await keys().findAll('button').find((b) => b.text() === 'Neuer Schlüssel')!.trigger('click')
  expect(keys().findAll('[role="radio"]').map((r) => r.attributes('id'))).toEqual(['key-purpose-release', 'key-purpose-export', 'key-purpose-write'])
  await keys().get('#key-label').setValue('Laptop')
  await keys().get('#key-purpose-write').trigger('click')
  await keys().get('form').trigger('submit')
  await flushPromises()
  expect(sent.get('release.createPushKey')).toEqual({ site: 'restaurant', label: 'Laptop', scopes: ['push', 'release', 'check', 'pull', 'export'] })
  wrapper.unmount()
  team.keys = [{ id: 'k1', label: 'Laptop', scopes: ['push', 'release', 'check', 'pull', 'export'], by: { email: 'anna@example.test' }, member: null, createdAt: 0, lastUsedAt: null }]
  const listed = mountPage()
  await flushPromises()
  expect(listed.get('section[aria-labelledby="keys-title"]').text()).toContain('Veröffentlichen, sichern und Inhalte schreiben')
  listed.unmount()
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
