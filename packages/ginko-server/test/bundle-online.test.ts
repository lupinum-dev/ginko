// bundle.online (slice 6, section 3): what the Studio's website view shows. Wrong behaviour caught: the view shows a
// draft or an unpublished change (something no visitor sees), or files under other addresses than the public site, or
// misses what is online; any difference from the public endpoint for the same site and language.
import { expect, it } from 'vitest'
import { api } from '../convex/_generated/api'
import { opId, setup } from './setup'

it('is what the public endpoint returns for the same site and language, drafts left out', async () => {
  const s = await setup()
  await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'notices', data: { text: { de: 'Nur ein Entwurf' } } })
  for (const locale of ['de', 'en']) {
    const served = await (await s.t.fetch(`/bundle/restaurant?format=4&locale=${locale}&files=stable`)).json()
    const online = await s.as.cook.query(api.bundle.online, { site: 'restaurant', locale })
    expect(online).toEqual(served)
    expect(JSON.stringify(online)).not.toContain('Nur ein Entwurf')
  }
})
