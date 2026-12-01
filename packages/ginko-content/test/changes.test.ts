// `$changes` in a file (D117–D122): written like the fields, checked with the entry, applied with the build's day; only
// the fields of `timeline.public` of a change still ahead reach a page, never in the Markdown twin or the search.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { collection, defineSite, entryMarkdown, f, serializeSchema, single, valuesOn } from '@lupinum/ginko/internal'
import * as bothHomes from '../../ginko/test/fixtures/both-homes.ts'
import * as bothHomesYearly from '../../ginko/test/fixtures/both-homes-yearly.ts'
import * as bothHomesHours from '../../ginko/test/fixtures/both-homes-hours.ts'
import { buildFileBundles, publicBundle, searchIndex } from '../src/index.ts'
import { hours as hoursPattern, hoursOn, type HoursItem } from '@lupinum/ginko/patterns'
import { defineSite as defineWritten } from '@lupinum/ginko'
import { readContent } from '../src/read.ts'

const schema = serializeSchema(defineSite({
  site: 'karte', name: 'Karte', url: 'https://karte.example', timeZone: 'Europe/Vienna',
  locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
  bricks: {
    menu: collection({
      listing: { title: 'name' }, label: 'Karte', source: 'files', max: 20, order: 'manual', route: { de: '/karte/[slug]' },
      fields: {
        name: f.text('Name', { max: 40 }),
        slug: f.slug('Adresse', { from: 'name' }),
        price: f.money('Preis'),
        note: f.text('Hinweis', { max: 40, optional: true }),
        photo: f.image('Foto', { optional: true }),
        story: f.markdown('Geschichte', { profile: 'inline', optional: true }),
      },
      timeline: { public: ['price', 'photo'] },
    }),
    practice: single({ label: 'Praxis', source: 'files', fields: { price: f.money('Preis'), room: f.text('Raum', { max: 20 }) }, timeline: { public: ['price'] } }),
    guide: single({ label: 'Anleitung', source: 'files', fields: { steps: f.list('Schritte', { itemLabel: 'Schritt', fields: { text: f.markdown('Text', { profile: 'inline' }) }, max: 5, optional: true }) } }),
  },
}))

// The build runs on 8 October 2026 in Vienna.
const NOW = new Date('2026-10-08T10:00:00Z')

function site(files: Record<string, string | Buffer>) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-changes-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return { content: join(root, 'content'), public: join(root, 'public') }
}
const read = (files: Record<string, string | Buffer>, now = NOW) => { const s = site(files); return readContent(s.content, s.public, schema, { drafts: false, now }) }

const soup = `name: Suppe
price: 9
note: heiß
$changes:
  - from: 2026-10-01
    set: { price: 9.5 }
  - from: 2026-11-01
    set: { price: 10.5, note: null }
  - from: 2026-12-01
    set: { note: Trüffelgeheimnis }
`

