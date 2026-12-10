import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli/index.ts'
import { duePlan } from '../../src/cli/migrate.ts'
import { collection, defineSite, f, migrationDescriptors, serializeSchema, single } from '../../src/core/index.ts'

// The site file after the change: `headline` became `title` and `cost` became `price`, `note` and the list column `items.extra` are gone, and
// the brick `promos` is gone. The files below are still in the old form.
const config = defineSite({
  site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna',
  locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
  bricks: {
    dishes: collection({ body: 'text', untranslated: 'fallback', listing: { title: 'title' }, label: 'Gerichte', source: 'files', max: 50, order: 'manual',
      fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), items: f.list('Teile', { itemLabel: 'Teil', max: 5, fields: { label: f.text('Name') } }), price: f.money('Preis', { optional: true }), text: f.markdown('Text') },
    }),
    info: single({ label: 'Info', source: 'files', fields: { title: f.text('Titel', { optional: true }) } }),
  },
})

const MIGRATIONS = {
  '2026-12-01-dishes.ts': "export default { rename: { 'dishes.headline': 'title', 'dishes.cost': 'price' }, remove: ['dishes.note', 'dishes.items.extra', 'promos'] }\n",
}

const SOUP = `---
# The name on the menu
headline: Suppe
note: alt
items:
  - label: Brot
    extra: x
$changes:
  - from: 2026-12-24
    set:
      cost: 12.5
      note: Fest
  - from: 2026-12-31
    set:
      note: Silvester
---

Heiß.
`
const SOUP_EN = `---
headline: Soup
note: old
$outdated:
  - headline
  - note
---
`
const SALAT = '---\nheadline: Salat\n---\n\nFrisch.\n'
const FILES: Record<string, string> = {
  'content/dishes/1.suppe.md': SOUP,
  'content/dishes/1.suppe.en.md': SOUP_EN,
  'content/dishes/2.salat.md': '---\n# kept as it is\ntitle: Salat\n---\n\nFrisch.\n',
  'content/promos/sommer.md': '---\ntitle: Sommer\n---\n',
}

function siteWith(files: Record<string, string>, migrations: Record<string, string> = MIGRATIONS) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-migrate-'))
  const all = { 'ginko.config.ts': `export default ${JSON.stringify(config)}\n`, ...files, ...Object.fromEntries(Object.entries(migrations).map(([n, t]) => [`migrations/${n}`, t])) }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

async function migrate(root: string, ...argv: string[]) {
  const lines: string[] = []
  const stdout: string[] = []
  const code = await main(['migrate', '--config', join(root, 'ginko.config.ts'), ...argv], { env: {}, git: async () => '', stdout: (t) => stdout.push(t), log: (l) => lines.push(l), fetch: async () => { throw new Error('no network expected') } })
  return { code, lines, result: JSON.parse(stdout.join('')) as Record<string, unknown> }
}

const read = (root: string, rel: string) => readFileSync(join(root, rel), 'utf8')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

