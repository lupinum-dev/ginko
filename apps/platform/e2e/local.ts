// Helpers for the platform e2e tests (UI.md 9). They talk to the LOCAL Convex backend only: the
// deployment in packages/ginko-server/.env.local must be the anonymous local one, or every helper refuses.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import { expect, type Page } from '@playwright/test'
import { newestMail } from '../../../scripts/outbox.ts'
import de from '../../../packages/ginko-server/i18n/de.json' with { type: 'json' }
import en from '../../../packages/ginko-server/i18n/en.json' with { type: 'json' }
import es from '../../../packages/ginko-server/i18n/es.json' with { type: 'json' }

/** The code mail comes in the person's language, which an earlier English test may have stored. Its subject is `{label}: {code}`. */
const CODE_LABELS = [de, en, es].map((catalog) => `${catalog.mail.code.label}: `)
const isCodeSubject = (subject: string) => CODE_LABELS.some((label) => subject.startsWith(label))

/** The Convex project: `.env.local` (the local deployment) and the folder `npx convex` runs in. */
export const serverDir = new URL('../../../packages/ginko-server/', import.meta.url).pathname
const repoDir = new URL('../../../', import.meta.url).pathname

export function assertLocal() {
  if (process.env.CONVEX_DEPLOY_KEY) throw new Error('CONVEX_DEPLOY_KEY is set: the e2e tests write data and run against the local backend only. Stopped.')
  if (!/^CONVEX_DEPLOYMENT=anonymous/m.test(readFileSync(`${serverDir}.env.local`, 'utf8'))) {
    throw new Error('packages/ginko-server/.env.local is not the local Convex deployment. The e2e tests write data; stopped.')
  }
}

const script = (name: string, ...args: string[]) => execFileSync('node', ['--experimental-strip-types', `scripts/${name}`, ...args], { cwd: repoDir, encoding: 'utf8' })

/** Pushes the restaurant config and resets content, members and invites. Returns the invite links by email. */
export function resetAll(): Record<string, string> {
  assertLocal()
  script('push-local.ts')
  const out = script('seed-local.ts')
  const json = JSON.parse(out.slice(out.indexOf('{'))) as { links: { email: string; link: string }[] }
  return Object.fromEntries(json.links.map((l) => [l.email, l.link]))
}

/** The price of a dish as it is online now (the stored entry, in cents), read from the local backend. */
export function onlinePrice(dish: string): number | undefined {
  return storedDish(dish)?.price?.amount
}

/** A dish's stored values in the local backend: what a change for certain days never writes. */
export function storedDish(dish: string): { name?: { de?: string }; price?: { amount: number }; onMenu?: boolean; soldOut?: boolean } | undefined {
  assertLocal()
  const rows = execFileSync('npx', ['convex', 'data', 'entries', '--limit', '500', '--format', 'jsonLines'], { cwd: serverDir, encoding: 'utf8' })
  const entries = rows.trim().split('\n').map((l) => JSON.parse(l) as { brick: string; deletedAt?: number; data: { name?: { de?: string }; price?: { amount: number }; onMenu?: boolean; soldOut?: boolean } })
  return entries.find((e) => e.brick === 'menu' && !e.deletedAt && e.data.name?.de === dish)?.data
}

