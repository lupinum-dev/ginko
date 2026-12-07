// The request counter of the content route (`bundle.admit`) when it cannot count: requests that arrive at once
// conflict on its one row per site and minute, and Convex gives up on the mutation after its retries. convex-test runs
// one function at a time, so the failed mutation is made by hand; everything else is the real platform.
import { v } from 'convex/values'
import { expect, it, vi } from 'vitest'
import { internalMutation } from '../convex/_generated/server'
import { setup } from './setup'

vi.mock('../convex/bundle', async (original) => {
  const real = await original<typeof import('../convex/bundle')>()
  const admit = internalMutation({
    args: { slug: v.string(), token: v.optional(v.string()) },
    handler: async () => { throw new Error('OptimisticConcurrencyControlFailure: documents read from or written to the "rateWindows" table changed') },
  })
  return { ...real, admit }
})

// Wrong behaviour caught: a page of a site answers 503 "the platform cannot be reached" because its request and
// others came at once (measured: 14 of 27 requests at once, on a site whose server sends no site token).
it('a request the counter could not count still gets the content, and an unknown site still gets 404', async () => {
  const { t } = await setup()
  const known = await t.fetch('/bundle/restaurant?format=4&locale=de')
  expect(known.status).toBe(200)
  expect(((await known.json()) as { site: string }).site).toBe('restaurant')
  expect((await t.fetch('/bundle/no-such-site?format=4&locale=de')).status).toBe(404)
})
