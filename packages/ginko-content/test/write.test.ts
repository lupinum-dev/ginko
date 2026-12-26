// The writer's one form, the patcher and what the reader takes back (CONTENT.md "Dateien", D171, D172).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collection, defineSite, f, serializeSchema, single } from '@lupinum/ginko/internal'
import { readContent } from '../src/read.ts'
import { OUTDATED_PRINT, newEntryFile, writeEntryFile, type FileEntry } from '../src/write.ts'

const schema = serializeSchema(defineSite({
  site: 'form', name: 'Form', url: 'https://form.example', timeZone: 'Europe/Vienna',
  locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu'] }, pages: { home: { de: '/', en: '/en' } },
  bricks: {
    people: collection({ listing: { title: 'name' }, label: 'Leute', source: 'files', max: 5, order: 'manual', fields: { name: f.text('Name') } }),
    items: collection({
      body: 'body', listing: { title: 'title' }, label: 'Dinge', source: 'files', max: 20, order: 'manual',
      route: { de: '/dinge/[slug]', en: '/en/things/[slug]' },
      fields: {
        title: f.text('Titel'),
        teaser: f.text('Satz', { optional: true }),
        about: f.longtext('Über', { optional: true }),
        intro: f.markdown('Einleitung', { optional: true }),
        size: f.number('Größe', { min: 0, max: 100, step: 1, optional: true }),
        price: f.money('Preis', { optional: true }),
        open: f.boolean('Offen', { optional: true }),
        day: f.date('Tag', { optional: true }),
        start: f.time('Beginn', { optional: true }),
        when: f.daterange('Zeitraum', { optional: true }),
        kind: f.choice('Art', { options: ['small', 'large'], optional: true }),
        tags: f.choices('Schlagworte', { options: ['red', 'green'], optional: true }),
        diet: f.choices('Ernährung', { options: ['vegan', 'vegetarian'] }),
        owner: f.ref('Besitzer', { to: 'people', optional: true }),
        team: f.refs('Team', { to: 'people', max: 5, optional: true }),
        steps: f.list('Schritte', { itemLabel: 'Schritt', fields: { label: f.text('Name'), note: f.text('Notiz', { optional: true }) }, max: 5, optional: true }),
        words: f.list('Wörter', { itemLabel: 'Wort', fields: { word: f.text('Wort') }, max: 5, optional: true }),
        week: f.rows('Woche', { rows: 'workdays', fields: { from: f.time('Ab', { optional: true }) }, optional: true }),
        hero: f.image('Bild', { optional: true }),
        sheet: f.file('Blatt', { accept: ['pdf'], maxBytes: 1024 * 1024, optional: true }),
        site: f.text('Website', { format: 'url', optional: true }),
        slug: f.slug('Adresse', { from: 'title' }),
        body: f.markdown('Text', { optional: true }),
      },
    }),
    about: single({ label: 'Über uns', source: 'files', fields: { title: f.text('Titel'), story: f.markdown('Geschichte'), team: f.markdown('Team', { optional: true }) } }),
  },
}))

const base = { title: { de: 'Ding' }, diet: ['vegan'], slug: { de: 'ding' } }
const entry = (data: Record<string, unknown>, extra: Partial<FileEntry> = {}): FileEntry => ({ id: 'items/ding', data: { ...base, ...data } as FileEntry['data'], ...extra })
const write = (e: FileEntry, locale = 'de', existing?: string) => writeEntryFile({ schema, brick: 'items', entry: e, locale, file: locale === 'de' ? 'items/1.ding.md' : `items/1.ding.${locale}.md`, existing })

