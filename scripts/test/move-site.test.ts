import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { printOf } from '../../packages/ginko/src/core/index.ts'
import { compareSite, cutSite, newId } from '../move-site.ts'

// Ids as Convex makes them (table number, 16 bytes, checksum), from a local backend with made-up content.
const LINDE = 'ms7epy6hxc7f0gk7ybcyj0x1ad8mp0c8'
const SEE = 'ms7bmvtd2kzpcyynz8e559pyrh8mpzt5'
const LEGAL = 'js734wyqv1bbnkg9zjrbpy70n98mp949'
const POST = 'js7adqcjnj7v7dtpa5c3ywb70x8mpnwk'
const FOREIGN = 'js7eebx4drdq25drcmz61s8dhh8mq0ht'
const UPLOAD = 'n570pg3r8106sj01arkqhafnc98mp04j'
const MEMBER = 'm97da5jna67dybpsgq7j072vq58mpd9t'
const FILE = 'kg243f0m1ge8q450jpkk96xpks8mq3x4'
const FOREIGN_FILE = 'kg20mm7v97ttwha5jx4ms28wjn8mpvar'

type Row = Record<string, any>
const folder = () => mkdtempSync(join(tmpdir(), 'ginko-move-test-'))
const read = (dir: string, table: string): Row[] => readFileSync(join(dir, table, 'documents.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Row)
function write(dir: string, tables: Record<string, Row[]>) {
  for (const [table, rows] of Object.entries(tables)) {
    mkdirSync(join(dir, table), { recursive: true })
    writeFileSync(join(dir, table, 'documents.jsonl'), rows.map((row) => `${JSON.stringify(row)}\n`).join(''))
  }
}

const TABLES = ['sites', 'entries', 'uploads', 'memberships'].map((name, i) => ({ name, id: 10001 + i }) as unknown as Row)
/** An unpacked backup of the platform the site goes to: it has the other site and Anna's account. */
function target(tables: Record<string, Row[]> = {}): string {
  const dir = folder()
  write(dir, { _tables: TABLES, sites: [{ _id: SEE, slug: 'see' }], '_components/betterAuth/user': [{ _id: 'u1', id: 'anna', email: 'anna@example.test' }], ...tables })
  return dir
}

const text = `Siehe [Impressum]($legal.${LEGAL}) und ![Haus]($file.${UPLOAD}).`
/** An unpacked backup of a platform with two sites. */
function backup(): string {
  const dir = folder()
  const schema = { locales: ['de', 'en'], bricks: { posts: { kind: 'collection', fields: { body: { type: 'markdown', label: 'Text', profile: 'page' } } } } }
  write(dir, {
    sites: [{ _id: LINDE, slug: 'linde', schema }, { _id: SEE, slug: 'see', schema }],
    entries: [
      { _id: POST, site: LINDE, brick: 'posts', data: { body: { de: text, en: 'See the imprint.' } }, prints: { body: { en: printOf(text) } } },
      { _id: LEGAL, site: LINDE, brick: 'legal', data: {}, prints: {}, state: 'draft', publishAt: 5, publishJob: 'job' },
      { _id: FOREIGN, site: SEE, brick: 'posts', data: {}, prints: {} },
    ],
    uploads: [{ _id: UPLOAD, site: LINDE, storageId: FILE }],
    memberships: [{ _id: MEMBER, site: LINDE, user: 'anna' }],
    admins: [{ _id: SEE, user: 'root' }],
    _storage: [{ _id: FILE, sha256: 'a', internalId: 'x' }, { _id: FOREIGN_FILE, sha256: 'b', internalId: 'y' }],
    rateWindows: [{ _id: newId(LINDE), site: LINDE, window: 1, count: 1 }],
    _tables: TABLES,
    '_components/betterAuth/user': [{ _id: 'u1', id: 'anna', email: 'anna@example.test' }],
  })
  writeFileSync(join(dir, '_storage', `${FILE}.webp`), 'photo')
  writeFileSync(join(dir, '_storage', `${FOREIGN_FILE}.webp`), 'other')
  return dir
}

describe('cutSite', () => {
  // Wrong behaviour caught: another client's rows travel along; a link or a picture in a text still names an old id and
  // breaks on the new platform; every translation of such a text shows as outdated.
  it('takes one site, with new ids in every place that names them', () => {
    const out = folder()
    cutSite(backup(), 'linde', out, target())
    expect(readdirSync(out).sort()).toEqual(['_storage', 'entries', 'memberships', 'sites', 'uploads'])
    const [site] = read(out, 'sites')
    const [post, legal] = read(out, 'entries')
    const [upload] = read(out, 'uploads')
    const [file] = read(out, '_storage')
    expect(read(out, 'sites')).toHaveLength(1)
    expect(read(out, 'entries')).toHaveLength(2)
    expect([site!._id, post!._id, legal!._id, upload!._id, file!._id].filter((id) => [LINDE, POST, LEGAL, UPLOAD, FILE].includes(id))).toEqual([])
    expect(post!.site).toBe(site!._id)
    expect(post!.data.body.de).toBe(`Siehe [Impressum]($legal.${legal!._id}) und ![Haus]($file.${upload!._id}).`)
    expect(post!.prints.body.en).toBe(printOf(post!.data.body.de))
    expect(upload!.storageId).toBe(file!._id)
    expect(file!.internalId).not.toBe('x')
    expect(readFileSync(join(out, '_storage', `${file!._id}.webp`), 'utf8')).toBe('photo')
  })

  // Wrong behaviour caught: the draft stays "planned" on the new platform, where no run exists that puts it online.
  it('turns a planned draft into a stopped plan and names it', () => {
    const out = folder()
    const { plans } = cutSite(backup(), 'linde', out, target())
    const legal = read(out, 'entries')[1]!
    expect(plans).toEqual([legal._id])
    expect(legal).toMatchObject({ state: 'draft', stopped: { at: 5, reason: { code: 'late' } } })
    expect(legal).not.toHaveProperty('publishAt')
    expect(legal).not.toHaveProperty('publishJob')
  })
})

describe('cutSite, before anything is written', () => {
  const cut = (change: (dir: string) => void, to = target()) => {
    const dir = backup()
    change(dir)
    const out = folder()
    return { ...cutSite(dir, 'linde', out, to), out }
  }

  // Wrong behaviour caught: the import goes beside an older copy, or into tables with other numbers.
  it('refuses a target that holds the site or numbers its tables in another way', () => {
    expect(() => cut(() => {}, target({ sites: [{ _id: newId(LINDE), slug: 'linde' }] }))).toThrow('already holds a site “linde”')
    expect(() => cut(() => {}, target({ _tables: [...TABLES.slice(0, 1), { ...TABLES[1]!, id: 10099 }, ...TABLES.slice(2)] }))).toThrow('“entries” has another number on the target (10002 and 10099)')
  })

  // Wrong behaviour caught: a row points into another client's site, or a picture is lost, and nobody hears of it.
  it('stops at an id of another site and at a file the backup does not have', () => {
    expect(() => cut((dir) => write(dir, { memberships: [{ _id: MEMBER, site: LINDE, user: 'anna', from: FOREIGN }] }))).toThrow(`memberships ${MEMBER} names ${FOREIGN}`)
    const lost = newId(FILE)
    expect(() => cut((dir) => write(dir, { uploads: [{ _id: UPLOAD, site: LINDE, storageId: FILE, processedId: lost }] }))).toThrow(`uploads ${UPLOAD} names ${lost}`)
  })

  // Wrong behaviour caught: an id at the start of a line keeps its old value, because the JSON of a line break ends in a letter.
  it('finds an id after a line break and counts ids of deleted rows', () => {
    const { out, gone } = cut((dir) => write(dir, { entries: [{ _id: POST, site: LINDE, brick: 'x', prints: {}, data: { note: `a\n${UPLOAD}`, old: newId(POST) } }] }))
    expect(read(out, 'entries')[0]!.data.note).toBe(`a\n${read(out, 'uploads')[0]!._id}`)
    expect(gone).toEqual({ entries: 1 })
  })

  // Wrong behaviour caught: a person who joined, or changed their address, after the platforms parted cannot open the site.
  it('names the members who could not open the site on the target', () => {
    const people = (...users: Row[]) => cut(() => {}, target({ '_components/betterAuth/user': users })).people
    expect(people({ _id: 'u1', id: 'anna', email: 'anna@example.test' })).toEqual([])
    expect(people()).toEqual(['account anna: has no account on the target'])
    expect(people({ _id: 'u1', id: 'anna', email: 'old@example.test' })).toEqual(['account anna: has another address on the target'])
    expect(people({ _id: 'u2', id: 'other', email: 'anna@example.test' })).toEqual(['account anna: has another account with this address on the target'])
  })
})

describe('compareSite', () => {
  // Wrong behaviour caught: a lost entry, a changed text, a lost file or a member who cannot sign in goes unnoticed.
  it('names what the move does not explain, and stays silent about what the first 0.19 release writes', () => {
    const before = folder()
    cutSite(backup(), 'linde', before, target())
    const after = folder()
    const tables = Object.fromEntries(readdirSync(before).map((table) => [table, read(before, table)]))
    const [post, legal] = tables.entries as [Row, Row]
    const people = { '_components/betterAuth/user': [{ _id: 'u1', id: 'anna' }] }
    const released = { ...tables, ...people, entries: [{ ...post, name: 'a', nameFixed: true }, { ...legal, name: 'b' }], changes: [{ _id: 'c1', site: post.site }] }
    write(after, released)
    expect(compareSite(before, after, 'linde').look).toEqual([])

    write(after, { ...released, entries: [{ ...post, data: { body: { de: 'Neu' } } }], _storage: [], '_components/betterAuth/user': [] })
    expect(compareSite(before, after, 'linde').look).toEqual([
      `_storage ${tables._storage![0]!._id}: missing`,
      `entries ${post._id} (posts): data differs (body)`,
      `entries ${legal._id}: missing`,
      `memberships ${tables.memberships![0]!._id}: the person has no account on this platform`,
    ])
  })

  // Wrong behaviour caught: the older copy was not removed before the import, and the comparison looks at the wrong one.
  it('refuses a platform that holds the site twice', () => {
    const dir = backup()
    write(dir, { sites: [{ _id: LINDE, slug: 'linde' }, { _id: SEE, slug: 'linde' }] })
    expect(() => compareSite(backup(), dir, 'linde')).toThrow('2 sites “linde”')
  })
})
