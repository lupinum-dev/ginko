// Icons named by a text with `format: 'icon'`: the platform knows the Lucide set, refuses a name it does not have, puts
// the drawing of each used name into the bundle.
import { describe, expect, it } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Schema } from '@lupinum/ginko/internal'
import { errorOf, opId, setup } from './setup'

/** The restaurant; events get an optional icon. */
async function iconSetup() {
  const s = await setup()
  await s.t.run(async (ctx) => {
    const schema = (await ctx.db.get(s.site))!.schema as Schema
    schema.bricks.events!.fields.icon = { type: 'text', label: 'Symbol', format: 'icon', optional: true }
    await ctx.db.patch(s.site, { schema })
  })
  const create = (icon: string) => s.as.owner.mutation(api.entries.create, {
    site: 'restaurant', opId: opId(), brick: 'events', data: { title: { de: 'Fest' }, when: { from: '2026-11-20', to: '2026-11-20' }, description: { de: 'Text' }, icon }, publish: {},
  })
  return { ...s, create }
}

describe('icon names in saves', () => {
  // Wrong behaviour caught: a name the set does not have is saved, and the page draws nothing where the icon should be.
  it('refuses a name the set does not have', async () => {
    const s = await iconSetup()
    expect(await errorOf(s.create('gibt-es-nicht'))).toMatchObject({ code: 'INVALID' })
    expect(JSON.stringify(await errorOf(s.create('gibt-es-nicht')))).toContain('ist kein Icon')
  })

  // Wrong behaviour caught: an older stored `lucide:` value, or an alias of the set, is refused at the next save.
  it.each(['leaf', 'lucide:leaf'])('accepts %s', async (icon) => {
    expect(await (await iconSetup()).create(icon)).toMatchObject({ entry: expect.any(String) })
  })
})

describe('icon drawings in the bundle', () => {
  // Wrong behaviour caught: the bundle lacks the drawing (the page draws nothing), carries it twice, or carries the set.
  it('carries the drawing of each used name once', async () => {
    const s = await iconSetup()
    for (const icon of ['leaf', 'lucide:leaf', 'sprout']) await s.create(icon)
    const bundle = await s.t.query(internal.bundle.build, { slug: 'restaurant', locale: 'de' })
    expect(Object.keys(bundle.icons ?? {})).toEqual(['leaf', 'sprout'])
    expect(bundle.icons!.leaf).toEqual({ body: expect.stringContaining('<path'), viewBox: '0 0 24 24' })
  })

  // Wrong behaviour caught: every bundle gets an `icons` key, which changes every site's bundle and the contract fixtures.
  it('has no icons key while no entry names one', async () => {
    const s = await iconSetup()
    const bundle = await s.t.query(internal.bundle.build, { slug: 'restaurant', locale: 'de' })
    expect(Object.hasOwn(bundle, 'icons')).toBe(false)
  })
})
