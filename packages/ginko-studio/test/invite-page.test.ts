// @vitest-environment happy-dom
// The page an invite mail links to, and the sign-in page it leads to. The German catalog is the real one; Nuxt's
// auto-imports become globals, Convex is replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import { useI18n, useState } from '#imports'
import InvitePage from '../app/pages/invite/[token].vue'
import LoginPage from '../app/pages/login.vue'

const { computed, defineComponent, h, nextTick, onMounted, ref, Suspense } = vue
Object.entries({ computed, nextTick, onMounted, ref, useI18n, useState }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('useRoute', () => ({ params: { token: 'tok' }, fullPath: '/invite/tok' }))
/** The auth client; without network it throws, as better-convex-nuxt does. */
const auth: Record<string, unknown> = {}
vi.stubGlobal('useConvexAuth', () => ({ status: ref('anonymous'), user: ref(null), client: auth }))
vi.stubGlobal('useConvexAuthReturnTo', () => ref('/invite/tok'))
vi.stubGlobal('useConvexMutation', () => ({ mutate: async () => ({}), pending: ref(false) }))
const navigateTo = vi.fn(async () => {})
vi.stubGlobal('navigateTo', navigateTo)
// peek as the server answers a signed-out caller: with the invited address.
const offer = { site: 'Gasthaus zur Linde', url: 'https://linde.example', role: 'staff', roleLabel: 'Küche', summary: { alone: ['Speisekarte: Preis ändern'], withYes: ['Mittagsmenü: Mittagsmenü dieser Woche'] }, email: 'neu@example.com', forYou: false }
vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: ref(String(fn) === 'invites.peek' ? offer : true), pending: ref(false) }))

const inSuspense = (page: unknown) => defineComponent({ render: () => h(Suspense, null, { default: () => h(page as never) }) })

// Wrong behaviour caught (onboard-4): the invitee opened the link signed out, landed on a bare sign-in page, typed
// another address and waited for a code that never came, because no account exists for an address without an invite.
test('signed out, the invite page names the rights and starts the sign-in with the invited address', async () => {
  const invite = mount(inSuspense(InvitePage), { global: { stubs: { I18nT: true, SignOut: true } } })
  await flushPromises()
  expect(invite.get('h1').text()).toBe('Einladung zu Gasthaus zur Linde')
  // Slice 3: the two lists of the role, in the person's voice, so the page says which tasks wait for a yes.
  expect(invite.get('[data-test="role-summary"]').findAll('p, li').map((n) => n.text())).toEqual([
    'Das darfst du allein', 'Speisekarte: Preis ändern', 'Das darfst du mit dem Ja eines Inhabers', 'Mittagsmenü: Mittagsmenü dieser Woche',
  ])
  expect(invite.findComponent({ name: 'SignOut' }).exists()).toBe(false)
  await invite.findAll('button').find((b) => b.text() === 'Anmelden')!.trigger('click')
  expect(navigateTo).toHaveBeenCalledWith('/login?redirect=%2Finvite%2Ftok')

  const login = mount(inSuspense(LoginPage), { global: { stubs: { I18nT: true } } })
  await flushPromises()
  expect((login.get('#email').element as HTMLInputElement).value).toBe('neu@example.com')
})