describe('ginko migrate', () => {
  // Wrong behaviour caught: a translation, a dated change or an `$outdated` path kept the old name, so the read failed
  // after the release; a second run rewrote files again; --dry-run wrote.
  it('renames and removes keys in every file, removes a removed brick, writes nothing with --dry-run and nothing on a second run', async () => {
    const root = siteWith(FILES)
    const dry = await migrate(root, '--dry-run')
    expect(dry.lines).toEqual([
      'would remove content/promos/sommer.md (the brick “promos” is removed)',
      'would rewrite content/dishes/1.suppe.en.md (migrations/2026-12-01-dishes.ts)',
      'would rewrite content/dishes/1.suppe.md (migrations/2026-12-01-dishes.ts)',
      'Nothing was written (--dry-run).',
    ])
    expect(read(root, 'content/dishes/1.suppe.md')).toBe(SOUP)

    const run = await migrate(root)
    expect(run.code).toBe(0)
    expect(run.result).toEqual({ ok: true, files: 2, removed: 1 })
    expect(read(root, 'content/dishes/1.suppe.md')).toBe(`---
title: Suppe
items:
  - label: Brot
$changes:
  - from: 2026-12-24
    set:
      price: 12.5
---

Heiß.
`)
    expect(read(root, 'content/dishes/1.suppe.en.md')).toBe('---\ntitle: Soup\n$outdated: [title]\n---\n')
    expect(read(root, 'content/dishes/2.salat.md')).toBe(FILES['content/dishes/2.salat.md'])
    expect(existsSync(join(root, 'content/promos'))).toBe(false)

    const again = await migrate(root)
    expect(again.result).toEqual({ ok: true, files: 0, removed: 0 })
    expect(again.lines).toEqual(['Nothing to change: the files already follow ginko.config.ts and migrations/.'])
  })

  // Wrong behaviour caught: the line of a rewritten file names no migration file, or every file of the run, so the
  // developer cannot tell which file changed it.
  it('names on each rewritten file the migration files that changed it', async () => {
    const root = siteWith({
      'content/dishes/1.suppe.md': '---\nheadline: Suppe\nnote: alt\n---\n\nHeiß.\n',
      'content/info.yml': 'title: Linde\nnote: alt\n',
      'content/info.en.yml': 'note: old\n',
      'content/dishes/2.salat.md': '---\nheadline: Salat\n---\n\nFrisch.\n',
    }, {
      '2026-12-01-title.ts': "export default { rename: { 'dishes.headline': 'title' } }\n",
      '2026-12-02-note.ts': "export default { remove: ['dishes.note', 'info.note'] }\n",
    })
    expect((await migrate(root)).lines).toEqual([
      'rewrote content/dishes/1.suppe.md (migrations/2026-12-01-title.ts, migrations/2026-12-02-note.ts)',
      'rewrote content/dishes/2.salat.md (migrations/2026-12-01-title.ts)',
      'removed content/info.en.yml (nothing left in it; migrations/2026-12-02-note.ts)',
      'rewrote content/info.yml (migrations/2026-12-02-note.ts)',
    ])
  })

  // Wrong behaviour caught: a removal empties a dated change in the main file and the run drops it, but the translation
  // file keeps its row of names, so every later name moves onto the change before it (rows go by position).
  it('drops the row of names of a change the main file loses', async () => {
    const main = '---\nheadline: Suppe\n$changes:\n  - from: 2026-12-24\n    until: 2026-12-24\n    name: Fest\n    set:\n      note: Fest\n  - from: 2026-12-27\n    until: 2026-12-31\n    name: Ferien\n    set:\n      cost: 9\n---\n\nHeiß.\n'
    const en = '---\nheadline: Soup\n$changes:\n  - name: Party\n  - name: Holidays\n---\n'
    const root = siteWith({ 'content/dishes/1.suppe.md': main, 'content/dishes/1.suppe.en.md': en })
    expect((await migrate(root)).code).toBe(0)
    expect(read(root, 'content/dishes/1.suppe.en.md')).toBe('---\ntitle: Soup\n$changes:\n  - name: Holidays\n---\n')
  })

  // Wrong behaviour caught: a file the run cannot change stopped the others, or was half changed, or the exit was 0.
  it.each([
    ['a CSV file', 'content/dishes/mehr.csv', 'slug,headline\nbrot,Brot\n', 'content/dishes/mehr.csv: change this file by hand: ginko migrate does not write CSV files (remove note, remove items.extra, rename headline to title, rename cost to price).', 'byHand'],
    ['a file with the old and the new name', 'content/dishes/3.brot.md', '---\nheadline: Brot\ntitle: Brot\n---\n\nKnusprig.\n', 'content/dishes/3.brot.md: not changed. It holds both “headline” and its new name “title”. Keep one of them and run ginko migrate again.', 'refused'],
  ])('lists %s, leaves it as it is, writes the rest and exits 1', async (_, rel, text, line, count) => {
    const root = siteWith({ ...FILES, [rel]: text })
    const { code, lines, result } = await migrate(root)
    expect(lines).toContain(line)
    expect(result).toMatchObject({ ok: false, files: 2, removed: 1, [count]: 1 })
    expect(code).toBe(1)
    expect(read(root, rel)).toBe(text)
    expect(read(root, 'content/dishes/1.suppe.md')).toContain('title: Suppe')
  })

  // Wrong behaviour caught: a fill for a brick in files looks done, so a new field stays empty without a word, or the
  // line stays once every file holds a value.
  it('names a fill it does not run while an entry of the files brick has no value, and not once every entry has one', async () => {
    const fill = { ...MIGRATIONS, '2026-12-02-price.ts': "export default { fill: { 'dishes.price': () => 5 } }\n" }
    const line = 'migrations/2026-12-02-price.ts: fill for “dishes.price” is not run for a brick in files. Write the values by hand.'
    const root = siteWith(FILES, fill)
    const run = await migrate(root)
    expect([run.code, run.lines.filter((l) => l.startsWith('migrations/'))]).toEqual([0, [line]])
    for (const rel of ['content/dishes/1.suppe.md', 'content/dishes/2.salat.md']) writeFileSync(join(root, rel), read(root, rel).replace(/^title: (.*)$/m, 'title: $1\nprice: 4'))
    expect((await migrate(root)).lines).toEqual(['Nothing to change: the files already follow ginko.config.ts and migrations/.'])
  })

  // Wrong behaviour caught: files were written although the new config cannot read them.
  it('writes nothing when a file of a changing brick would not read with the new config', async () => {
    const root = siteWith({ ...FILES, 'content/dishes/3.brot.md': '---\ntitle: Brot\nweight: 300\n---\n\nKnusprig.\n' })
    const { code, result } = await migrate(root)
    expect(code).toBe(1)
    expect((result.error as { message: string }).message.split('\n')).toEqual([
      'With the new ginko.config.ts the files would not read without errors, so nothing was written:',
      expect.stringMatching(/^content\/dishes\/3\.brot\.md(:\d+)?: .*weight/),
    ])
    expect(read(root, 'content/dishes/1.suppe.md')).toBe(SOUP)
    expect(existsSync(join(root, 'content/promos/sommer.md'))).toBe(true)
  })

  // Wrong behaviour caught: the next pull refused every rewritten file as changed, or a file changed since the pull
  // lost that mark.
  it('refreshes the pull note for an entry as pulled and keeps an entry changed since the pull marked as changed', async () => {
    const changedSoup = SOUP.replace('Heiß.', 'Sehr heiß.')
    const root = siteWith({ ...FILES, 'content/dishes/1.suppe.md': changedSoup, 'content/dishes/2.salat.md': SALAT })
    const entry = (path: string, text: string) => ({ id: 'x', rev: 1, files: { de: { path, sha256: sha(text) } }, roots: { headline: 'h', note: 'n', items: 'i' } })
    const note = { format: 1, site: 'linde', bricks: { dishes: { pulledAt: '2026-12-01T00:00:00.000Z', uploads: {}, entries: {
      suppe: entry('dishes/1.suppe.md', SOUP),
      salat: entry('dishes/2.salat.md', SALAT),
    } } } }
    mkdirSync(join(root, '.ginko'))
    writeFileSync(join(root, '.ginko/pull.json'), JSON.stringify(note))
    expect((await migrate(root)).code).toBe(0)
    const after = JSON.parse(read(root, '.ginko/pull.json')) as typeof note
    const { salat, suppe } = after.bricks.dishes.entries
    expect(salat.files.de.sha256).toBe(sha(read(root, 'content/dishes/2.salat.md')))
    expect(Object.keys(salat.roots).filter((k) => !k.startsWith('$')).sort()).toEqual(['items', 'price', 'slug', 'text', 'title'])
    expect(suppe.files.de.sha256).toBe(sha(SOUP))
    expect(suppe.roots).toEqual({ title: 'h', items: 'i' })
  })
})

