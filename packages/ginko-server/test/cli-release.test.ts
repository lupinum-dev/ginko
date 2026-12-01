// The CLI's release and check (packages/ginko/src/cli) against the platform's HTTP routes and the
// release mutation: the CLI's fetch is routed into convex-test, so the whole SPEC 5.1 path runs.
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import restaurant from '../../../sites/restaurant/ginko.config.ts'
import { check } from '../../../packages/ginko/src/cli/check.ts'
import { createPlatform, type Platform } from '../../../packages/ginko/src/cli/platform.ts'
import { plan } from '../../../packages/ginko/src/cli/plan.ts'
import { release, type ReleaseInput } from '../../../packages/ginko/src/cli/release.ts'
import { CliError } from '../../../packages/ginko/src/cli/model.ts'
import type { Problem } from '../../../packages/ginko/src/cli/problems.ts'
import { f, type Migration, type SiteInput } from '../../../packages/ginko/src/core/index.ts'
import { api, internal } from '../convex/_generated/api'
import { setup } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>

const COMMIT = 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a1b2c3d4'

// The restaurant site with a new translatable `menu.title`, filled from `name` by a migration.
const menu = restaurant.bricks.menu
const withTitle: SiteInput = {
  ...restaurant,
  bricks: {
    ...restaurant.bricks,
    menu: {
      ...menu, fields: { ...menu.fields, title: f.text('Titel', { max: 120 }) },
      // A required field with no default must be asked by the create task, which lists its fields.
      tasks: menu.tasks.map((task) => (task.kind === 'create' ? { ...task, fields: [...task.fields, 'title'] } : task)),
    },
  },
}
/** The migration file that fills `menu.title` of withTitle. */
const TITLE_FILES: Record<string, Migration> = { '2026-11-01-menu-title': { fill: { 'menu.title': (entry) => entry.name } } }

let sleeps: number[] = []

async function platformFor(s: Setup, onPost?: () => Promise<void>): Promise<{ platform: Platform; posts: () => number }> {
  const { key } = await s.as.owner.mutation(api.release.createPushKey, { site: 'restaurant', label: 'CI', scopes: ['release', 'check'] })
  let posts = 0
  const platform = createPlatform({
    url: 'https://platform.test',
    key,
    fetch: async (url, init) => {
      const { pathname, search } = new URL(url)
      if (pathname === '/release' && init?.method === 'POST') {
        posts++
        await onPost?.()
      }
      return s.t.fetch(pathname + search, init)
    },
  })
  return { platform, posts: () => posts }
}

function inputFor(platform: Platform, config: SiteInput, commit = COMMIT, branchHead = COMMIT): ReleaseInput {
  return {
    config,
    migrations: config === withTitle ? TITLE_FILES : {},
    commit,
    platform,
    branchHead: async () => branchHead,
    sleep: async (ms) => { sleeps.push(ms) },
    log: () => undefined,
  }
}

async function storedSite(s: Setup) {
  return (await s.t.run((ctx) => ctx.db.get(s.site)))!
}

async function menuRows(s: Setup) {
  return s.t.run(async (ctx) => (await ctx.db.query('entries').collect()).filter((e) => e.brick === 'menu'))
}

