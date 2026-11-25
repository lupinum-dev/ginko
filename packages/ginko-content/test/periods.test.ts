// One entry per period in files (slice 5, "File form"): `ginko check` (the reader) refuses two entries in one period and
// a start that is no first day of a period, warns when the running period has no entry, and a file site reads `current`
// and `next` like the platform (number 5).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collection, defineSite, f, periodEntries, serializeSchema } from '@lupinum/ginko/internal'
import * as bothHomes from '../../ginko/test/fixtures/both-homes-weekly.ts'
import { buildFileBundles } from '../src/index.ts'
import { readContent } from '../src/read.ts'

const week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] } as const
const schema = serializeSchema(defineSite({
  site: 'karte', name: 'Karte', url: 'https://karte.example', timeZone: 'Europe/Vienna',
  locales: ['de'], currency: 'EUR', week, pages: { home: '/' },
  bricks: {
    lunch: collection({
      label: 'Mittagsmenü', source: 'files', listing: { title: 'weekOf' }, order: { field: 'weekOf', dir: 'desc' },
      fields: { weekOf: f.date('Woche ab'), dish: f.text('Gericht', { max: 80 }) },
      repeats: bothHomes.repeats,
    } as Parameters<typeof collection>[0]),
  },
}))

function site(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-periods-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return { content: join(root, 'content'), public: join(root, 'public') }
}
const file = (weekOf: string, dish: string) => `weekOf: ${weekOf}\ndish: ${dish}\n`
const read = (files: Record<string, string>, day: string) => { const s = site(files); return readContent(s.content, s.public, schema, { drafts: false, now: new Date(`${day}T10:00:00Z`) }) }

describe('ginko check on a repeats collection', () => {
  // Rule 1 for files. Wrong behaviour caught: two files of one week pass, and the page shows one of them by chance.
  it('refuses two entries in one period', async () => {
    const r = await read({ 'content/lunch/a.yml': file('2026-11-23', 'Gulasch'), 'content/lunch/b.yml': file('2026-11-23', 'Knödel') }, '2026-11-25')
    expect(r.errors).toContainEqual(expect.objectContaining({ file: 'lunch/b.yml', path: 'weekOf', message: 'For the week from 2026-11-23 to 2026-11-29 there is already an entry (lunch/a.yml).' }))
  })

  // Wrong behaviour caught: a start on a Wednesday passes, so two entries could fall into one week unseen.
  it('refuses a start that is no first day of a period', async () => {
    const r = await read({ 'content/lunch/a.yml': file('2026-11-25', 'Gulasch') }, '2026-11-25')
    expect(r.errors).toContainEqual(expect.objectContaining({ file: 'lunch/a.yml', path: 'weekOf' }))
  })

  // Wrong behaviour caught: a site whose week is empty builds without a word, and the page shows no lunch.
  it('warns when the running period has no entry, and not when it has one', async () => {
    const empty = await read({ 'content/lunch/a.yml': file('2026-11-16', 'Knödel') }, '2026-11-25')
    const entered = await read({ 'content/lunch/a.yml': file('2026-11-23', 'Gulasch') }, '2026-11-25')
    expect([empty.warnings, entered.warnings]).toEqual([[{ file: 'lunch', path: 'weekOf', message: 'The week from 2026-11-23 to 2026-11-29 has no entry yet.' }], []])
  })
})

describe('number 5: both homes read current and next alike', () => {
  const files = Object.fromEntries(bothHomes.entries.map((e) => [`content/lunch/${e.id}.yml`, file(e.weekOf, e.dish)]))
  it.each(bothHomes.days)('the file site on %s', async (day, current, next) => {
    const s = site(files)
    const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema, drafts: false, now: new Date(`${day}T10:00:00Z`) })
    expect(errors).toEqual([])
    const brick = bundles.de!.bricks.lunch!
    const got = periodEntries(bothHomes.repeats, week, day, brick.kind === 'collection' ? brick.items : [])
    const name = (item: { data: Record<string, unknown> } | undefined) => bothHomes.entries.find((e) => e.weekOf === item?.data.weekOf)?.id ?? null
    expect([name(got.current), name(got.next)]).toEqual([current, next])
  })
})