describe('the one form of a new file', () => {
  // Wrong behaviour caught: a value written in a form the files do not use (quotes, flow or block, money with cents, a
  // time without quotes), or in a form the reader reads as something else.
  it.each<[string, Record<string, unknown>, string]>([
    ['text: plain, quoted only where YAML needs it', { teaser: { de: 'Ein Satz: mit Doppelpunkt' } }, 'teaser: "Ein Satz: mit Doppelpunkt"'],
    ['text: a no-break space stays the character', { teaser: { de: 'Prix : 12' } }, 'teaser: "Prix : 12"'],
    ['text: a word YAML would read as null is quoted', { teaser: { de: '~' } }, 'teaser: "~"'],
    ['text: an empty text is two quotes (js-yaml 5 dumps it as an empty line)', { teaser: { de: '' } }, 'teaser: ""'],
    ['list: an empty text in a row', { steps: [{ _id: 'r1', label: { de: 'Eins' }, note: { de: '' } }] }, 'steps:\n  - label: Eins\n    note: ""'],
    ['longtext with lines: a literal block', { about: { de: 'Zeile eins\nZeile zwei' } }, 'about: |-\n  Zeile eins\n  Zeile zwei'],
    ['markdown beside the body: a literal block', { intro: { de: 'Ein **fetter** Satz.\n\nZweiter Absatz.\n' } }, 'intro: |\n  Ein **fetter** Satz.\n\n  Zweiter Absatz.'],
    ['slug: after its field, only when it is not the name', { slug: { de: 'anders' } }, 'slug: anders'],
    ['number', { size: 3 }, 'size: 3'],
    ['money with cents: the shortest number', { price: { amount: 1250 } }, 'price: 12.5'],
    ['money without cents', { price: { amount: 900 } }, 'price: 9'],
    ['boolean', { open: true }, 'open: true'],
    ['date: plain', { day: '2026-10-24' }, 'day: 2026-10-24'],
    ['time: single quotes', { start: '19:00' }, "start: '19:00'"],
    ['daterange: a block map', { when: { from: '2026-11-14', to: '2026-11-15' } }, 'when:\n  from: 2026-11-14\n  to: 2026-11-15'],
    ['choice', { kind: 'small' }, 'kind: small'],
    ['choices: flow', { diet: ['vegan', 'vegetarian'] }, 'diet: [vegan, vegetarian]'],
    ['choices empty on an optional field: []', { tags: [] }, 'tags: []'],
    ['choices empty on a required field: none', { diet: [] }, 'diet: none'],
    ['ref', { owner: 'people/anna' }, 'owner: people/anna'],
    ['refs: flow', { team: ['people/anna', 'people/ben'] }, 'team: [people/anna, people/ben]'],
    ['list: rows in block form without their ids', { steps: [{ _id: 'r123456789', label: { de: 'Eins' }, note: { de: 'mit, Komma' } }] }, 'steps:\n  - label: Eins\n    note: mit, Komma'],
    ['list of one subfield: plain values in flow form', { words: [{ _id: 'r1', word: { de: 'a' } }, { _id: 'r2', word: { de: 'b, c' } }] }, 'words: [a, "b, c"]'],
    ['rows: a block map, times quoted inside', { week: { mo: { from: '09:00' }, tu: { from: '10:30' } } }, "week:\n  mo:\n    from: '09:00'\n  tu:\n    from: '10:30'"],
    ['image: src and alt, no focus', { hero: { file: '/img/a.jpg', alt: { de: 'Ein Bild' } } }, 'hero:\n  src: /img/a.jpg\n  alt: Ein Bild'],
    ['file: its path', { sheet: { file: '/docs/a.pdf' } }, 'sheet: /docs/a.pdf'],
    ['text with a format: once, in the main file', { site: 'https://form.example/a' }, 'site: https://form.example/a'],
  ])('%s', async (_, data, expected) => {
    const lines = (await write(entry(data)))!.split('\n')
    const key = expected.split(':')[0]!
    const at = lines.findIndex((l) => l.startsWith(`${key}:`))
    expect(lines.slice(at, at + expected.split('\n').length).join('\n')).toBe(expected)
  })

  // Wrong behaviour caught: the reader or the writer takes two decimals for every currency, so ¥1,250 is stored as
  // ¥125,000 and written back as 12.5.
  it.each<[string, string | undefined, string, number]>([
    ['EUR, the site currency', undefined, '12.5', 1250],
    ['JPY, the field currency', 'JPY', '1250', 1250],
    ['KWD, three decimals', 'KWD', '12.345', 12345],
  ])('money in %s goes from a file to the stored value and back unchanged', async (_, currency, written, amount) => {
    const own = structuredClone(schema)
    const brick = own.bricks.items!
    if (currency) (brick.fields.price as { currency?: string }).currency = currency
    const file = `---\ntitle: Ding\nprice: ${written}\ndiet: [vegan]\n$changes:\n  - from: 2099-01-01\n    set:\n      price: ${written}\n---\n`
    const s = site({ 'content/items/1.ding.md': file })
    const result = await readContent(s.content, s.public, own)
    expect(result.errors).toEqual([])
    const read1 = result.entries.items![0]!
    expect(read1.data.price).toEqual({ amount })
    expect(read1.changes![0]!.set.price).toEqual({ amount })
    const input = { schema: own, brick: 'items', entry: read1 as FileEntry, locale: 'de', file: 'items/1.ding.md' }
    expect(await writeEntryFile(input)).toBe(file)
    expect(await writeEntryFile({ ...input, existing: file })).toBe(file)
  })

  it.each<[string, Partial<FileEntry>, string]>([
    ['$draft', { draft: true }, '$draft: true'],
    ['$publishAt with minutes', { publishAt: '2026-12-01T09:00' }, '$publishAt: 2026-12-01T09:00'],
    ['$redirectFrom with one path', { redirectFrom: ['/alt'] }, '$redirectFrom: /alt'],
    ['$redirectFrom with two paths', { redirectFrom: ['/a', '/b'] }, '$redirectFrom: [/a, /b]'],
    ['$changes: block rows, set as a block map, money in units', { changes: [{ from: '2026-12-24', until: '2026-12-26', name: 'Feiertage', set: { open: false, price: { amount: 1500 } } }] }, '$changes:\n  - from: 2026-12-24\n    until: 2026-12-26\n    name: Feiertage\n    set:\n      price: 15\n      open: false'],
  ])('%s after the fields', async (_, extra, expected) => {
    expect(await write(entry({ size: 3 }, extra))).toBe(`---\ntitle: Ding\nsize: 3\ndiet: [vegan]\n${expected}\n---\n`)
  })

  it('writes a translation with only what it translates, and $outdated for a text older than the main text', async () => {
    const e = entry({ teaser: { de: 'Neu', en: 'Old' }, size: 3, hero: { file: '/img/a.jpg', alt: { de: 'Bild', en: 'Picture' } }, steps: [{ _id: 'r1', label: { de: 'Eins' } }, { _id: 'r2', label: { de: 'Zwei', en: 'Two' } }] }, {
      prints: { teaser: { en: 'print of an older main text' }, 'steps.r2.label': { en: 'also older' }, 'hero.alt': { en: '' } },
    })
    e.prints!['hero.alt']!.en = (await import('@lupinum/ginko/internal')).printOf('Bild')
    expect(await write(e, 'en')).toBe('---\nteaser: Old\nsteps:\n  - {}\n  - label: Two\nhero:\n  alt: Picture\n$outdated: [teaser, steps.1.label]\n---\n')
  })

  // Wrong behaviour caught: a name per language is written as a map into the main file (which the reader refuses), or the
  // English name is lost on a pull, or it lands on the wrong change (rows go by position).
  it('writes a change\'s main name into the main file and its other names by position into the translation file', async () => {
    const changes = [
      { from: '2026-12-01', until: '2026-12-01', name: 'Ruhetag', set: { open: false } },
      { from: '2026-12-24', until: '2026-12-26', name: { de: 'Feiertage', en: 'Holidays' }, set: { open: false } },
    ]
    expect(await write(entry({ size: 3 }, { changes }))).toContain('    name: Feiertage\n')
    expect(await write(entry({ size: 3 }, { changes }), 'en')).toBe('---\n$changes:\n  - {}\n  - name: Holidays\n---\n')
  })

  it('writes the body after one blank line, and no front matter lines when there are no keys', async () => {
    expect(await write(entry({ body: { de: 'Hallo.\n' } }))).toBe('---\ntitle: Ding\ndiet: [vegan]\n---\n\nHallo.\n')
    expect(await write(entry({ body: { de: 'Hallo.\n', en: 'Hello.\n' } }), 'en')).toBe('Hello.\n')
    expect(await write(entry({}), 'en')).toBeUndefined()
  })

  // Wrong behaviour caught: a body with `translate: false` is one text, and the writer leaves it out of the file.
  it('writes a body that is not translated into the main file, as a text and as a tree', async () => {
    const own = structuredClone(schema)
    ;(own.bricks.items!.fields.body as { translate?: false }).translate = false
    const file = '---\ntitle: Ding\ndiet: [vegan]\n---\n\nHallo.\n'
    const s = site({ 'content/items/1.ding.md': file })
    for (const markdown of ['text', undefined] as const) {
      const read1 = (await readContent(s.content, s.public, own, markdown ? { markdown } : {})).entries.items![0]!
      const input = { schema: own, brick: 'items', entry: read1 as FileEntry, locale: 'de', file: 'items/1.ding.md' }
      // The serializer ends a tree's text without the last line break.
      expect((await writeEntryFile(input))!.trimEnd()).toBe(file.trimEnd())
      // A patch keeps the body (`ginko pull` reads the text).
      if (markdown) expect(await writeEntryFile({ ...input, existing: file })).toBe(file)
    }
  })

  // Wrong behaviour caught: an empty list is left out, and the next read gives the default (or no list) instead of it.
  it.each<[string, Record<string, unknown>, string]>([
    ['optional with a default', { default: [{ _id: 'r000000001', label: { de: 'Eins' } }] }, 'steps: []\n'],
    ['required with a default', { optional: undefined, default: [{ _id: 'r000000001', label: { de: 'Eins' } }] }, 'steps: []\n'],
    ['required with an empty default: left out', { optional: undefined, default: [] }, ''],
    ['optional', {}, 'steps: []\n'],
    ['required without a default: left out', { optional: undefined }, ''],
  ])('an empty list %s reads back as it was', async (_, options, line) => {
    const own = structuredClone(schema)
    Object.assign(own.bricks.items!.fields.steps!, options)
    // A change takes no text per language, so the columns are one text.
    const columns = (own.bricks.items!.fields.steps as { of: Record<string, { translate?: false }> }).of
    for (const column of Object.values(columns)) column.translate = false
    const file = `---\ntitle: Ding\ndiet: [vegan]\n${line}---\n`
    const changes = [{ from: '2099-01-01', set: { steps: [] } }]
    const input = { schema: own, brick: 'items', entry: entry({ steps: [] }), locale: 'de', file: 'items/1.ding.md' }
    expect(await writeEntryFile(input)).toBe(file)
    expect(await writeEntryFile({ ...input, existing: file })).toBe(file)
    const s = site({ 'content/items/1.ding.md': (await writeEntryFile({ ...input, entry: entry({ steps: [] }, { changes }) }))! })
    const result = await readContent(s.content, s.public, own, { markdown: 'text' })
    expect(result.errors).toEqual([])
    const back = result.entries.items![0]!
    expect(back.data.steps).toEqual([])
    expect(back.changes![0]!.set).toEqual({ steps: [] })
  })

  it('proposes the path of a new file from the folder', () => {
    const e = { id: 'items/neu', order: 4 }
    expect(newEntryFile(schema, 'items', e, 'de', ['1.ding.md'])).toBe('items/4.neu.md')
    expect(newEntryFile(schema, 'items', e, 'en', ['1.ding.md', '4.neu.md'])).toBe('items/4.neu.en.md')
    expect(newEntryFile(schema, 'people', { id: 'people/anna' }, 'de', ['ben.yml', 'carl.yml', 'dora.md'])).toBe('people/1.anna.yml')
    expect(newEntryFile(schema, 'about', { id: 'about' }, 'en', ['about.md'])).toBe('about.en.md')
  })
})