describe('the steps that are due', () => {
  const schema = serializeSchema(config)
  const plan = (files: Record<string, object>) => {
    const { steps, gone } = duePlan(schema, migrationDescriptors(files))
    return { steps: Object.fromEntries(steps), gone: [...gone] }
  }
  // Wrong behaviour caught: an old migration file renamed values of a field that has its name again, a chain stopped
  // halfway, or a removal of a field the config still has deleted its values.
  it.each([
    ['a chain over two files', { '2026-11-01-a': { rename: { 'dishes.name': 'headline' } }, '2026-12-01-b': { rename: { 'dishes.headline': 'title' } } },
      { steps: { dishes: [{ kind: 'rename', from: 'name', to: 'headline' }, { kind: 'rename', from: 'headline', to: 'title' }] }, gone: [] }],
    ['an old rename whose old name is back in the config', { '2026-11-01-a': { rename: { 'dishes.title': 'heading' } } }, { steps: {}, gone: [] }],
    ['a rename into a name that a later file removes', { '2026-11-01-a': { rename: { 'dishes.name': 'old' } }, '2026-12-01-b': { remove: ['dishes.old'] } },
      { steps: { dishes: [{ kind: 'rename', from: 'name', to: 'old' }, { kind: 'remove', field: 'old' }] }, gone: [] }],
    ['a removal of a field and a brick the config still has', { '2026-11-01-a': { remove: ['dishes.title', 'dishes'] } }, { steps: {}, gone: [] }],
  ])('%s', (_, files, expected) => {
    expect(plan(files)).toEqual(expected)
  })
})
