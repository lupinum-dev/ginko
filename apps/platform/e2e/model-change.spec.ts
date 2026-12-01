// A site built before a rename keeps working after the release (D4, keepOld): the restaurant site running on port 3000
// (nuxt dev: it reads the bundle on every request) shows `contact.phone` in the footer of every page; a release renames
// it to `telephone`, and the bundle still answers `phone` with its value. The phone is first set to a value other than
// the site file's default: a page fills a field the bundle does not answer with that default, so with the seeded value
// a missing old name would look the same. With `keepOld: 0` the footer shows the default and this test fails. Runs last
// (its own Playwright project): the platform schema stays renamed until the next reset.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { agentCall, agentKeyFor, assertLocal, serverDir } from './local'

const SITE = 'http://localhost:3000'
const convex = (...args: string[]) => execFileSync('npx', ['convex', ...args], { cwd: serverDir, encoding: 'utf8', env: { ...process.env, CONVEX_AGENT_MODE: 'anonymous' } })

interface Site { _id: string; slug: string; schemaRev: number; contentRev: number; schema: { bricks: Record<string, { fields: Record<string, unknown> }>; migrations: unknown[] } }

function bundlePhone(): string {
  const out = convex('run', 'bundle:build', JSON.stringify({ slug: 'restaurant', locale: 'de' }))
  return (JSON.parse(out.slice(out.indexOf('{'))) as { bricks: { contact: { data: { phone: string } } } }).bricks.contact.data.phone
}

test('a site built before a rename shows the old field on every page after the release', async ({ page, request }) => {
  test.setTimeout(180_000)
  assertLocal()
  // The site file's default for contact.phone is +43 662 000 000; this value is not it.
  const written = await agentCall(agentKeyFor('wirtin@example.test'), 'ginko_write', { brick: 'contact', fields: { phone: '+43 662 000 111' }, publish: true })
  expect(written.isError, written.text.join(' ')).toBe(false)
  const phone = bundlePhone()
  expect(phone).toBe('+43 662 000 111')
  const site = convex('data', 'sites', '--limit', '50', '--format', 'jsonLines').trim().split('\n').map((l) => JSON.parse(l) as Site).find((s) => s.slug === 'restaurant')!
  const schema = structuredClone(site.schema)
  const contact = schema.bricks.contact!
  contact.fields.telephone = contact.fields.phone
  delete contact.fields.phone
  schema.migrations.push({ id: '2026-12-01-telephone', rename: [{ from: 'contact.phone', to: 'telephone' }], remove: [], fill: [], keepOld: 30 })
  convex('run', 'release:release', JSON.stringify({ site: site._id, actor: 'pushkey:e2e', commit: randomBytes(20).toString('hex'), expectedSchemaRev: site.schemaRev, expectedContentRev: site.contentRev, schema, writes: [] }))

  const sitemap = await (await request.get(`${SITE}/sitemap.xml`)).text()
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname)
  expect(paths.length).toBeGreaterThan(3)
  for (const path of paths) {
    const response = await page.goto(`${SITE}${path}`)
    expect(response?.status(), path).toBe(200)
    // The footer's phone link: the field's value as the page shows it.
    await expect(page.locator('footer a[href^="tel:"]'), path).toHaveText(phone)
  }
})