describe('$changes in a file', () => {
  it('writes the changes whose day has come into the values and keeps the others in the stored form', async () => {
    const r = await read({ 'content/menu/suppe.yml': soup })
    expect(r.errors).toEqual([])
    expect(r.entries.menu).toMatchObject([{
      id: 'menu/suppe',
      data: { name: { de: 'Suppe' }, price: { amount: 950 }, note: { de: 'heiß' } },
      changes: [{ from: '2026-11-01', set: { price: { amount: 1050 }, note: null } }, { from: '2026-12-01', set: { note: { de: 'Trüffelgeheimnis' } } }],
    }])
  })

  it('a change starts with the first build on or after its day', async () => {
    const r = await read({ 'content/menu/suppe.yml': soup }, new Date('2026-11-01T10:00:00Z'))
    expect(r.entries.menu?.[0]?.data).toEqual({ name: { de: 'Suppe' }, slug: { de: 'suppe' }, price: { amount: 1050 } })
    expect(r.entries.menu?.[0]?.changes).toEqual([{ from: '2026-12-01', set: { note: { de: 'Trüffelgeheimnis' } } }])
  })

  it('warns for each field of a change whose day has come and notes once that a change waits for a build', async () => {
    const r = await read({ 'content/menu/suppe.yml': soup, 'content/practice.yml': 'price: 90\nroom: A\n$changes:\n  - from: 2027-01-01\n    set: { price: 95 }\n' })
    expect(r.warnings).toMatchObject([{ file: 'menu/suppe.yml', path: '$changes.0.set.price', message: 'The day of this change (2026-10-01) has come: write 9.5 into “price” and remove the change. While it stays, it wins over the field.' }])
    expect(r.notes).toMatchObject([{ file: 'menu/suppe.yml', path: '$changes.1', message: 'A change from 2026-11-01 is still to come: a page shows the fields its brick names in timeline.public on that day without a build; other fields change with the first build on or after it. A host\'s HTML cache can hold the old page until it is rebuilt or revalidated.' }])
  })

  // Wrong behaviour caught: an entry held back by its $publishAt still tells the owner to write a change's value into
  // it; a change that clears a field asks to write null into it.
  it.each([
    ['a planned entry', { 'content/menu/suppe.yml': `$publishAt: 2026-12-01T10:00\n${soup}` }, []],
    ['a cleared field', { 'content/menu/suppe.yml': 'name: Suppe\nprice: 9\nnote: heiß\n$changes:\n  - from: 2026-10-01\n    set: { note: null }\n' },
      [{ file: 'menu/suppe.yml', path: '$changes.0.set.note', message: 'The day of this change (2026-10-01) has come: remove “note” from the entry and remove the change. While it stays, it wins over the field.' }]],
  ])('the warning for a change whose day has come: %s', async (_, files, expected) => {
    expect((await read(files)).warnings).toMatchObject(expected)
  })

  it('reads an image in a change as the field reads it', async () => {
    const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#fff' } }).png().toBuffer()
    const r = await read({ 'public/neu.png': png, 'content/menu/suppe.yml': 'name: Suppe\nprice: 9\n$changes:\n  - from: 2026-11-01\n    set: { photo: { src: /neu.png, alt: Teller } }\n' })
    expect(r.errors).toEqual([])
    expect(r.entries.menu?.[0]?.changes).toEqual([{ from: '2026-11-01', set: { photo: { file: '/neu.png', alt: { de: 'Teller' } } } }])
    expect(r.files['/neu.png']).toMatchObject({ url: '/neu.png', width: 4, height: 3 })
  })

  it.each([
    ['a field a change may not set', 'set: { slug: neu }', '$changes.0.set.slug', '“Adresse” cannot start on a day: it decides when or where the entry shows.', 'issues.changeFixed'],
    ['a value the field refuses', 'set: { note: dieser Hinweis ist viel zu lang für das Feld Hinweis }', '$changes.0.set.note.de', 'Change from 2026-11-01: “Hinweis” is too long (at most 40 characters).', 'issues.changeValue'],
    ['an end before its start', 'until: 2026-10-31\n    set: { price: 10 }', '$changes.0.until', 'The end of a change (2026-10-31) is before its start (2026-11-01).', 'issues.changeUntilBefore'],
    // Wrong behaviour caught: a Markdown text in a change of a file is stored as text beside the entry's trees.
    ['a Markdown text', 'set: { story: Neu mit **Kräutern** }', '$changes.0.set.story', '“story” is a Markdown text, and a Markdown text cannot be in a change in a file. Change the text in the file on its day.', 'content.markdownInChange'],
  ])('refuses the entry for %s and names the change', async (_, change, path, message, code) => {
    const r = await read({ 'content/menu/suppe.yml': `name: Suppe\nprice: 9\n$changes:\n  - from: 2026-11-01\n    ${change}\n` })
    expect(r.errors).toEqual([{ file: 'menu/suppe.yml', path, message, code }])
    expect(r.entries.menu).toEqual([])
  })

  // Wrong behaviour caught: a Markdown text in the rows of a list slips through, so it is stored beside the entry's trees
  // and no export rewrites the images it shows.
  it('refuses a list that holds a Markdown text in a change', async () => {
    const r = await read({ 'content/guide.yml': '$changes:\n  - from: 2026-11-01\n    set: { steps: [{ text: Neu mit **Kräutern** }] }\n' })
    expect(r.errors).toMatchObject([{ file: 'guide.yml', path: '$changes.0.set.steps', message: '“steps” holds a Markdown text, and a Markdown text cannot be in a change in a file. Change the text in the file on its day.' }])
  })

  it('refuses $changes in a CSV row', async () => {
    const r = await read({ 'content/menu/karte.csv': 'slug,name,price,$changes\nsuppe,Suppe,9,x\n' })
    expect(r.errors).toMatchObject([{ file: 'menu/karte.csv', path: '$changes', line: 2, message: '“$changes” is a list of changes, which a CSV cell cannot hold. Write the entry as a YAML, JSON or Markdown file.' }])
  })
})

