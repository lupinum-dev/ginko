// Moves one site from a platform on 0.18 to another platform on 0.19 (internals/migrations.md, "One site from a 0.18
// platform"). It works on Convex backups (`npx convex export --include-file-storage`) and never talks to a deployment:
//   pnpm ops:move-site cut <backup.zip> <site> <one-site.zip> <target.zip>
//     only this site's rows and files, for `convex import --append`; <target.zip> is a fresh backup of the platform it
//     goes to, and `cut` stops when the site cannot go there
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

/** Counters, open upload tickets, codes of `ginko connect` and answers to repeated calls: worth nothing on another platform, and the daily clean-up deletes them. */
const SHORT_LIVED = ['rateWindows', 'uploadTickets', 'connectRequests', 'ops']

/** The site's rows per table: its own row, and every row that names it in `site`. Accounts and settings of people belong to no site. */
export function siteTables(dir: string, slug: string): Map<string, Table> {
  const [site, ...others] = tableOf(dir, 'sites').filter((row) => row.slug === slug)
  if (!site) throw new Error(`The backup has no site “${slug}”.`)
  // `convex import` does not look at slugs: a copy that was not removed first leaves the platform with two.
  if (others.length) throw new Error(`The backup has ${others.length + 1} sites “${slug}”: ${[site, ...others].map((row) => row._id).join(', ')}. The platform answers for none of them until only one is left.`)
  const tables = new Map<string, Table>([['sites', [site]]])
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_') || name === 'sites' || SHORT_LIVED.includes(name) || !existsSync(join(dir, name, 'documents.jsonl'))) continue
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

/** The bytes of a Convex id: table number, 16 bytes (the last two are the day it was made), checksum. Undefined when `text` is not one. */
function idBytes(text: string): Uint8Array | undefined {
  const bits = [...text].map((char) => ID_CHARS.indexOf(char)).map((n) => (n < 0 ? 'x' : n.toString(2).padStart(5, '0'))).join('')
  if (bits.includes('x')) return
  const bytes = Uint8Array.from({ length: Math.floor(bits.length / 8) }, (_, i) => Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2))
  const end = bytes.length - 2
  if (end < 17) return
  const [a, b] = checksum(bytes.subarray(0, end))
  return bytes[end] === a && bytes[end + 1] === b ? bytes : undefined
}

/** A new id for the same table as `id`: 14 random bytes. Throws when `id` is not a Convex id. */
export function newId(id: string): string {
  const bytes = idBytes(id)
  if (!bytes) throw new Error(`“${id}” is not an id this command knows.`)
  const end = bytes.length - 2
  randomFillSync(bytes, end - 16, 14)
  bytes.set(checksum(bytes.subarray(0, end)), end)
  const text = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('')
  return text.match(/.{1,5}/g)!.map((part) => ID_CHARS[Number.parseInt(part.padEnd(5, '0'), 2)]).join('')
}

const allIds = (dir: string) => readdirSync(dir).filter((name) => name === '_storage' || !name.startsWith('_')).flatMap((name) => tableOf(dir, name).map((row) => row._id))
const usersOf = (dir: string) => new Map(tableOf(join(dir, '_components', 'betterAuth'), 'user').map((row) => [row.id, row.email]))

/** Stops when the site's rows cannot go to the platform of the unpacked backup `target`; returns the members who could not sign in to the site there. */
function checkTarget(from: string, target: string, slug: string, tables: Map<string, Table>): string[] {
  if (tableOf(target, 'sites').some((row) => row.slug === slug)) throw new Error(`The target already holds a site “${slug}”. With two of them it answers for neither: delete that copy first.`)
  // The table number is a part of every id.
  const numbers = (dir: string) => new Map(tableOf(dir, '_tables').map((row) => [row.name, row.id]))
  const [old, now] = [numbers(from), numbers(target)]
  for (const name of tables.keys()) if (!old.has(name) || old.get(name) !== now.get(name)) throw new Error(`The table “${name}” has another number on the target (${old.get(name)} and ${now.get(name)}): the ids of this backup do not fit there.`)
  const [was, is] = [usersOf(from), usersOf(target)]
  return (tables.get('memberships') ?? []).flatMap((row) => {
    const email = was.get(row.user)
    if (is.has(row.user) && is.get(row.user) === email) return []
    const why = is.has(row.user) ? 'has another address on the target' : [...is.values()].includes(email) ? 'has another account with this address on the target' : 'has no account on the target'
    return [`account ${row.user}: ${why}`]
  })
}

interface Cut {
  /** Rows per table. */
  counts: Record<string, number>
  /** Drafts whose plan stops. */
  plans: string[]
  /** Members who could not open the site on the target. */
  people: string[]
  /** Per table: ids of rows that were deleted before the backup (history of a purged entry, a scheduled run). They stay as they are. */
  gone: Record<string, number>
}

