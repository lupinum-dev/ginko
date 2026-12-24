// @vitest-environment happy-dom
// "Meine Seiten": open invitations, and an agency's many sites. The German catalog is the real one; Nuxt's auto-imports
// become globals, and Convex is replaced.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import { useI18n } from '#imports'
import SitesPage from '../app/pages/index.vue'

const { computed, defineComponent, h, onMounted, reactive, ref, Suspense, watchEffect } = vue
Object.entries({ computed, onMounted, reactive, ref, watchEffect, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useHead', () => {})
vi.stubGlobal('navigateTo', async () => {})
vi.stubGlobal('useRoute', () => ({ query: {} }))
const invites = [{ invite: 'i1', site: 'Gasthaus zur Linde', role: 'staff', roleLabel: 'Küche' as string | null }, { invite: 'i2', site: 'Gartenwirtschaft', role: 'staff', roleLabel: 'Service' as string | null }]
/** What each query answers; the tests set `sites.mine`. */
const answers: Record<string, unknown> = { 'invites.mine': invites, 'sites.mine': [] }
vi.stubGlobal('useConvexQuery', (fn: unknown) => ({ data: ref(answers[String(fn)]), error: ref(undefined) }))
// Each acceptance runs until the test ends it; the first one fails.
const finish = new Map<string, (ok: boolean) => void>()
vi.stubGlobal('useConvexMutation', () => ({
  mutate: (args: { invite?: string }) => new Promise((resolve, reject) => finish.set(args.invite!, (ok) => (ok ? resolve({ site: 'linde' }) : reject(new Error('lost'))))),
  pending: ref(false),
}))
vi.stubGlobal('opErrorOf', () => ({ code: 'UNKNOWN', message: 'Das hat nicht geklappt.' }))

/** A row's text as a screen reader reads it: without the decorative initial tile. */
function spoken(el: Element) {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove())
  return copy.textContent ?? ''
}

const mountPage = () => mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(SitesPage) }) }), {
  global: { stubs: { I18nT: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' }, } },
})

// Wrong behaviour caught: accepting one invitation, then another, re-enabled the second's button when the first
// failed, so a second click accepted it twice.
test('an invitation\'s "Annehmen" stays disabled while it is accepted, also when another one fails first', async () => {
  const wrapper = mountPage()
  await flushPromises()
  const buttons = () => wrapper.findAll('li button')
  await buttons()[0]!.trigger('click')
  await buttons()[1]!.trigger('click')
  finish.get('i1')!(false)
  await flushPromises()
  expect(buttons().map((b) => b.attributes('disabled') !== undefined)).toEqual([false, true])
})

// Wrong behaviour caught (slice 3): the card named every role "Mitarbeiter", or, for an invitation whose role the site
// file lost, printed an empty role.
test('an invitation card names the role, and no role when the site file lost it', async () => {
  invites[1]!.roleLabel = null
  try {
    const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(SitesPage) }) }), {
      global: { stubs: { I18nT: { props: ['k', 'params'], template: '<span>{{ k }} {{ JSON.stringify(params) }}</span>' }, NuxtLink: true } },
    })
    await flushPromises()
    expect(wrapper.findAll('li p').map((p) => p.text())).toEqual([
      'sites.invitedTo {"site":"Gasthaus zur Linde","role":"Küche"}',
      'sites.invitedToNoRole {"site":"Gartenwirtschaft"}',
    ])
  } finally {
    invites[1]!.roleLabel = 'Service'
  }
})

// Wrong behaviour caught: the admin of a new platform reads "ask the person who invited you" and finds no way to
// create the first site; or an owner is offered "Neue Seite", which the server refuses.
test.each([
  { who: 'the admin of an empty platform', mayCreate: true, sites: [], links: ['/new'], text: 'Auf dieser Plattform gibt es noch keine Seite.' },
  { who: 'an admin with sites', mayCreate: true, sites: [{ slug: 'linde', name: 'Linde', url: 'https://linde.at', role: 'admin', deleting: false }, { slug: 'post', name: 'Post', url: 'https://post.at', role: 'admin', deleting: false }], links: ['/new'], text: 'Linde' },
  { who: 'an owner', mayCreate: false, sites: [{ slug: 'linde', name: 'Linde', url: 'https://linde.at', role: 'owner', deleting: false }, { slug: 'post', name: 'Post', url: 'https://post.at', role: 'owner', deleting: false }], links: [], text: 'Linde' },
])('"Neue Seite" is offered to $who: $links', async ({ mayCreate, sites, links, text }) => {
  answers['sites.mine'] = sites
  answers['sites.mayCreate'] = mayCreate
  try {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.findAll('a').map((a) => a.attributes('href')).filter((href) => href === '/new')).toEqual(links)
    expect(wrapper.text()).toContain(text)
  } finally {
    answers['sites.mine'] = []
    delete answers['sites.mayCreate']
  }
})

// Wrong behaviour caught: an agency scanned two dozen sites in creation order, with no search, nothing it opened last
// near the top, no address to tell two sites apart, "Admin" on every row, and a site being deleted looking like the others.
test('many sites: by name with their address, the last opened first, and a search', async () => {
  const site = (slug: string, name: string, deleting = false) => ({ slug, name, url: `https://${slug}.at`, role: 'admin', deleting })
  answers['sites.mine'] = [
    site('zahnarzt-huber', 'Zahnarzt Huber'), site('linde', 'Gasthaus zur Linde'), site('aerzte', 'Ärztezentrum Nord'), site('mayr', 'Bäckerei Mayr'),
    site('pichler', 'Weingut Pichler'), site('central', 'Café Central'), site('lupinum', 'Lupinum'), site('yoga', 'Yoga Studio'), site('post', 'Hotel Post', true),
  ]
  localStorage.setItem('ginko:recent-sites', JSON.stringify(['linde', 'gone']))
  try {
    const wrapper = mountPage()
    await flushPromises()
    const groups = () => wrapper.findAll('section').filter((g) => g.attributes('aria-labelledby') !== 'invites-title').map((g) => [g.find('h2').exists() ? g.get('h2').text() : '', ...g.findAll('li').map((li) => spoken(li.element))])
    expect(groups()).toEqual([
      ['Zuletzt geöffnet', 'Gasthaus zur Lindelinde.at'],
      ['Alle Seiten', 'Ärztezentrum Nordaerzte.at', 'Bäckerei Mayrmayr.at', 'Café Centralcentral.at', 'Gasthaus zur Lindelinde.at', 'Hotel Postpost.atWird gelöscht',
        'Lupinumlupinum.at', 'Weingut Pichlerpichler.at', 'Yoga Studioyoga.at', 'Zahnarzt Huberzahnarzt-huber.at'],
    ])

    await wrapper.get('input[type="search"]').setValue('gast')
    expect(groups()).toEqual([['', 'Gasthaus zur Lindelinde.at']])
    await wrapper.get('input[type="search"]').setValue('xyz')
    expect(wrapper.get('[role="status"]').text()).toBe('Keine Seite passt zu „xyz“.')
  } finally {
    answers['sites.mine'] = []
    localStorage.clear()
  }
})
