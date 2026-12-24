import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { printOf } from '../../packages/ginko/src/core/index.ts'
import { compareSite, cutSite } from '../move-site.ts'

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
    '_components/betterAuth/user': [{ _id: 'u1', id: 'anna' }],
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
    cutSite(backup(), 'linde', out)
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
    const { plans } = cutSite(backup(), 'linde', out)
    const legal = read(out, 'entries')[1]!
    expect(plans).toEqual([legal._id])
    expect(legal).toMatchObject({ state: 'draft', stopped: { at: 5, reason: { code: 'late' } } })
    expect(legal).not.toHaveProperty('publishAt')
    expect(legal).not.toHaveProperty('publishJob')
  })
})

describe('compareSite', () => {
  // Wrong behaviour caught: a lost entry, a changed text, a lost file or a member who cannot sign in goes unnoticed.
  it('names what the move does not explain, and stays silent about what the first 0.19 release writes', () => {
    const before = folder()
    cutSite(backup(), 'linde', before)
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
