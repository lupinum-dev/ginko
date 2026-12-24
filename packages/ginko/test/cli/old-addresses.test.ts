import { describe, expect, it } from 'vitest'
import { oldAddresses } from '../../src/cli/push-bricks.ts'

// What `ginko push` sends for an entry's `$redirectFrom` (D194): the platform keeps only addresses of the collection.
describe('oldAddresses', () => {
  const route = { de: '/termine/[slug]', en: '/en/events/[slug]' }
  const redirects = [
    { from: '/veranstaltungen/:slug', to: '/termine/:slug/' },
    { from: '/aktuell/:slug', to: '/neuigkeiten/:slug' },
    { from: '/extern/:slug', to: 'https://example.com/:slug' },
  ]

  // Wrong behaviour caught: a path of the collection's former address is sent as written (the platform refuses the
  // entry), a rule's slash at the end hides the address, or a path that leads elsewhere is sent as if it were one.
  it.each([
    ['an address of the collection, in any language', ['/termine/fest', '/en/events/party'], ['/en/events/party', '/termine/fest'], [], []],
    ['a path the site forwards to an address', ['/veranstaltungen/fest'], ['/termine/fest'], [{ from: '/veranstaltungen/fest', to: '/termine/fest' }], []],
    ['a slash at the end of the path', ['/termine/fest/', '/veranstaltungen/alt/'], ['/termine/alt', '/termine/fest'], [{ from: '/veranstaltungen/alt/', to: '/termine/alt' }], []],
    ['the same address twice', ['/veranstaltungen/fest', '/termine/fest'], ['/termine/fest'], [{ from: '/veranstaltungen/fest', to: '/termine/fest' }], []],
    ['a rule that leads to another collection', ['/aktuell/fest'], [], [], ['/aktuell/fest']],
    ['a rule that leads to another site', ['/extern/fest'], [], [], ['/extern/fest']],
    ['no rule, and a path below an address', ['/archiv/fest', '/termine/2019/fest'], [], [], ['/archiv/fest', '/termine/2019/fest']],
  ] as const)('%s', (_case, paths, sent, moved, unknown) => {
    expect(oldAddresses(route, redirects, paths)).toEqual({ sent, moved, unknown })
  })

  it('a collection without pages has no old paths', () => {
    expect(oldAddresses(undefined, redirects, ['/termine/fest'])).toEqual({ sent: [], moved: [], unknown: ['/termine/fest'] })
  })
})