// Wrong behaviour caught: the optional name was saved before the invite was accepted; when the name failed (a server
// limit), the invitee could not accept until they cleared the optional field. L2: the typed name was never sent,
// because it was read after accepting; R1: right after accepting the page said "expired" until the Studio opened.
test('signed in, the invite is accepted also when the optional name cannot be saved', async () => {
  const toasts: string[] = []
  const calls: string[] = []
  vi.stubGlobal('useToast', () => ({ show: (text: string) => toasts.push(text) }))
  vi.stubGlobal('opErrorOf', () => ({ code: 'INVALID', message: 'Der Name ist zu lang.' }))
  // As the server: once accepted, `peek` answers null, and the settings query that depends on it is skipped.
  const peek = ref<Record<string, unknown> | null>({ ...offer, email: undefined, forYou: true })
  const settings = ref<{ remindByMail: boolean } | undefined>({ remindByMail: true })
  vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: String(fn) === 'invites.peek' ? peek : settings, pending: ref(false) }))
  vi.stubGlobal('useConvexMutation', (fn: unknown) => ({
    mutate: async () => {
      calls.push(String(fn))
      if (String(fn) === 'account.setName') throw new Error('too long')
      peek.value = null
      settings.value = undefined
      return { site: 'linde' }
    },
    pending: ref(false),
  }))
  try {
    const invite = mount(inSuspense(InvitePage), { global: { stubs: { I18nT: true, SignOut: true } } })
    await flushPromises()
    await invite.get('#invite-name').setValue('Franz')
    await invite.findAll('button').find((b) => b.text() === 'Einladung annehmen')!.trigger('click')
    await flushPromises()
    expect(calls).toEqual(['invites.accept', 'account.setName'])
    expect(navigateTo).toHaveBeenLastCalledWith('/s/linde', { replace: true })
    expect(toasts).toEqual(['Der Name ist zu lang.'])
    // Until the Studio opens, the page stays as the person saw it: no "expired" alert, the name field, the button waiting.
    const button = invite.findAll('button').find((b) => b.text() === 'Nimmt an …')
    expect([invite.get('h1').text(), invite.findAll('[role="alert"]').map((n) => n.text()), (invite.get('#invite-name').element as HTMLInputElement).value, button?.attributes('disabled')])
      .toEqual(['Einladung zu Gasthaus zur Linde', [], 'Franz', ''])
  } finally {
    vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: ref(String(fn) === 'invites.peek' ? offer : true), pending: ref(false) }))
    vi.stubGlobal('useConvexMutation', () => ({ mutate: async () => ({}), pending: ref(false) }))
  }
})

// Wrong behaviour caught (slice 3, W1 and ruling 10): an invitation to a role with no task in the Studio, or to a role
// the site file no longer has, showed an empty list or a made-up role name, so the person accepted without knowing
// they could only look.
test.each([
  ['a role with no task in the Studio', { roleLabel: 'Küche' }, 'Diese Rolle hat im Studio noch keine Aufgabe. Ihre Bereiche pflegt bisher die Website-Betreuung.', true],
  ['a role the site file no longer has', { roleLabel: null }, 'Diese Einladung hat noch keine Rolle. Nach dem Annehmen kannst du nur ansehen.', false],
])('%s: one sentence says what the person gets', async (_name, over, sentence, lead) => {
  vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: ref(String(fn) === 'invites.peek' ? { ...offer, ...over, summary: { alone: [], withYes: [] } } : true), pending: ref(false) }))
  try {
    const invite = mount(inSuspense(InvitePage), { global: { stubs: { I18nT: { props: ['k'], template: '<span :data-k="k" />' }, SignOut: true } } })
    await flushPromises()
    expect(invite.text()).toContain(sentence)
    expect(invite.find('li').exists()).toBe(false)
    expect(invite.find('[data-k="invite.lead"]').exists()).toBe(lead)
  } finally {
    vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: ref(String(fn) === 'invites.peek' ? offer : true), pending: ref(false) }))
  }
})

// Wrong behaviour caught: without network "Code senden" and "Anmelden" did nothing and said nothing.
test('without network the sign-in page says so at both steps', async () => {
  const down = async () => { throw new Error('Authentication is temporarily unavailable') }
  const emailOtp = { sendVerificationOtp: down as () => Promise<object> }
  Object.assign(auth, { emailOtp, signIn: { emailOtp: down } })
  const login = mount(inSuspense(LoginPage), { global: { stubs: { I18nT: true } } })
  await flushPromises()
  await login.get('#email').setValue('neu@example.com')
  await login.get('form').trigger('submit')
  await flushPromises()
  expect(login.get('[role="alert"]').text()).toBe('Keine Verbindung. Bitte versuche es noch einmal.')

  emailOtp.sendVerificationOtp = async () => ({})
  await login.get('form').trigger('submit')
  await flushPromises()
  expect(login.find('[role="alert"]').exists()).toBe(false)
  await login.get('#code').setValue('12345678')
  await login.get('form').trigger('submit')
  await flushPromises()
  expect(login.get('[role="alert"]').text()).toBe('Keine Verbindung. Bitte versuche es noch einmal.')
})
