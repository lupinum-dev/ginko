// A site built before a rename keeps working after the release (D4, keepOld): the restaurant site running on port 3000
// reads `contact.phone`; a release renames it to `telephone`, and the bundle still answers `phone` with its value.
// Runs last (its own Playwright project): the platform schema stays renamed until the next reset.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { assertLocal, serverDir } from './local'

const SITE = 'http://localhost:3000'
const convex = (...args: string[]) => execFileSync('npx', ['convex', ...args], { cwd: serverDir, encoding: 'utf8', env: { ...process.env, CONVEX_AGENT_MODE: 'anonymous' } })

interface Site { _id: string; slug: string; schemaRev: number; contentRev: number; schema: { bricks: Record<string, { fields: Record<string, unknown> }>; migrations: unknown[] } }

function bundlePhone(): string {
  const out = convex('run', 'bundle:build', JSON.stringify({ slug: 'restaurant', locale: 'de' }))
  return (JSON.parse(out.slice(out.indexOf('{'))) as { bricks: { contact: { data: { phone: string } } } }).bricks.contact.data.phone
}

test('a site built before a rename answers every page with the old field after the release', async ({ request }) => {
  test.setTimeout(180_000)
  assertLocal()
  const phone = bundlePhone()
  const site = convex('data', 'sites', '--limit', '50', '--format', 'jsonLines').trim().split('\n').map((l) => JSON.parse(l) as Site).find((s) => s.slug === 'restaurant')!
  const schema = structuredClone(site.schema)
  const contact = schema.bricks.contact!
  contact.fields.telephone = contact.fields.phone
  delete contact.fields.phone
  schema.migrations.push({ id: '2026-12-01-telephone', rename: [{ from: 'contact.phone', to: 'telephone' }], remove: [], fill: [], keepOld: 30 })
  convex('run', 'release:release', JSON.stringify({ site: site._id, actor: 'pushkey:e2e', commit: randomBytes(20).toString('hex'), expectedSchemaRev: site.schemaRev, expectedContentRev: site.contentRev, schema, writes: [] }))
  expect(bundlePhone()).toBe(phone)

  const sitemap = await (await request.get(`${SITE}/sitemap.xml`)).text()
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname)
  expect(paths.length).toBeGreaterThan(3)
  for (const path of paths) {
    const response = await request.get(`${SITE}${path}`)
    expect(response.status(), path).toBe(200)
    expect(await response.text(), path).toContain(phone)
  }
})