/** The rows of a dish's changes with days in the local backend (waiting, holding and stopped ones). */
export function datedRowsOf(dish: string): unknown[] {
  assertLocal()
  const read = (table: string) => execFileSync('npx', ['convex', 'data', table, '--limit', '500', '--format', 'jsonLines'], { cwd: serverDir, encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)
  const entry = read('entries').find((e) => e.brick === 'menu' && !e.deletedAt && (e.data as { name?: { de?: string } }).name?.de === dish)
  return entry ? read('datedChanges').filter((r) => r.entry === entry._id) : []
}

/**
 * A dish as the website gets it now: the German bundle item from the local backend, with a change that holds for a time
 * laid over its stored values (slice 3). `onlinePrice` reads the stored entry, which such a change never writes.
 */
export function shownDish(dish: string): { data: { price?: { amount: number }; onMenu?: boolean; soldOut?: boolean }; holding?: { from: string; until: string; data: Record<string, unknown> }[] } | undefined {
  assertLocal()
  const out = execFileSync('npx', ['convex', 'run', 'bundle:build', JSON.stringify({ slug: 'restaurant', locale: 'de' })], { cwd: serverDir, encoding: 'utf8' })
  const bundle = JSON.parse(out.slice(out.indexOf('{'))) as { bricks: Record<string, { items?: { data: { name?: string; price?: { amount: number }; onMenu?: boolean } }[] }> }
  return bundle.bricks.menu?.items?.find((item) => item.data.name === dish) as ReturnType<typeof shownDish>
}

/**
 * Resets the content only; members stay signed in and keep their rights. `many` adds copies (seed-local `--many`):
 * of the brick's first corpus entry, or of the corpus entry `from` with its dated changes.
 */
export function resetContent(many?: { brick: string; count: number; from?: string }) {
  assertLocal()
  script('seed-local.ts', '--content', ...(many ? ['--many', `${many.brick}=${many.count}${many.from ? `@${many.from}` : ''}`] : []))
}

/** The stored row of a dish in the local backend, by its German name. */
function dishRow(dish: string): { _id: string; name?: string } {
  assertLocal()
  const rows = execFileSync('npx', ['convex', 'data', 'entries', '--limit', '500', '--format', 'jsonLines'], { cwd: serverDir, encoding: 'utf8' })
  const found = rows.trim().split('\n').map((l) => JSON.parse(l) as { _id: string; brick: string; name?: string; deletedAt?: number; data: { name?: { de?: string } } })
    .find((e) => e.brick === 'menu' && !e.deletedAt && e.data.name?.de === dish)
  if (!found) throw new Error(`No dish "${dish}" in the local backend`)
  return found
}

/** The stored id of a dish (Studio addresses use it). */
export const dishId = (dish: string): string => dishRow(dish)._id

/** The id of a dish at the assistant door and in a bundle (D163): `menu/<name>`, the stored id while it has no name. */
export function dishBundleId(dish: string): string {
  const row = dishRow(dish)
  return row.name === undefined ? row._id : `menu/${row.name}`
}

/** An agent key of a member of the restaurant (local backend only); the token is what an assistant sends. */
export function agentKeyFor(email: string): string {
  assertLocal()
  const token = `ginko_agent_${randomBytes(16).toString('hex')}`
  const hash = createHash('sha256').update(token).digest('hex')
  const out = execFileSync('npx', ['convex', 'run', 'agent:devKey', JSON.stringify({ site: 'restaurant', email, hash })], { cwd: serverDir, encoding: 'utf8', env: { ...process.env, CONVEX_AGENT_MODE: 'anonymous' } })
  if (!out.includes('"ok": true') && !/ok:\s*true/.test(out)) throw new Error(`devKey for ${email} failed: ${out}`)
  return token
}

/** One MCP `tools/call` as the key's person (agent door, POST /mcp); returns the tool's text parts. */
export async function agentCall(token: string, tool: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string[] }> {
  assertLocal()
  const site = /^CONVEX_SITE_URL=(.+)$/m.exec(readFileSync(`${serverDir}.env.local`, 'utf8'))?.[1]?.trim()
  if (!site) throw new Error('CONVEX_SITE_URL is missing in packages/ginko-server/.env.local')
  const res = await fetch(`${site}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
  })
  const body = await res.json() as { result?: { isError?: boolean; content: { text: string }[] }; error?: { message: string } }
  if (!body.result) throw new Error(`MCP ${tool}: ${body.error?.message ?? res.status}`)
  return { isError: !!body.result.isError, text: body.result.content.map((c) => c.text) }
}

/** The newest sign-in code mailed to `email` (local outbox, GINKO_MAIL=outbox). */
export function codeFor(email: string): string {
  assertLocal()
  const code = newestMail(email, isCodeSubject)?.text.match(/(\d{8})/)?.[1]
  if (!code) throw new Error(`No sign-in code for ${email} in the outbox`)
  return code
}

/** Signs in through the real form with a code from the outbox. */
export async function signIn(page: Page, email: string) {
  await page.goto('/login', { waitUntil: 'networkidle' })
  await page.getByLabel('E-Mail-Adresse').fill(email)
  await page.getByRole('button', { name: 'Code senden' }).click()
  await page.getByLabel('Code').waitFor()
  await page.getByLabel('Code').fill(codeFor(email))
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))
}

/** Opens Schnell ändern and waits until the tasks are there. */
export async function openQuick(page: Page) {
  await page.goto('/s/restaurant', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { level: 2 }).first().waitFor()
}

/**
 * A task button of a card on Today (the cards of "Schnell ändern"): a due row of "Wartet auf dich" repeats the card's
 * first task with the same label, so a page-wide match would find two. By the cards, not the group's name, so it works
 * in every language of the Studio.
 */
export const todayTask = (page: Page, name: string) => page.locator('section[data-card]').getByRole('button', { name, exact: true })

/** A small valid PNG; `shade` makes its bytes (and so its hash) differ from other photos. */
/**
 * "Veröffentlichen …" then "Jetzt" in Alles bearbeiten (SPEC 15): typed input is saved on the way and goes online with
 * the unpublished changes. Speichern alone keeps them off the website.
 */
export async function publishNow(page: Page) {
  await page.getByRole('button', { name: 'Veröffentlichen …' }).first().click()
  await page.getByRole('button', { name: 'Jetzt veröffentlichen' }).first().click()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: /veröffentlicht/i }).first()).toBeVisible()
}

export function pngBytes(shade: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4)
    head.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc32(body))
    return Buffer.concat([head, body, tail])
  }
  const [w, h] = [48, 32]
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, (_, i) => [(shade + i * 3) % 256, 90, (shade * 7) % 256]).flat())])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}

/** A one-page PDF with `text` on it. */
export function pdfBytes(text: string): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${`BT /F1 12 Tf 10 50 Td (${text}) Tj ET`.length} >>\nstream\nBT /F1 12 Tf 10 50 Td (${text}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out)
}