/** Writes the site's part of the unpacked backup `from` to the folder `to`, for the platform of the unpacked backup `target`. */
export function cutSite(from: string, slug: string, to: string, target: string): Cut {
  const tables = siteTables(from, slug)
  const site = tables.get('sites')![0]!
  const schema = site.schema as unknown as Schema
  if ((schema as { format?: unknown }).format !== undefined) throw new Error(`“${slug}” is stored in the form of 0.19 already. This command moves a site from a 0.18 platform.`)
  if (site.deleting) throw new Error(`“${slug}” is being deleted in this backup.`)
  const people = checkTarget(from, target, slug, tables)
  const files = filesOf(from, tables)
  if (files.length) tables.set('_storage', files)

  // The counter that 0.19 keeps of what waits beside the entries (`2026-12-01-recount-waiting` set it for older sites).
  site.waitingBytes = (tables.get('pendingChanges') ?? []).reduce((sum, row) => sum + entryBytes(row.fields as never, row.prints as never), 0)
  const ids = new Map([...tables.values()].flat().map(({ _id }) => [_id, newId(_id)]))
  const others = new Set([...allIds(from), ...allIds(target)].filter((id) => !ids.has(id)))
  const gone: Record<string, number> = {}
  // An id stands alone in a value or inside a text (`$file.<id>`), and has the same length as its new one. In JSON a
  // letter can touch it (`\n` before it), so every part of a run of characters is looked up.
  const renamed = (table: string, row: Row) => JSON.parse(JSON.stringify(row).replace(/[0-9a-z]{31,}/g, (run) => {
    let out = run
    for (let start = 0; start + 31 <= run.length; start++) {
      for (let end = start + 31; end <= Math.min(run.length, start + 37); end++) {
        const part = run.slice(start, end)
        if (others.has(part)) throw new Error(`${table} ${row._id} names ${part}, which is not a row of “${slug}”.`)
        if (ids.has(part)) out = out.slice(0, start) + ids.get(part) + out.slice(end)
      }
    }
    if (out === run && idBytes(run)) {
      if (table === 'uploads') throw new Error(`uploads ${row._id} names ${run}, which the backup does not have. Was it made with --include-file-storage?`)
      gone[table] = (gone[table] ?? 0) + 1
    }
    return out
  })) as Row
  const plans: string[] = []
  for (const [name, rows] of tables) {
    const lines = rows.map((old) => {
      const row = renamed(name, old)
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
  return { counts: Object.fromEntries([...tables].map(([name, rows]) => [name, rows.length])), plans, people, gone }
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
const EXPECTED_NEW = ['changes', 'migrationsApplied', 'datedChanges']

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
      // The platform's migration `2026-11-29-no-groups` removes the groups of requests.
      if (!b) { if (name !== 'releases') look.push(`${name} ${id}: missing`); continue }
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
  // The unpacked backups hold personal data: an interrupt stops `unzip` or `zip`, and `finally` still removes the folder.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {})
  const work = mkdtempSync(join(tmpdir(), 'ginko-move-'))
  const unpack = (zip: string, name: string) => {
    execFileSync('unzip', ['-q', resolve(zip), '-d', join(work, name)])
    return join(work, name)
  }
  try {
    const [first, second, third, target] = args
    if (command === 'cut' && first && second && third && target) {
      if (existsSync(third)) throw new Error(`${third} exists already.`)
      const out = join(work, 'out')
      const { counts, plans, people, gone } = cutSite(unpack(first, 'in'), second, out, unpack(target, 'target'))
      // `convex import --append` writes in parts, in the order of the ZIP. With the site's row first, a 0.18 platform refuses
      // the whole ZIP (`waitingBytes`), and what an import that broke off left behind can be deleted like any site, its files too.
      execFileSync('zip', ['-q', '-r', '-D', resolve(third), 'sites', ...(counts.uploads ? ['uploads'] : []), '.'], { cwd: out })
      for (const [table, count] of Object.entries(counts)) console.log(`${table}: ${count}`)
      if (plans.length) console.log(`Planned drafts that must be planned again in the Studio: ${plans.length} (${plans.join(', ')})`)
      for (const line of people) console.log(`Cannot open the site on the target: ${line}`)
      if (Object.keys(gone).length) console.log(`Ids of rows deleted before the backup, kept as they are: ${Object.entries(gone).map(([table, count]) => `${table} ${count}`).join(', ')}`)
    } else if (command === 'compare' && first && second && third) {
      const { summary, look } = compareSite(unpack(first, 'before'), unpack(second, 'after'), third)
      for (const line of summary) console.log(line)
      console.log(look.length ? `\nLook at these ${look.length}:\n${look.map((line) => `  ${line}`).join('\n')}` : '\nNothing else differs.')
      if (look.length) process.exitCode = 1
    } else throw new Error('Usage: pnpm ops:move-site cut <backup.zip> <site> <one-site.zip> <target.zip> | compare <before.zip> <after.zip> <site>')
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
