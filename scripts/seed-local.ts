// Local demo: resets the restaurant site in the LOCAL Convex backend to the contract corpus and
// prints invite links for the owner, the cook and the service staff (SPEC 13 roles). Run after `pnpm local:dev` created the site:
//   node --experimental-strip-types scripts/seed-local.ts            (content, members and invites)
//   node --experimental-strip-types scripts/seed-local.ts --content  (content only; members stay)
//   ... --many menu=140   adds 140 copies of the brick's first corpus entry, each with its own name and a long
//                         description (a site at volume, for the Studio's volume test)
//   ... --many menu=110@menu-schnitzel   copies that corpus entry (by its id) instead, with its dated `changes`: each
//                         copy brings its own planned change (the cap of 100 planned rows on Changes)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { runningPeriod, type Repeats } from '../packages/ginko/src/core/periods.ts'
import { addDays, startOfWeek, todayIn, weekInfo, type SiteWeek } from '../packages/ginko/src/core/time.ts'

const server = new URL('../packages/ginko-server/', import.meta.url).pathname
const env = readFileSync(`${server}.env.local`, 'utf8')
if (!/^CONVEX_DEPLOYMENT=anonymous/m.test(env)) throw new Error('packages/ginko-server/.env.local points at a non-local deployment. Stopped.')
// A deploy key wins over .env.local in the Convex CLI and would send this to the cloud.
if (process.env.CONVEX_DEPLOY_KEY) throw new Error('CONVEX_DEPLOY_KEY is set: this script is for the local backend only. Stopped.')

const corpus = JSON.parse(readFileSync(new URL('../contracts/restaurant/data.json', import.meta.url), 'utf8'))
const schema = JSON.parse(readFileSync(new URL('../contracts/restaurant/schema.json', import.meta.url), 'utf8')) as { timeZone: string; week: SiteWeek; bricks: Record<string, { repeats?: Repeats }> }
const today = todayIn(schema.timeZone)
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
// The corpus is written for the week of its own today (scripts/contracts.ts). Its dated changes move by whole weeks
// into this week, so a planned price stays as far ahead of today as the corpus has it, whatever the calendar says.
const shift = days(startOfWeek('2026-10-08', weekInfo(schema.week)), startOfWeek(today, weekInfo(schema.week)))
// The hours move too: with its own days, the winter closure would close the site for real from 27 December to 6 January.
// A yearly change keeps its days: it comes back on its next time whatever year the corpus names.
for (const entry of [...corpus.menu, ...corpus.hours] as { changes?: { from: string; until?: string; yearly?: true }[] }[]) {
  for (const change of entry.changes ?? []) {
    if (change.yearly) continue
    change.from = addDays(change.from, shift)
    if (change.until) change.until = addDays(change.until, shift)
  }
}
// A brick with `repeats` (the lunch): its weeks move by their start field so the newest one is the week before the
// running week. The running and the coming week stay empty: the cook enters this week from last week's copy, the
// owner the next one ahead, and Today shows the brick as due.
for (const [key, brick] of Object.entries(schema.bricks)) {
  if (!brick.repeats) continue
  const start = brick.repeats.start
  const entries: { data: Record<string, string> }[] = corpus[key] ?? []
  if (!entries.length) continue
  const newest = entries.map((e) => e.data[start]!).sort().at(-1)!
  const by = days(newest, addDays(runningPeriod(brick.repeats, schema.week, today).start, -7))
  for (const e of entries) e.data[start] = addDays(e.data[start]!, by)
}

const many = process.argv.indexOf('--many')
if (many !== -1) {
  const [brick, rest = ''] = (process.argv[many + 1] ?? '').split('=')
  const [count, from] = rest.split('@')
  const rows: { id: string; order?: number; data: Record<string, unknown>; changes?: unknown[] }[] | undefined = corpus[brick ?? '']
  const source = from ? rows?.find((r) => r.id === from) : rows?.[0]
  if (!rows?.length || !source || !Number(count)) throw new Error('Usage: --many <brick>=<count>[@<entry id>], for a brick the corpus has entries of.')
  const filler = 'Hausgemacht nach dem Rezept der Großmutter, mit Kräutern aus dem eigenen Garten und Gemüse vom Markt. '.repeat(4).trim()
  for (let i = 1; i <= Number(count); i++) {
    // Every translatable text gets a number (a list shows each copy by its own name); a longtext fills up to its limit.
    const data = Object.fromEntries(Object.entries(source.data).map(([key, value]) => [key, value && typeof value === 'object' && !Array.isArray(value) && typeof (value as Record<string, unknown>).de === 'string'
      ? { de: key === 'description' ? filler : `${(value as Record<string, string>).de} ${i}` }
      : value]))
    rows.push({ id: `${brick}-many-${i}`, order: rows.length + 1, data, ...(from && source.changes ? { changes: structuredClone(source.changes) } : {}) })
  }
}

const people = [
  { email: 'wirtin@example.test', role: 'owner' },
  { email: 'koch@example.test', role: 'kitchen' },
  // Service staff: only "Gericht heute aus" (browser test 4 of slice 6).
  { email: 'service@example.test', role: 'service' },
]
const args = process.argv.includes('--content') ? { site: 'restaurant', corpus } : { site: 'restaurant', corpus, people }
const out = execFileSync('npx', ['convex', 'run', 'seed:reset', JSON.stringify(args)], { cwd: server, encoding: 'utf8' })
console.log(out)