// Slice 3: a change with an end in a file. It stays written as it is; the bundle of the build's day lays it over the
// normal value while it holds.
describe('a change with an end in a file', () => {
  const offer = `name: Suppe
price: 9
$changes:
  - from: 2026-10-01
    until: 2026-10-31
    set: { price: 7 }
  - from: 2026-11-15
    until: 2026-11-30
    set: { price: 8 }
`
  // Wrong behaviour caught: the end is dropped on the way in, an exception is written into the stored values (so it
  // would stay after its end), or an ended one is still kept.
  it('keeps the normal value in the entry and the exceptions that have not ended, with their end', async () => {
    const r = await read({ 'content/menu/suppe.yml': offer })
    expect(r.errors).toEqual([])
    expect(r.entries.menu?.[0]).toMatchObject({
      data: { price: { amount: 900 } },
      changes: [{ from: '2026-10-01', until: '2026-10-31', set: { price: { amount: 700 } } }, { from: '2026-11-15', until: '2026-11-30', set: { price: { amount: 800 } } }],
    })
    const later = await read({ 'content/menu/suppe.yml': offer }, new Date('2026-11-10T10:00:00Z'))
    expect(later.entries.menu?.[0]?.changes).toEqual([{ from: '2026-11-15', until: '2026-11-30', set: { price: { amount: 800 } } }])
  })

  // Wrong behaviour caught: `ginko check` tells the owner to write a holding offer into the field (it would stay after
  // the end), says nothing about one still to come, or nothing about one that has ended and only clutters the file.
  it('notes one still to come, warns about one that has ended, and says nothing to write for one that holds', async () => {
    const ended = 'name: Suppe\nprice: 9\n$changes:\n  - from: 2026-09-01\n    until: 2026-09-30\n    set: { price: 7 }\n'
    expect((await read({ 'content/menu/suppe.yml': offer })).warnings).toEqual([])
    expect((await read({ 'content/menu/suppe.yml': offer })).notes).toMatchObject([{ file: 'menu/suppe.yml', path: '$changes.1', message: 'A change from 2026-11-15 is still to come: a page shows the fields its brick names in timeline.public on that day without a build; other fields change with the first build on or after it. A host\'s HTML cache can hold the old page until it is rebuilt or revalidated.' }])
    expect((await read({ 'content/menu/suppe.yml': ended })).warnings).toMatchObject([{ file: 'menu/suppe.yml', path: '$changes.0', message: 'This change ended on 2026-09-30 and changes nothing any more: it can be deleted.' }])
  })

  it('the page gets the offer while it holds, with the normal value it covers', async () => {
    const s = site({ 'content/menu/suppe.yml': offer })
    const { bundles } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema, drafts: false, now: NOW })
    const [item] = bundles.de!.bricks.menu?.kind === 'collection' ? bundles.de!.bricks.menu.items : []
    expect(item).toMatchObject({
      data: { price: { amount: 700, currency: 'EUR' } },
      holding: [{ from: '2026-10-01', until: '2026-10-31', data: { price: { amount: 700, currency: 'EUR' } }, normal: { price: { amount: 900, currency: 'EUR' } } }],
      upcoming: [{ from: '2026-11-15', until: '2026-11-30', data: { price: { amount: 800, currency: 'EUR' } } }],
    })
  })

  // Number 1 of slice 3: the file home against the table both homes share (the platform read is tested against the same
  // table in ginko-server/test/dated-until.test.ts).
  describe('number 1: the table of both homes', () => {
    const karte = serializeSchema(defineSite({
      site: 'karte', name: 'Karte', url: 'https://karte.example', timeZone: 'Europe/Vienna',
      locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
      bricks: {
        menu: collection({
          listing: { title: 'name' }, label: 'Karte', source: 'files', max: 20, order: 'manual',
          fields: { name: f.text('Name', { max: 40 }), price: f.money('Preis'), onMenu: f.boolean('Auf der Karte', { default: true }) },
          timeline: { public: ['price'] },
        }),
      },
    }))
    const written = (set: Record<string, unknown>) => Object.entries(set).map(([k, v]) => `${k}: ${k === 'price' ? (v as { amount: number }).amount / 100 : JSON.stringify(v)}`).join(', ')
    const file = [
      'name: Suppe', `price: ${(bothHomes.stored.price as { amount: number }).amount / 100}`, `onMenu: ${bothHomes.stored.onMenu}`, '$changes:',
      ...bothHomes.changes.flatMap((c) => [`  - from: ${c.from}`, ...(c.until ? [`    until: ${c.until}`] : []), `    set: { ${written(c.set)} }`]),
    ].join('\n')
    it.each(bothHomes.days)('%s', async (day, amount, onMenu) => {
      const s = site({ 'content/menu/suppe.yml': `${file}\n` })
      const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: karte, drafts: false, now: new Date(`${day}T10:00:00Z`) })
      expect(errors).toEqual([])
      const [item] = bundles.de!.bricks.menu?.kind === 'collection' ? bundles.de!.bricks.menu.items : []
      expect([item?.data.price, item?.data.onMenu]).toEqual([{ amount, currency: 'EUR' }, onMenu])
    })

    // Number 1 of slice 4: the file home against the yearly table (the platform read: ginko-server/test/dated-yearly.test.ts).
    const yearlyFile = [
      'name: Suppe', `price: ${(bothHomesYearly.stored.price as { amount: number }).amount / 100}`, `onMenu: ${bothHomesYearly.stored.onMenu}`, '$changes:',
      ...bothHomesYearly.changes.flatMap((c) => [
        `  - from: ${c.from}`, ...(c.until ? [`    until: ${c.until}`] : []), ...(c.yearly ? ['    yearly: true'] : []), ...(c.name ? [`    name: ${c.name}`] : []),
        `    set: { ${written(c.set)} }`,
      ]),
    ].join('\n')
    it.each(bothHomesYearly.days)('yearly: %s', async (day, amount, onMenu) => {
      const s = site({ 'content/menu/suppe.yml': `${yearlyFile}\n` })
      const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: karte, drafts: false, now: new Date(`${day}T10:00:00Z`) })
      expect(errors).toEqual([])
      const [item] = bundles.de!.bricks.menu?.kind === 'collection' ? bundles.de!.bricks.menu.items : []
      expect([item?.data.price, item?.data.onMenu]).toEqual([{ amount, currency: 'EUR' }, onMenu])
    })
  })

  // Slice 4, file form. Wrong behaviour caught: the read drops `yearly` or `name`, drops a yearly change after its first
  // time (it would never come back), or `ginko check` tells the owner to delete it as ended.
  // The docs (Content from files, dated changes) show this file as their example.
  it('keeps a yearly change after its first time, with its name, and gives no "ended" warning for it', async () => {
    const summer = 'name: Suppe\nprice: 9\n$changes:\n  - from: 2026-06-01\n    until: 2026-08-31\n    yearly: true\n    name: Sommer\n    set: { price: 7 }\n'
    const r = await read({ 'content/menu/suppe.yml': summer })
    expect([r.errors, r.warnings]).toEqual([[], []])
    expect(r.entries.menu?.[0]).toMatchObject({ data: { price: { amount: 900 } }, changes: [{ from: '2026-06-01', until: '2026-08-31', yearly: true, name: 'Sommer', set: { price: { amount: 700 } } }] })
  })
})