describe('ginko release and check against the platform (SPEC 5.1, 5.3)', () => {
  it('a change between state and release is CHANGED_SINCE, retried after 2 s, and then released', async () => {
    sleeps = []
    const s = await setup()
    let raced = false
    const { platform } = await platformFor(s, async () => {
      // Another entry appears after the CLI read the state: the first POST is stale.
      if (raced) return
      raced = true
      await s.t.run(async (ctx) => {
        const { _id: _ignored, _creationTime: _time, ...row } = (await ctx.db.get(s.entries['menu-saibling']!))!
        await ctx.db.insert('entries', { ...row, order: 99 })
        const site = (await ctx.db.get(s.site))!
        await ctx.db.patch(s.site, { contentRev: site.contentRev + 1 })
      })
    })
    const outcome = await release(inputFor(platform, withTitle))
    expect(outcome).toEqual({ deploy: true, schemaRev: 2, contentRev: 3 })
    expect(sleeps).toEqual([2000])
    const rows = await menuRows(s)
    expect(rows.length).toBeGreaterThan(8)
    expect(rows.every((e) => e.data.title !== undefined)).toBe(true)
  })

  it('the same commit twice gives the same answer and the second run changes nothing', async () => {
    const s = await setup()
    const { platform, posts } = await platformFor(s)
    const first = await release(inputFor(platform, withTitle))
    const second = await release(inputFor(platform, withTitle))
    expect(first).toEqual({ deploy: true, schemaRev: 2, contentRev: 2 })
    expect(second).toEqual(first)
    expect(posts()).toBe(2)
    expect((await storedSite(s)).schemaRev).toBe(2)
  })

  it('a retry whose commit is no longer the head of main releases nothing', async () => {
    sleeps = []
    const s = await setup()
    let raced = false
    const { platform, posts } = await platformFor(s, async () => {
      // The first POST is stale (CHANGED_SINCE), and a newer commit lands on main while the CLI waits.
      if (raced) return
      raced = true
      await s.t.run(async (ctx) => {
        const site = (await ctx.db.get(s.site))!
        await ctx.db.patch(s.site, { contentRev: site.contentRev + 1 })
      })
    })
    const outcome = await release(inputFor(platform, withTitle, COMMIT, 'ffffffffffffffffffffffffffffffffffffffff'))
    expect(outcome).toEqual({ deploy: false, reason: 'superseded' })
    expect(posts()).toBe(1)
    expect(sleeps).toEqual([2000])
    expect((await storedSite(s)).schemaRev).toBe(1)
  })

  it('a rejected schema change stops before anything is sent, and the message names the fix', async () => {
    const s = await setup()
    const { platform, posts } = await platformFor(s)
    const fields = { ...menu.fields }
    delete (fields as Record<string, unknown>).allergens
    // The tasks no longer list the field either, so the only problem left is the missing retirement.
    const tasks = menu.tasks.map((task) => ('fields' in task && task.fields ? { ...task, fields: task.fields.filter((name) => name !== 'allergens') } : task))
    const removed: SiteInput = { ...restaurant, bricks: { ...restaurant.bricks, menu: { ...menu, fields, tasks } } }
    const error = await release(inputFor(platform, removed)).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CliError)
    expect((error as Error).message).toContain('menu.allergens')
    expect((error as Error).message).toContain('migration file')
    expect(posts()).toBe(0)
    expect((await storedSite(s)).schemaRev).toBe(1)
  })

  it('a revoked key ends the release with the platform code UNAUTHORIZED', async () => {
    const s = await setup()
    const created = await s.as.owner.mutation(api.release.createPushKey, { site: 'restaurant', label: 'alt', scopes: ['release'] })
    await s.as.owner.mutation(api.release.revokePushKey, { site: 'restaurant', key: created.id })
    const revoked = createPlatform({
      url: 'https://platform.test',
      key: created.key,
      fetch: (url, init) => s.t.fetch(new URL(url).pathname + new URL(url).search, init),
    })
    await expect(release(inputFor(revoked, withTitle))).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect((await storedSite(s)).schemaRev).toBe(1)
  })

  it('check reports the release and writes nothing', async () => {
    const s = await setup()
    const { platform, posts } = await platformFor(s)
    const lines: string[] = []
    const root = fileURLToPath(new URL('../../../sites/restaurant/', import.meta.url))
    const noFetch = async () => { throw new Error('no external link check expected') }
    expect(await check({ config: withTitle, migrations: TITLE_FILES, connect: () => platform, root, configFile: 'ginko.config.ts', fetch: noFetch, log: (line) => lines.push(line), problems: [] })).toBe(true)
    expect(lines.join('\n')).toContain('OK: A release with this schema would be accepted.')
    expect(posts()).toBe(0)
    const site = await storedSite(s)
    expect({ schemaRev: site.schemaRev, contentRev: site.contentRev }).toEqual({ schemaRev: 1, contentRev: 1 })
    expect((await menuRows(s)).every((e) => e.data.title === undefined)).toBe(true)
  })

  // Wrong behaviour caught: a release that deletes entries for good says so only after it ran, or not at all; or it does
  // not say which texts link to the removed entries (their links turn into plain text).
  it('check names the entries a removed brick deletes before anything else, and the texts that link to them', async () => {
    const s = await setup()
    const legal = s.entries.legal!
    await s.t.run((ctx) => ctx.db.patch(legal, { data: { imprint: { de: 'Siehe [Hinweis]($notices.hinweis).' } } }))
    const { platform } = await platformFor(s)
    const { notices: _, ...bricks } = restaurant.bricks
    const config: SiteInput = { ...restaurant, bricks }
    const count = (await s.t.run((ctx) => ctx.db.query('entries').collect())).filter((e) => e.brick === 'notices').length
    const lines: string[] = []
    const root = fileURLToPath(new URL('../../../sites/restaurant/', import.meta.url))
    const noFetch = async () => { throw new Error('no external link check expected') }
    await check({ config, migrations: { '2026-12-01-no-notices': { remove: ['notices'] } }, connect: () => platform, root, configFile: 'ginko.config.ts', fetch: noFetch, log: (line) => lines.push(line), problems: [] })
    expect(lines[1]).toMatch(new RegExp(`^Removing the brick “notices” deletes its ${count} entries for good`))
    expect(lines[2]).toBe(`1 text links to entries of “notices”. After the release these links show as plain text: ${legal}.`)
  })
})