describe('the focus point of an image', () => {
  const photo = entry({ hero: { file: 'up1', alt: { de: 'Bild', en: 'Picture' } } })
  const out = (locale: string, fileFocus?: Record<string, { x: number; y: number }>, existing?: string) => writeEntryFile({
    schema, brick: 'items', entry: photo, locale, file: locale === 'de' ? 'items/1.ding.md' : `items/1.ding.${locale}.md`,
    filePaths: { up1: '/img/a.jpg' }, ...(fileFocus ? { fileFocus } : {}), ...(existing ? { existing } : {}),
  })

  // Wrong behaviour caught: a pull drops the owner's crop point, writes it into a translation, or rewrites a file whose
  // point did not change.
  it('is written into the value in the main file only, and a changed point is a change', async () => {
    const main = (await out('de', { up1: { x: 0.5, y: 0.4 } }))!
    expect(main).toContain('hero:\n  src: /img/a.jpg\n  alt: Bild\n  focus: { x: 0.5, y: 0.4 }\n')
    expect(await out('en', { up1: { x: 0.5, y: 0.4 } })).toBe('---\nhero:\n  alt: Picture\n---\n')
    expect(await out('de', { up1: { x: 0.5, y: 0.4 } }, main)).toBe(main)
    expect(await out('de', { up1: { x: 0.2, y: 0.4 } }, main)).toBe(main.replace('x: 0.5', 'x: 0.2'))
    expect(await out('de', undefined, main)).toBe(main.replace('\n  focus: { x: 0.5, y: 0.4 }', ''))
  })

  // Wrong behaviour caught: the reader drops the point (a file brick crops around the centre), takes one outside the
  // photo, or quietly keeps one of two different points of one file.
  it.each<[string, Record<string, string>, string[], { x: number; y: number } | undefined]>([
    ['kept on the file', { 'content/items/1.ding.md': '---\ntitle: Ding\ndiet: [vegan]\nhero: { src: /img/a.jpg, alt: Bild, focus: { x: 0.5, y: 0.4 } }\n---\n' }, [], { x: 0.5, y: 0.4 }],
    ['outside the photo', { 'content/items/1.ding.md': '---\ntitle: Ding\ndiet: [vegan]\nhero: { src: /img/a.jpg, alt: Bild, focus: { x: 1.5, y: 0.4 } }\n---\n' }, ['“hero”: focus is { x, y }, each from 0 (left, top) to 1 (right, bottom), like { x: 0.5, y: 0.4 }.'], undefined],
    ['two points for one file', {
      'content/items/1.ding.md': '---\ntitle: Ding\ndiet: [vegan]\nhero: { src: /img/a.jpg, alt: Bild, focus: { x: 0.5, y: 0.4 } }\n---\n',
      'content/items/2.zwei.md': '---\ntitle: Zwei\ndiet: [vegan]\nhero: { src: /img/a.jpg, alt: Bild, focus: { x: 0.1, y: 0.4 } }\n---\n',
    }, ['“hero”: /img/a.jpg has the focus { x: 0.5, y: 0.4 } in items/1.ding.md. A file has one focus point: give every value that shows it the same one.'], { x: 0.5, y: 0.4 }],
  ])('%s', async (_, files, errors, focus) => {
    const r = await read({ ...files, 'public/img/a.jpg': 'jpeg' })
    expect(r.errors.map((e) => e.message)).toEqual(errors)
    expect(r.files['/img/a.jpg']?.focus).toEqual(focus)
  })
})

