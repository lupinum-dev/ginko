// Moves one site from a platform on 0.18 to another platform on 0.19 (internals/migrations.md, "One site from a 0.18
// platform"). It works on Convex backups (`npx convex export --include-file-storage`) and never talks to a deployment:
//   pnpm ops:move-site cut <backup.zip> <site> <one-site.zip>    only this site's rows and files, for `convex import --append`
//   pnpm ops:move-site compare <before.zip> <after.zip> <site>   what differs for the site between two ZIPs; writes nothing
// Every row and file gets a new id, in all places that name it: Convex never takes an id again that the deployment had
// before, and the target may hold an older copy of the site. So `compare` reads the one-site ZIP as "before", or two
// backups of the same platform.
// `compare` prints ids and field names, never content. It ends with exit code 1 when a line needs a look.
import { execFileSync } from 'node:child_process'
import { randomFillSync, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { carryPrints, entryBytes, type Schema } from '../packages/ginko/src/internal.ts'

type Row = Record<string, unknown> & { _id: string }
type Table = Row[]

const linesOf = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [])
const tableOf = (dir: string, table: string): Table => linesOf(join(dir, table, 'documents.jsonl')).map((line) => JSON.parse(line) as Row)

/** The site's rows per table: its own row, and every row that names it in `site`. Accounts and settings of people belong to no site. */
export function siteTables(dir: string, slug: string): Map<string, Table> {
  const [site, ...others] = tableOf(dir, 'sites').filter((row) => row.slug === slug)
  if (!site) throw new Error(`The backup has no site “${slug}”.`)
  // `convex import` does not look at slugs: a copy that was not removed first leaves the platform with two.
  if (others.length) throw new Error(`The backup has ${others.length + 1} sites “${slug}”: ${[site, ...others].map((row) => row._id).join(', ')}. The platform answers for none of them until only one is left.`)
  const tables = new Map<string, Table>([['sites', [site]]])
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_') || name === 'sites' || !existsSync(join(dir, name, 'documents.jsonl'))) continue
    const rows = tableOf(dir, name).filter((row) => row.site === site._id)
    if (rows.length) tables.set(name, rows)
  }
  return tables
}

/** The stored files of the site: originals, processed copies, variants and replaced versions, by their storage id in `uploads`. */
function filesOf(dir: string, tables: Map<string, Table>): Table {
  const uploads = JSON.stringify(tables.get('uploads') ?? [])
  return tableOf(dir, '_storage').filter((row) => uploads.includes(`"${row._id}"`))
}

const ID_CHARS = '0123456789abcdefghjkmnpqrstvwxyz'
/** The checksum at the end of a Convex id: Fletcher-16 with sums modulo 256. */
function checksum(bytes: Uint8Array): [number, number] {
  let [a, b] = [0, 0]
  for (const byte of bytes) { a = (a + byte) & 255; b = (b + a) & 255 }
  return [a, b]
}

/** A new id for the same table as `id`: table number, 16 bytes (the last two are the day it was made), checksum. Throws when `id` is not built like that. */
export function newId(id: string): string {
  const bits = [...id].map((char) => ID_CHARS.indexOf(char).toString(2).padStart(5, '0')).join('')
  const bytes = Uint8Array.from({ length: Math.floor(bits.length / 8) }, (_, i) => Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2))
  const end = bytes.length - 2
  const [a, b] = checksum(bytes.subarray(0, end))
  if (end < 17 || bytes[end] !== a || bytes[end + 1] !== b) throw new Error(`“${id}” is not an id this command knows.`)
  randomFillSync(bytes, end - 16, 14)
  bytes.set(checksum(bytes.subarray(0, end)), end)
  const text = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('')
  return text.match(/.{1,5}/g)!.map((part) => ID_CHARS[Number.parseInt(part.padEnd(5, '0'), 2)]).join('')
}

/** Writes the site's part of the unpacked backup `from` to the folder `to`; returns the rows per table and the drafts whose plan stops. */
export function cutSite(from: string, slug: string, to: string): { counts: Record<string, number>; plans: string[] } {
  const tables = siteTables(from, slug)
  const site = tables.get('sites')![0]!
  const schema = site.schema as unknown as Schema
  if ((schema as { format?: unknown }).format !== undefined) throw new Error(`“${slug}” is stored in the form of 0.19 already. This command moves a site from a 0.18 platform.`)
  if (site.deleting) throw new Error(`“${slug}” is being deleted in this backup.`)
  const files = filesOf(from, tables)
  if (files.length) tables.set('_storage', files)

  // The counter that 0.19 keeps of what waits beside the entries (`2026-12-01-recount-waiting` set it for older sites).
  site.waitingBytes = (tables.get('pendingChanges') ?? []).reduce((sum, row) => sum + entryBytes(row.fields as never, row.prints as never), 0)
  const ids = new Map([...tables.values()].flat().map(({ _id }) => [_id, newId(_id)]))
  // An id stands alone in a value or inside a text (`$file.<id>`, `$legal.<id>`), and has the same length as its new one.
  const renamed = (row: Row) => JSON.parse(JSON.stringify(row).replace(/[0-9a-z]{31,}/g, (id) => ids.get(id) ?? id)) as Row
  const plans: string[] = []
  for (const [name, rows] of tables) {
    const lines = rows.map((old) => {
      const row = renamed(old)
      // A new id in a text changes the text a translation was made from, not its meaning.
      const values = name === 'entries' ? 'data' : name === 'pendingChanges' ? 'fields' : undefined
      const fields = schema.bricks[String(row.brick ?? '')]?.fields
      if (values && fields) row.prints = carryPrints(fields, old[values] as never, row[values] as never, row.prints as never, schema.locales[0]!)
      // A backup holds no scheduled runs: a planned draft would stay planned for ever. It becomes a stopped plan, which
      // the Studio shows on Today, so its owner plans it again.
      if (name === 'entries' && row.publishAt !== undefined) {
        plans.push(row._id)
        row.stopped = { at: row.publishAt, reason: { code: 'late' } }
        delete row.publishAt
        delete row.publishJob
      }
      // The address of a stored file: an older copy of the site on the target may still hold a file with the same one.
      if (name === '_storage') row.internalId = randomUUID()
      return `${JSON.stringify(row)}\n`
    })
    mkdirSync(join(to, name), { recursive: true })
    writeFileSync(join(to, name, 'documents.jsonl'), lines.join(''))
  }
  const names = files.length ? readdirSync(join(from, '_storage')) : []
  for (const { _id } of files) {
    const file = names.find((n) => n === _id || n.startsWith(`${_id}.`))
    if (!file) throw new Error(`The backup has no file ${_id}. Make it with --include-file-storage.`)
    cpSync(join(from, '_storage', file), join(to, '_storage', file.replace(_id, ids.get(_id)!)))
  }
  return { counts: Object.fromEntries([...tables].map(([name, rows]) => [name, rows.length])), plans }
}

