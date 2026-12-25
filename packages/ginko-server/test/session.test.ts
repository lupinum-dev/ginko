// A revoked Better Auth session loses access at once, not at token expiry (lib/access.ts currentUser), and an unused one ends.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../convex/_generated/api'
import { createAuth } from '../convex/auth'
import { CORPUS_NOW } from './clock'
import { errorOf, opId, people, revokeSession, setup } from './setup'

afterEach(() => vi.unstubAllEnvs())

describe('revoked session', () => {
  it('fails reads and writes at once, while other people keep their access', async () => {
    const { t, as, entries } = await setup()
    const save = { site: 'restaurant', task: 'menu.price', entry: entries['menu-saibling']!, baseRev: 1, fields: { price: { amount: 1450 } }, sentence: 'Preis Saibling 14,50 €' }
    expect(await as.owner.query(api.sites.meta, { site: 'restaurant' })).toMatchObject({ site: { slug: 'restaurant' } })

    await revokeSession(t, 'owner')

    expect((await errorOf(as.owner.query(api.sites.meta, { site: 'restaurant' }))).code).toBe('FORBIDDEN')
    expect((await errorOf(as.owner.mutation(api.entries.save, { publish: true, ...save, opId: opId() }))).code).toBe('FORBIDDEN')
    expect(await t.run((ctx) => ctx.db.query('changes').collect())).toHaveLength(0)
    expect(await as.cook.mutation(api.entries.save, { publish: true, ...save, opId: opId() })).toMatchObject({ rev: 2 })
    expect(await as.admin.query(api.sites.meta, { site: 'restaurant' })).toMatchObject({ site: { slug: 'restaurant' } })
  })
})

describe('session lifetime', () => {
  // Wrong behaviour caught: an owner who edits a few times a month needs a new code each time, or a session never ends.
  it('a session unused for 20 days still works, and one unused for 31 days does not', async () => {
    // Timers are fake too: convex-test holds the job that ends the session in one, and 30 days do not fit a real one.
    vi.useFakeTimers({ now: CORPUS_NOW })
    vi.stubEnv('SITE_URL', 'https://ginko.test')
    vi.stubEnv('CONVEX_SITE_URL', 'https://ginko-test.convex.site')
    vi.stubEnv('BETTER_AUTH_SECRETS', `1:${'0123456789abcdef'.repeat(4)}`)
    vi.stubEnv('BCN_AUTH_PROXY_IP_SECRET', 'fedcba9876543210'.repeat(4))
    const { t } = await setup()
    // The session as a sign-in makes it: Better Auth sets its end from the settings in auth.ts.
    const sid = await t.run(async (ctx) => {
      const { internalAdapter } = await (await createAuth(ctx)).$context
      return (await internalAdapter.createSession(people.owner)).id
    })
    const signedInAt = Date.now()
    const owner = t.withIdentity({ subject: people.owner, sid })
    const DAY = 24 * 60 * 60 * 1000

    vi.setSystemTime(signedInAt + 20 * DAY)
    expect(await owner.query(api.sites.meta, { site: 'restaurant' })).toMatchObject({ site: { slug: 'restaurant' } })
    vi.setSystemTime(signedInAt + 31 * DAY)
    expect((await errorOf(owner.query(api.sites.meta, { site: 'restaurant' }))).code).toBe('FORBIDDEN')
  })
})