describe('the patcher', () => {
  const existing = '---\n# The name on the sign\ntitle: Ding\n# Short, for the list\nteaser:   "Kurz"\nprice: 12.50\ndiet:\n  - vegan\n---\nText.\n'
  const data = { teaser: { de: 'Kurz' }, price: { amount: 1250 }, body: { de: 'Text.\n' } }

  // Wrong behaviour caught: a change to one value rewrites other keys, drops the comments, reshuffles the keys or
  // rewrites the body.
  it.each<[string, Record<string, unknown>, string]>([
    ['nothing changed: the same bytes', data, existing],
    ['one key changed: only its lines, the comment above stays', { ...data, teaser: { de: 'Neu' } }, existing.replace('teaser:   "Kurz"', 'teaser: Neu')],
    ['a new key: at its place in the key order, the others stay', { ...data, size: 3 }, existing.replace('price: 12.50', 'size: 3\nprice: 12.50')],
    ['a new key before every key: above the first key and its comment', { ...data, slug: { de: 'neu' } }, existing.replace('# Short, for the list', 'slug: neu\n# Short, for the list')],
    ['a removed key: with its comment', { price: data.price, body: data.body }, existing.replace('# Short, for the list\nteaser:   "Kurz"\n', '')],
    ['the body changed: the front matter stays', { ...data, body: { de: 'Neuer Text.\n' } }, existing.replace('---\nText.\n', '---\n\nNeuer Text.\n')],
  ])('%s', async (_, changed, expected) => {
    expect(await write(entry(changed), 'de', existing)).toBe(expected)
  })

  // Wrong behaviour caught: a file with Windows line ends gets a second front matter, or loses a value or its text.
  it('writes a file with CRLF line ends again in the one form, with the stored text', async () => {
    const crlf = '---\r\n# The name on the sign\r\ntitle: Ding\r\nteaser: "Kurz"\r\ndiet:\r\n  - vegan\r\n---\r\n\r\nText.\r\nZwei.\r\n'
    const r = await read({ 'content/items/1.ding.md': crlf })
    expect(r.errors).toEqual([])
    const out = await writeEntryFile({ schema, brick: 'items', entry: r.entries.items![0]!, locale: 'de', file: 'items/1.ding.md', existing: crlf })
    expect(out).toBe('---\ntitle: Ding\nteaser: Kurz\ndiet: [vegan]\n---\n\nText.\r\nZwei.\r\n')
    expect((await read({ 'content/items/1.ding.md': out! })).entries.items![0]!.data).toEqual(r.entries.items![0]!.data)
  })
})