describe('the names of a change in translation files', () => {
  const two = serializeSchema(defineSite({
    site: 'karte', name: 'Karte', url: 'https://karte.example', timeZone: 'Europe/Vienna',
    locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/', en: '/en' } },
    bricks: { practice: single({ label: 'Praxis', source: 'files', fields: { price: f.money('Preis') }, timeline: { public: ['price'] } }) },
  }))
  const main = 'price: 9\n$changes:\n  - from: 2026-11-01\n    until: 2026-11-30\n    name: Sommer\n    set: { price: 7 }\n  - from: 2026-12-20\n    until: 2026-12-31\n    set: { price: 8 }\n'
  const readTwo = (en: string, de = main) => { const s = site({ 'content/practice.yml': de, 'content/practice.en.yml': en }); return readContent(s.content, s.public, two, { drafts: false, now: NOW }) }

  // Wrong behaviour caught: the English name is refused as a main-only key, or it lands on the wrong change.
  it('reads the names by position into a name per language', async () => {
    const r = await readTwo('$changes:\n  - name: Summer\n')
    expect(r.errors).toEqual([])
    expect(r.entries.practice?.[0]?.changes?.map((c) => c.name)).toEqual([{ de: 'Sommer', en: 'Summer' }, undefined])
  })

  // Wrong behaviour caught: a translation file changes a day or a value of a change, more names than changes pass and
  // shift onto nothing, or an English name without a German one passes.
  it.each([
    ['another key than name', '$changes:\n  - name: Summer\n    from: 2026-11-02\n', main, 'content.changeNamesOnly'],
    ['more rows than the main file', '$changes:\n  - name: Summer\n  - {}\n  - name: Later\n', main, 'content.changeNamesMoreRows'],
    ['a name without the main language one', '$changes:\n  - {}\n  - name: Christmas\n', main, 'issues.changeNameMain'],
  ])('refuses %s', async (_, en, de, code) => {
    expect((await readTwo(en, de)).errors.map((e) => e.code)).toEqual([code])
  })
})