// Wrong behaviour caught: ginko check says a release would be accepted, and the release then refuses a new field that
// takes a name a website built before its rename still reads; or the two say it in different words.
it('check and release refuse a new field with a still-answered old name in the same words', async () => {
  const s = await setup()
  const { platform } = await platformFor(s)
  const contact = restaurant.bricks.contact
  const { phone, ...fields } = contact.fields
  const renamed: SiteInput = { ...restaurant, bricks: { ...restaurant.bricks, contact: { ...contact, fields: { ...fields, telephone: phone } } } }
  const again: SiteInput = { ...restaurant, bricks: { ...restaurant.bricks, contact: { ...contact, fields: { ...fields, telephone: phone, phone: f.text('Zweites Telefon', { optional: true }) } } } }
  const migrations: Record<string, Migration> = { '2026-12-01-telephone': { rename: { 'contact.phone': 'telephone' } } }
  await release({ ...inputFor(platform, renamed), migrations })

  const lines: string[] = []
  const root = fileURLToPath(new URL('../../../sites/restaurant/', import.meta.url))
  const noFetch = async () => { throw new Error('no external link check expected') }
  const problems: Problem[] = []
  expect(await check({ config: again, migrations, connect: () => platform, root, configFile: 'ginko.config.ts', fetch: noFetch, log: (line) => lines.push(line), problems })).toBe(false)
  expect(problems.map((p) => [p.code, p.path])).toEqual([['diff.oldNameStillAnswered', 'contact.phone']])
  const refusal = lines.find((line) => line.includes('was the name of'))!
  expect(refusal).toMatch(/^  ✗ contact\.phone: “contact\.phone” was the name of “telephone” before a rename, and websites built before it still read that name\. The name is free again on \d{4}-\d{2}-\d{2}\.$/)
  const refused = await release({ ...inputFor(platform, again, 'b'.repeat(40), 'b'.repeat(40)), migrations }).then(() => undefined, (error: unknown) => error)
  expect(refused).toBeInstanceOf(CliError)
  expect((refused as CliError).message).toContain(refusal)
})

// Phase 10: a new deployment starts with sites:bootstrap and release:bootstrapKey (deploy key only);
// the first `ginko release` then brings the whole schema and creates the singles.
it('a bootstrapped site takes its first release through the CLI path', async () => {
  const s = await setup()
  await s.t.mutation(internal.sites.bootstrap, { slug: 'linde', name: 'Gasthaus zur Linde', url: 'https://ginko-demo-restaurant.vercel.app' })
  const { key } = await s.t.mutation(internal.release.bootstrapKey, { site: 'linde', label: 'CI', scopes: ['release', 'check'] })
  expect(key).toMatch(/^ginko_linde_[a-z0-9]{32}$/)
  const platform = createPlatform({ url: 'https://platform.test', key, fetch: async (url, init) => { const { pathname, search } = new URL(url); return s.t.fetch(pathname + search, init) } })
  const outcome = await release(inputFor(platform, { ...restaurant, site: 'linde' }))
  expect(outcome).toMatchObject({ deploy: true, schemaRev: 2 })
  const site = (await s.t.run((ctx) => ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', 'linde')).unique()))!
  const singles = (await s.t.run((ctx) => ctx.db.query('entries').collect())).filter((e) => e.site === site._id).map((e) => e.brick).sort()
  expect(singles).toEqual(['contact', 'gallery', 'hours', 'legal', 'seo'])
})

// Wrong behaviour caught: the CLI checks the entries with a removed column still in them (or without it while the
// server keeps it), so check and release disagree on what the rows hold.
it('a removed column: the candidate holds the rows the server writes', async () => {
  const s = await setup()
  const { platform } = await platformFor(s)
  const lunch = restaurant.bricks.lunch
  const days = lunch.fields.days as typeof lunch.fields.days & { of: Record<string, unknown> }
  const { allergens: _, ...columns } = days.of
  const config: SiteInput = { ...restaurant, bricks: { ...restaurant.bricks, lunch: { ...lunch, fields: { ...lunch.fields, days: { ...days, of: columns } as typeof days } } } }
  const migrations: Record<string, Migration> = { '2026-12-01-no-allergens': { remove: ['lunch.days.allergens'] } }
  const planned = await plan(await platform.state('restaurant'), config, migrations)
  expect(planned.rejected).toEqual([])
  await release({ ...inputFor(platform, config), migrations })
  const stored = await s.t.run(async (ctx) => (await ctx.db.query('entries').collect()).filter((e) => e.brick === 'lunch'))
  const changed = new Map(planned.candidate!.changed.map((c) => [c.id, c.data]))
  expect(stored.length).toBeGreaterThan(0)
  for (const entry of stored) expect(changed.get(entry._id)).toEqual(entry.data)
})