/** A site folder with `content/` and `public/` from a map of relative paths to file contents. */
function site(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-write-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return { content: join(root, 'content'), public: join(root, 'public') }
}
const read = async (files: Record<string, string>) => { const s = site(files); return readContent(s.content, s.public, schema, { markdown: 'text' }) }

describe('what the reader takes back', () => {
  // Wrong behaviour caught: a brick with Markdown beside the body cannot be a file brick, `$outdated` is lost (every
  // translation reads as current), or a round trip adds a blank line to the text each time.
  it('reads Markdown fields beside the body from front matter blocks', async () => {
    const r = await read({ 'content/about.md': '---\ntitle: Über uns\nstory: |\n  Wir **kochen**.\nteam: |-\n  Zwei Leute.\n---\n' })
    expect(r.errors).toEqual([])
    expect(r.entries.about![0]!.data).toEqual({ title: { de: 'Über uns' }, story: { de: 'Wir **kochen**.\n' }, team: { de: 'Zwei Leute.' } })
  })

  it('stores the text without the blank line after the front matter', async () => {
    const r = await read({ 'content/items/1.ding.md': '---\ntitle: Ding\ndiet: [vegan]\n---\n\nText.\n' })
    expect(r.entries.items![0]!.data.body).toEqual({ de: 'Text.\n' })
  })

  it('gives each leaf named in $outdated a print no main text has', async () => {
    const r = await read({
      'content/items/1.ding.md': '---\ntitle: Ding\nteaser: Neu\ndiet: [vegan]\nsteps:\n  - label: Eins\n  - label: Zwei\n---\n',
      'content/items/1.ding.en.md': '---\ntitle: Thing\nteaser: Old\nsteps:\n  - label: One\n  - label: Two\n$outdated: [teaser, steps.1.label]\n---\n',
    })
    expect(r.errors).toEqual([])
    const e = r.entries.items![0]!
    const second = (e.data.steps as { _id: string }[])[1]!._id
    expect(e.prints?.teaser?.en).toBe(OUTDATED_PRINT)
    expect(e.prints?.[`steps.${second}.label`]?.en).toBe(OUTDATED_PRINT)
    expect(e.prints?.title?.en).not.toBe(OUTDATED_PRINT)
  })

  it.each([
    ['in the main file', { 'content/items/1.ding.md': '---\ntitle: Ding\ndiet: [vegan]\n$outdated: [title]\n---\n' }, '“$outdated” belongs in a translation file: it names the texts of that language that are older than the main text.'],
    ['naming no text of the translation', { 'content/items/1.ding.md': '---\ntitle: Ding\ndiet: [vegan]\n---\n', 'content/items/1.ding.en.md': '---\ntitle: Thing\n$outdated: [teaser]\n---\n' }, '“$outdated” names “teaser”, which is no translated text of this file.'],
  ])('refuses $outdated %s', async (_, files, message) => {
    expect((await read(files)).errors.map((e) => e.message)).toContain(message)
  })

  // Wrong behaviour caught: an image beside the file in a front-matter Markdown field reads fine and shows as a broken
  // image on the site (only the text of the file has its images resolved).
  it('refuses an image path relative to the file in a Markdown field beside the body', async () => {
    const r = await read({ 'content/about.md': '---\ntitle: Über uns\nstory: |\n  ![Küche](./kueche.jpg) ![Saal](/images/saal.jpg)\n---\n' })
    expect(r.errors.map((e) => e.message)).toEqual(['“story” names the image “./kueche.jpg” by a path relative to the file. An image beside the file works in the text of the file; in this field, write its path from / under public/, like /images/kueche.jpg.'])
  })
})