describe('what a page gets of a file with $changes', () => {
  it('the files bundle, the Markdown twin and the search hold today\'s values and only the public fields ahead', async () => {
    const s = site({ 'content/menu/suppe.yml': soup })
    const { bundles } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema, drafts: false, now: NOW })
    const bundle = publicBundle(bundles.de!)
    const [item] = bundle.bricks.menu?.kind === 'collection' ? bundle.bricks.menu.items : []
    expect(item).toMatchObject({ data: { price: { amount: 950, currency: 'EUR' }, note: 'heiß' }, upcoming: [{ from: '2026-11-01', data: { price: { amount: 1050, currency: 'EUR' } } }] })
    const served = [JSON.stringify(bundle), await entryMarkdown(item!, 'menu', { schema }), JSON.stringify(await searchIndex(bundle, new Map(), schema))]
    for (const text of served) expect(text).not.toContain('Trüffelgeheimnis')
  })
})

// Slice 6, the hours of a file site. Wrong behaviour caught: a file `hours.md` written before `closed` existed (no key)
// is refused ("“closed” is missing.") or reads as closed; a closure or a season in `$changes` reaches the page in another
// form than the platform's (the page reads both with one `hoursOn`).
describe('the hours in a file (slice 6)', () => {
  const hoursSchema = serializeSchema(defineWritten({
    name: 'Praxis', url: 'https://praxis.example', timeZone: 'Europe/Vienna', country: 'AT',
    locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
    bricks: { hours: hoursPattern() },
  }))
  const day = (closed: boolean, from = '07:30', to = '19:00') => (closed ? '    closed: true\n' : `    closed: false\n    from1: '${from}'\n    to1: '${to}'\n`)
  const weekText = (from = '07:30') => `week:\n${['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((d) => `  ${d}:\n${day(d === 'sa' || d === 'su', from)}`).join('')}`
  const build = async (text: string) => {
    const s = site({ 'content/hours.md': `---\nholidayNoticeDays: 14\n${text}---\n` })
    return buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: hoursSchema, drafts: false, now: NOW })
  }

  it('a file without closed is valid and reads as open', async () => {
    const { bundles, errors } = await build(weekText())
    expect(errors).toEqual([])
    const hours = bundles.de!.bricks.hours as unknown as HoursItem
    expect(hours.data.closed).not.toBe(true)
    expect(hoursOn({ hours, country: 'AT' }, '2026-10-08')).toMatchObject({ closed: false, source: 'week' })
  })

  // Number 1 of slice 6, the file home (the platform home: ginko-server/test/dated-yearly.test.ts). Wrong behaviour
  // caught: a file's closure, new hours or yearly season reaches the page in another form than the platform's, so a page
  // answers a day differently by where the site keeps its content.
  it('number 1: the hours of both homes, the file read', async () => {
    const json = (value: unknown) => JSON.stringify(value)
    const text = [
      `week: ${json(bothHomesHours.stored.week)}`, `closed: ${bothHomesHours.stored.closed}`, '$changes:',
      ...bothHomesHours.changes.flatMap((c) => [
        `  - from: ${c.from}`, ...(c.until ? [`    until: ${c.until}`] : []), ...(c.yearly ? ['    yearly: true'] : []), ...(c.name ? [`    name: ${c.name}`] : []),
        `    set: ${json(c.set)}`,
      ]),
    ].join('\n')
    const s = site({ 'content/hours.md': `---\nholidayNoticeDays: 14\n${text}\n---\n` })
    const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: hoursSchema, drafts: false, now: new Date(`${bothHomesHours.savedOn}T10:00:00Z`) })
    expect(errors).toEqual([])
    const item = bundles.de!.bricks.hours as unknown as HoursItem
    expect(bothHomesHours.answers(item, (day) => valuesOn(item, day))).toEqual({ ahead: bothHomesHours.ahead, days: bothHomesHours.days })
  })

  it('a closure and a season in $changes reach the page as holding and upcoming, read by the one hoursOn', async () => {
    const changesText = `$changes:\n  - from: 2026-10-08\n    until: 2026-10-08\n    name: Krankheit\n    set: { closed: true }\n  - from: 2026-11-01\n    until: 2027-03-31\n    yearly: true\n    name: Winter\n    set:\n      ${weekText('09:00').replace(/\n/g, '\n      ').trimEnd()}\n`
    const { bundles, errors } = await build(`${weekText()}${changesText}`)
    expect(errors).toEqual([])
    const fromFile = bundles.de!.bricks.hours as unknown as HoursItem
    expect(hoursOn({ hours: fromFile }, '2026-10-08')).toMatchObject({ closed: true, reason: 'Krankheit', source: 'closure' })
    expect(hoursOn({ hours: fromFile }, '2026-10-09')).toMatchObject({ closed: false, source: 'week', times: [{ from: '07:30', to: '19:00' }] })
    expect(hoursOn({ hours: fromFile }, '2027-11-04')).toMatchObject({ closed: false, source: 'season', times: [{ from: '09:00', to: '19:00' }] })
    expect(fromFile.holding).toEqual([{ from: '2026-10-08', until: '2026-10-08', name: 'Krankheit', data: { closed: true }, normal: { closed: null } }])
    // The file has no `closed:`: the normal value is missing (null, bundle.ts), and the readers take that as open.
    expect(fromFile.upcoming?.map((u) => [u.from, u.until, u.name, u.yearly])).toEqual([['2026-11-01', '2027-03-31', 'Winter', true]])
  })
})