/** What the move, the platform's migrations and the first 0.19 release change by design; everything else needs a look. */
const EXPECTED: Record<string, string[]> = {
  sites: ['schema', 'schemaRev', 'contentRev', 'release', 'waitingBytes', 'agentReview', 'digestAt'],
  entries: ['name', 'nameFixed'],
  memberships: ['role', 'grants'],
  invites: ['role', 'grants'],
  agentKeys: ['review'],
  pushKeys: ['lastUsedAt'],
}
const EXPECTED_NEW = ['changes', 'migrationsApplied', 'datedChanges', 'rateWindows']

/** Compares the site in two unpacked backups, row by row. `look` holds the lines that the move does not explain. */
export function compareSite(before: string, after: string, slug: string): { summary: string[]; look: string[] } {
  const [old, now] = [siteTables(before, slug), siteTables(after, slug)]
  old.set('_storage', filesOf(before, old))
  now.set('_storage', filesOf(after, now))
  const summary: string[] = []
  const look: string[] = []
  for (const name of [...new Set([...old.keys(), ...now.keys()])].sort()) {
    const was = new Map((old.get(name) ?? []).map((row) => [row._id, row]))
    const is = new Map((now.get(name) ?? []).map((row) => [row._id, row]))
    const changed = new Map<string, number>()
    let same = 0
    for (const [id, a] of was) {
      const b = is.get(id)
      if (!b) { look.push(`${name} ${id}: missing`); continue }
      const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !isDeepStrictEqual(a[key], b[key]))
      if (!fields.length) same++
      const lines: string[] = []
      for (const field of fields) {
        changed.set(field, (changed.get(field) ?? 0) + 1)
        if (EXPECTED[name]?.includes(field)) continue
        const [x, y] = [a[field], b[field]]
        const inner = field === 'data' && x && y ? [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((key) => !isDeepStrictEqual((x as Row)[key], (y as Row)[key])) : []
        lines.push(`${field} ${y === undefined ? 'is gone' : x === undefined ? 'is new' : 'differs'}${inner.length ? ` (${inner.join(', ')})` : ''}`)
      }
      if (lines.length) look.push(`${name} ${id}${typeof a.brick === 'string' ? ` (${a.brick})` : ''}: ${lines.join(', ')}`)
    }
    const added = [...is.keys()].filter((id) => !was.has(id))
    if (!EXPECTED_NEW.includes(name)) for (const id of added) look.push(`${name} ${id}: new`)
    summary.push(`${name}: ${was.size} before, ${is.size} after, ${same} the same${added.length ? `, ${added.length} new` : ''}${[...changed].map(([field, count]) => `, ${field} changed in ${count}`).join('')}`)
  }
  // A member is found by their account id, and accounts belong to the platform, not to the site.
  const accounts = new Set(tableOf(join(after, '_components', 'betterAuth'), 'user').map((row) => row.id))
  for (const row of now.get('memberships') ?? []) if (!accounts.has(row.user)) look.push(`memberships ${row._id}: the person has no account on this platform`)
  return { summary, look }
}

function main([command, ...args]: string[]) {
  const work = mkdtempSync(join(tmpdir(), 'ginko-move-'))
  const unpack = (zip: string, name: string) => {
    execFileSync('unzip', ['-q', resolve(zip), '-d', join(work, name)])
    return join(work, name)
  }
  try {
    const [first, second, third] = args
    if (command === 'cut' && first && second && third) {
      if (existsSync(third)) throw new Error(`${third} exists already.`)
      const out = join(work, 'out')
      const { counts, plans } = cutSite(unpack(first, 'in'), second, out)
      execFileSync('zip', ['-q', '-r', resolve(third), '.'], { cwd: out })
      for (const [table, count] of Object.entries(counts)) console.log(`${table}: ${count}`)
      if (plans.length) console.log(`Planned drafts that must be planned again in the Studio: ${plans.length} (${plans.join(', ')})`)
    } else if (command === 'compare' && first && second && third) {
      const { summary, look } = compareSite(unpack(first, 'before'), unpack(second, 'after'), third)
      for (const line of summary) console.log(line)
      console.log(look.length ? `\nLook at these ${look.length}:\n${look.map((line) => `  ${line}`).join('\n')}` : '\nNothing else differs.')
      if (look.length) process.exitCode = 1
    } else throw new Error('Usage: pnpm ops:move-site cut <backup.zip> <site> <one-site.zip> | compare <before.zip> <after.zip> <site>')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
