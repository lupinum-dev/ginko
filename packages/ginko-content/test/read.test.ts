// Files → stored entries (CONTENT.md "Dateien"). Each test writes its own content folder.
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { collection, defineSite, f, single } from '@lupinum/ginko/internal'
import { fileMarkdownRef, serializeSchema, withMarkdownRefs } from '@lupinum/ginko/internal'
import { buildFileBundles, publicBundle } from '../src/index.ts'
import { errorLine, readContent } from '../src/read.ts'

const schema = serializeSchema(defineSite({
  site: 'doku', name: 'Doku', url: 'https://doku.example', timeZone: 'Europe/Vienna',
  locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/', en: '/en' } },
  bricks: {
    docs: collection({ body: 'body',
      listing: { title: 'title' },
      label: 'Doku', source: 'files', max: 50, order: 'manual',
      route: { de: '/doku/[slug]', en: '/en/docs/[slug]' },
      // Listed in English also without a translation (the main-language page), so the fallback of file entries shows.
      untranslated: 'fallback',
      fields: {
        title: f.text('Titel'),
        slug: f.slug('Adresse', { from: 'title' }),
        price: f.money('Preis', { optional: true }),
        hero: f.image('Bild', { optional: true }),
        steps: f.list('Schritte', { itemLabel: 'Schritt', fields: { label: f.text('Name') }, max: 10, optional: true }),
        body: f.markdown('Text'),
      },
    }),
    pages: collection({ body: 'body',
      listing: { title: 'title' },
      label: 'Seiten', source: 'files', max: 5, order: 'manual',
      route: { de: '/seite/[slug]', en: '/en/page/[slug]' },
      fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), body: f.markdown('Text', { profile: 'page' }) },
    }),
    legal: single({ body: 'body', label: 'Rechtliches', source: 'files', fields: { title: f.text('Titel'), body: f.markdown('Text') } }),
    notices: collection({ listing: { title: 'text' }, label: 'Hinweise', max: 5, order: 'manual', fields: { text: f.text('Text') } }),
  },
  components: {
    figure: { kind: 'block', label: 'Bild', describe: 'Bild mit Maßen', props: { src: f.image('Bild'), width: f.number('Breite', { min: 1, max: 10000, step: 1, optional: true }), height: f.number('Höhe', { min: 1, max: 10000, step: 1, optional: true }) } },
    card: { kind: 'block', label: 'Karte', describe: 'Karte mit Bild', props: { image: f.image('Bild', { optional: true }), imageWidth: f.number('Bildbreite', { min: 1, max: 10000, step: 1, optional: true }), imageHeight: f.number('Bildhöhe', { min: 1, max: 10000, step: 1, optional: true }) } },
  },
}))

/** A site folder with `content/` and `public/` from a map of relative paths to file contents. */
function site(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-content-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return { content: join(root, 'content'), public: join(root, 'public') }
}
const md = (front: string, body = 'Text.') => `---\n${front}\n---\n\n${body}\n`
const read = (files: Record<string, string>) => { const s = site(files); return readContent(s.content, s.public, schema) }

describe('readContent', () => {
  it('reads a collection entry with its translation, order and slugs', async () => {
    const r = await read({
      'content/docs/2.bausteine.md': md('title: Bausteine'),
      'content/docs/1.einstieg.md': md('title: Einstieg'),
      'content/docs/1.einstieg.en.md': md('title: Getting started\nslug: getting-started'),
    })
    expect(r.errors).toEqual([])
    expect(r.entries.docs!.map((e) => [e.id, e.order, e.data.title, e.data.slug])).toEqual([
      ['docs/einstieg', 1, { de: 'Einstieg', en: 'Getting started' }, { de: 'einstieg', en: 'getting-started' }],
      ['docs/bausteine', 2, { de: 'Bausteine' }, { de: 'bausteine' }],
    ])
    expect((r.entries.docs![0]!.data.body as { de: { nodes: unknown[] } }).de.nodes.length).toBeGreaterThan(0)
  })

  // Wrong behaviour caught: a file saved with a byte order mark (some Windows editors) loses its front matter, and a
  // closing `---` that was forgotten is reported as "title is missing" although the file has a title.
  it('reads a file with a byte order mark, and names front matter without an end', async () => {
    const r = await read({
      'content/docs/1.einstieg.md': `\uFEFF${md('title: Einstieg')}`,
      'content/docs/2.offen.md': '---\ntitle: Offen\n\nText.\n',
      'content/legal.md': '---\ntitle: Linie\n---\n\nOben.\n\n---\n\nUnten.\n',
    })
    expect(r.errors.map(errorLine)).toEqual(['content/docs/2.offen.md:1: The front matter has no end. Write a line with --- below its last field.'])
    expect(r.entries.docs!.map((e) => e.data.title)).toEqual([{ de: 'Einstieg' }])
  })

  // Wrong behaviour caught: a brick or its folder is renamed, every entry leaves the site, and nothing says a word.
  it('warns about content that no brick reads', async () => {
    const r = await read({
      'content/doc/1.einstieg.md': md('title: Einstieg'),
      'content/legals.md': md('title: Impressum'),
      'content/docs.md': md('title: Doku'),
      'content/README.md': 'How we write.',
      'content/images/plan.svg': '<svg/>',
      // A brick on the platform: its folder may hold what `ginko pull` wrote.
      'content/notices/1.a.md': md('text: A', ''),
    })
    expect(r.errors).toEqual([])
    expect(r.warnings.map(errorLine)).toEqual([
      'content/docs.md: ginko.config.ts has no single “docs”, so this file is not read. Rename or delete it.',
      'content/legals.md: ginko.config.ts has no single “legals”, so this file is not read. Rename or delete it.',
      'content/doc: ginko.config.ts has no collection “doc”, so the files of this folder are not read. Rename or delete the folder.',
    ])
  })

  // Wrong (design V2 guess 8): the address field is found by its name `slug`, so a collection whose address field has
  // another name gets no address from its file names and no URL.
  it('takes the address from the file name into the slug field, whatever it is called', async () => {
    const adresse = serializeSchema(defineSite({
      site: 'doku', name: 'Doku', url: 'https://doku.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: {},
      bricks: { pages: collection({ body: 'body', listing: { title: 'title' }, label: 'Seiten', source: 'files', max: 5, order: 'manual', route: { de: '/seite/[slug]' }, fields: { title: f.text('Titel'), adresse: f.slug('Adresse', { from: 'title' }), body: f.markdown('Text') } }) },
    }))
    const s = site({ 'content/pages/1.ueber-uns.md': md('title: Über uns') })
    const r = await readContent(s.content, s.public, adresse)
    expect(r.errors).toEqual([])
    expect(r.entries.pages!.map((e) => e.data.adresse)).toEqual([{ de: 'ueber-uns' }])
  })

  // Wrong (design V2 guess 10): the text below the front matter goes to a field found by its name or type, not the
  // one `body` names, so a brick whose text field is called otherwise loses its text.
  it('puts the text of a file in the field `body` names', async () => {
    const story = serializeSchema(defineSite({
      site: 'doku', name: 'Doku', url: 'https://doku.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: {},
      bricks: { about: single({ body: 'story', label: 'Über uns', source: 'files', fields: { title: f.text('Titel'), story: f.markdown('Geschichte') } }) },
    }))
    const s = site({ 'content/about.md': md('title: Über uns', 'Seit 1990.') })
    const r = await readContent(s.content, s.public, story)
    expect(r.errors).toEqual([])
    expect(r.entries.about![0]!.data).toMatchObject({ title: { de: 'Über uns' }, story: { de: { nodes: [['p', {}, 'Seit 1990.']] } } })
  })

  it('reads a single and never touches platform bricks', async () => {
    const r = await read({ 'content/legal.md': md('title: Impressum'), 'content/legal.en.md': md('title: Imprint') })
    expect(r.errors).toEqual([])
    expect(r.entries.legal!.map((e) => [e.id, e.data.title])).toEqual([['legal', { de: 'Impressum', en: 'Imprint' }]])
    expect(r.entries.notices).toBeUndefined()
  })

  it('turns simple frontmatter forms into the stored format', async () => {
    const r = await read({
      'public/img/a.svg': '<svg width="40" height="30"></svg>',
      'content/docs/1.a.md': md('title: A\nprice: 12.5\nhero:\n  src: /img/a.svg\n  alt: Ein Bild\nsteps:\n  - label: Eins\n  - label: Zwei'),
      'content/docs/1.a.en.md': md('title: A\nhero:\n  alt: A picture\nsteps:\n  - One\n  - Two'),
    })
    expect(r.errors).toEqual([])
    const data = r.entries.docs![0]!.data
    expect(data.price).toEqual({ amount: 1250 })
    expect(data.hero).toEqual({ file: '/img/a.svg', alt: { de: 'Ein Bild', en: 'A picture' } })
    const steps = data.steps as { _id: string; label: Record<string, string> }[]
    expect(steps.map((s) => s.label)).toEqual([{ de: 'Eins', en: 'One' }, { de: 'Zwei', en: 'Two' }])
    expect(steps.every((s) => /^[A-Za-z0-9_-]{10}$/.test(s._id))).toBe(true)
    // An image registers its pixel size.
    expect(r.files['/img/a.svg']).toEqual({ url: '/img/a.svg', name: 'a.svg', size: 34, width: 40, height: 30 })
  })

  it.each([
    ['an unknown frontmatter key', { 'content/docs/1.a.md': md('title: A\ncolour: red') }, 'docs/1.a.md', /colour/],
    ['a locale the site does not have', { 'content/docs/1.a.md': md('title: A'), 'content/docs/1.a.fr.md': md('title: A') }, 'docs/1.a.fr.md', /fr/],
    ['a translation without its main file', { 'content/docs/1.a.en.md': md('title: A') }, 'docs/1.a.en.md', /./],
    ['two entries with the same slug', { 'content/docs/1.a.md': md('title: A\nslug: x'), 'content/docs/2.b.md': md('title: B\nslug: x') }, 'docs/2.b.md', /x/],
    ['a URL clash from the slug fallback (A has no English slug, B has "intro")', { 'content/docs/1.a.md': md('title: A\nslug: intro'), 'content/docs/2.b.md': md('title: B\nslug: other'), 'content/docs/2.b.en.md': md('title: B\nslug: intro') }, 'docs/2.b.en.md', /intro/],
    ['a missing image', { 'content/docs/1.a.md': md('title: A\nhero:\n  src: /img/none.png\n  alt: Weg') }, 'docs/1.a.md', /none\.png/],
    ['a body the field profile does not allow (h1 in a rich field)', { 'content/docs/1.a.md': md('title: A', '# Zu gross') }, 'docs/1.a.md', /“h1” is not allowed here/],
    ['a validation error (empty title)', { 'content/docs/1.a.md': md("title: ''") }, 'docs/1.a.md', /“title” is missing/],
  ])('reports %s with the file, and still reads the rest', async (_, files, file, message) => {
    const r = await read({ ...files, 'content/docs/9.ok.md': md('title: Gut') })
    expect(r.errors.filter((e) => e.file === file).map((e) => e.message + (e.path ?? ''))).toContainEqual(expect.stringMatching(message))
    expect(r.entries.docs!.some((e) => e.id === 'docs/ok')).toBe(true)
  })
})

describe('```md preview fences', () => {
  const fence = (code: string) => `Intro\n\n\`\`\`\`md preview\n${code}\n\`\`\`\`\n`

  // Bug caught: validate() saw only the fence's code, so the rendered preview reached the page unchecked (SSR printed the script).
  it.each([
    ['a script component', '::script\nalert(1)\n::', /script/],
    ['a javascript: link', ':a[x]{href="javascript:alert(1)"}', /Link is not allowed/],
    ['an on* attribute', ':img{src="/a.svg" onerror="alert(1)"}', /onerror/],
  ])('reports %s in the preview and leaves the file out', async (_, code, message) => {
    const r = await read({ 'content/pages/1.a.md': md('title: A', fence(code)) })
    expect(r.errors).toMatchObject([{ file: 'pages/1.a.md', path: 'body', message: expect.stringMatching(message) }])
    expect(r.entries.pages).toEqual([])
  })

  it('keeps a preview the field allows', async () => {
    const r = await read({ 'content/pages/1.a.md': md('title: A', fence('## Title\n\n[Link](https://example.com)')) })
    expect(r.errors).toEqual([])
    expect(JSON.stringify(r.entries.pages![0]!.data.body)).toContain('"preview"')
  })
})

describe('a list a file leaves out', () => {
  const lists = (options: Record<string, unknown>) => serializeSchema(defineSite({
    site: 'team', name: 'Team', url: 'https://team.example', timeZone: 'Europe/Vienna',
    locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo'] }, pages: { home: { de: '/' } },
    bricks: {
      team: single({ label: 'Team', source: 'files', fields: { title: f.text('Titel'), people: f.list('Leute', { itemLabel: 'Person', fields: { name: f.text('Name') }, max: 5, ...options }) } }),
    },
  }))

  // Wrong behaviour caught: the list is stored as `[]`, so its default is never used and `min` refuses an optional list.
  it.each<[string, Record<string, unknown>, unknown]>([
    ['optional with a default', { optional: true, default: [{ _id: 'r000000001', name: { de: 'Anna' } }] }, undefined],
    ['required with a default', { default: [{ _id: 'r000000001', name: { de: 'Anna' } }] }, [{ _id: 'r000000001', name: { de: 'Anna' } }]],
    ['optional with min', { optional: true, min: 1 }, undefined],
    ['required without a default: it stays the empty list', {}, []],
  ])('%s', async (_, options, stored) => {
    const s = site({ 'content/team.yml': 'title: Team\n' })
    const r = await readContent(s.content, s.public, lists(options))
    expect(r.errors).toEqual([])
    expect(r.entries.team![0]!.data.people).toEqual(stored)
  })

  it('gives the page its default', async () => {
    const s = site({ 'content/team.yml': 'title: Team\n' })
    const { bundles } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: lists({ default: [{ _id: 'r000000001', name: { de: 'Anna' } }] }) })
    const team = bundles.de!.bricks.team!
    expect(team.kind === 'single' && team.data.people).toEqual([{ _id: 'r000000001', name: 'Anna' }])
  })
})

describe('buildFileBundles', () => {
  it('builds one bundle per locale with URLs, and falls back to the main language without a page there', async () => {
    const s = site({ 'content/docs/1.einstieg.md': md('title: Einstieg'), 'content/docs/2.nur-de.md': md('title: Nur Deutsch'), 'content/docs/1.einstieg.en.md': md('title: Getting started\nslug: getting-started', 'English text.') })
    const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema })
    expect(errors).toEqual([])
    const en = bundles.en!.bricks.docs!
    expect(en.kind === 'collection' && en.items.map((i) => [i.data.title, i.urls, i.fallback.includes('title'), i.fallback.includes('body')])).toEqual([
      // A translated Markdown body is the translation, not a stale fallback (its print is of the main tree).
      ['Getting started', { de: '/doku/einstieg', en: '/en/docs/getting-started' }, false, false],
      ['Nur Deutsch', { de: '/doku/nur-de' }, true, true],
    ])
    expect(Object.keys(bundles.de!.bricks)).toEqual(['docs', 'pages', 'legal'])
  })

  // Wrong behaviour caught: a Markdown field beside `body`, or a body that is not translated, stays a text in the
  // bundle, and the Nuxt build stops in withMarkdownRefs.
  it('carries a tree for every Markdown field: beside the body and in a body that is not translated', async () => {
    const own = serializeSchema(defineSite({
      site: 'menu', name: 'Menu', url: 'https://menu.example', timeZone: 'Europe/Vienna',
      locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo'] }, pages: { home: { de: '/' } },
      bricks: {
        dishes: collection({
          body: 'body', listing: { title: 'title' }, label: 'Gerichte', source: 'files', max: 5, order: 'manual',
          fields: {
            title: f.text('Titel'),
            teaser: f.markdown('Kurz', { optional: true }),
            body: f.markdown('Text', { translate: false }),
          },
        }),
      },
    }))
    const s = site({ 'content/dishes/soup.md': md('title: Soup\nteaser: Hot **soup**.') })
    const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: own })
    expect(errors).toEqual([])
    const dishes = bundles.de!.bricks.dishes!
    const data = dishes.kind === 'collection' ? dishes.items[0]!.data as Record<string, any> : {}
    expect([data.teaser, data.body].map((value) => value.nodes[0][0])).toEqual(['p', 'p'])
    const trees = new Map()
    withMarkdownRefs(bundles.de!, own, trees, (brick, id, field) => fileMarkdownRef('de', brick, id, field))
    expect([...trees.keys()].map((ref) => ref.split('/').pop())).toEqual(['teaser.json', 'body.json'])
  })

  // Wrong behaviour caught: items without the file they come from or without the time of their newest file (translations included).
  it('items carry source (the file of their locale, else the main file) and updatedAt (newest of their files)', async () => {
    const s = site({ 'content/docs/1.einstieg.md': md('title: Einstieg'), 'content/docs/1.einstieg.en.md': md('title: Getting started'), 'content/docs/2.zwei.md': md('title: Zwei') })
    utimesSync(join(s.content, 'docs/1.einstieg.md'), new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'))
    utimesSync(join(s.content, 'docs/1.einstieg.en.md'), new Date('2026-02-01T00:00:00Z'), new Date('2026-02-01T00:00:00Z'))
    utimesSync(join(s.content, 'docs/2.zwei.md'), new Date('2026-03-01T00:00:00Z'), new Date('2026-03-01T00:00:00Z'))
    const { bundles } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema })
    const docs = bundles.de!.bricks.docs!
    expect(docs.kind === 'collection' && docs.items.map((i) => [i.id, i.source, i.updatedAt])).toEqual([
      ['docs/einstieg', 'content/docs/1.einstieg.md', '2026-02-01T00:00:00.000Z'],
      ['docs/zwei', 'content/docs/2.zwei.md', '2026-03-01T00:00:00.000Z'],
    ])
    // "Edit this page" on the English page must open the English file.
    const en = bundles.en!.bricks.docs!
    expect(en.kind === 'collection' && en.items.map((i) => i.source)).toEqual(['content/docs/1.einstieg.en.md', 'content/docs/2.zwei.md'])
  })
})

describe('publicBundle', () => {
  const events = serializeSchema(defineSite({
    site: 'ev', name: 'Ev', url: 'https://ev.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/' } },
    bricks: {
      events: collection({ body: 'body',
        listing: { title: 'title' },
        label: 'Termine', source: 'files', max: 50, order: 'manual', showUntil: { field: 'when' },
        route: { de: '/termine/[slug]' },
        fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), when: f.daterange('Wann'), body: f.markdown('Text') },
      }),
    },
  }))
  const now = new Date('2026-10-08T10:00:00Z')

  // Wrong behaviour caught: an ended entry (and its text) stays in the bundle, or a current/future one is dropped, or
  // repo paths leak (D111: the build leaves ended entries out, as the platform does).
  it('leaves out entries that ended and the source path, and keeps current and future ones', async () => {
    const s = site({
      'content/events/1.vorbei.md': md('title: Vorbei\nwhen:\n  from: 2026-09-01\n  to: 2026-09-02', 'EXPIRED-MARKER'),
      'content/events/2.heute.md': md('title: Heute\nwhen:\n  from: 2026-10-01\n  to: 2026-10-08'),
      'content/events/3.bald.md': md('title: Bald\nwhen:\n  from: 2026-11-01\n  to: 2026-11-02'),
    })
    const { bundles, errors } = await buildFileBundles({ contentDir: s.content, publicDir: s.public, schema: events, now })
    expect(errors).toEqual([])
    const full = bundles.de!
    expect(JSON.stringify(full)).not.toContain('EXPIRED-MARKER')
    const served = publicBundle(full)
    const brick = served.bricks.events!
    expect(brick.kind === 'collection' && brick.items.map((i) => i.data.title)).toEqual(['Heute', 'Bald'])
    expect(JSON.stringify(served)).not.toMatch(/EXPIRED-MARKER|"source"|content\/events/)
    const kept = publicBundle(full, { keepSource: true }).bricks.events!
    expect(kept.kind === 'collection' && kept.items.map((i) => i.source)).toEqual(['content/events/2.heute.md', 'content/events/3.bald.md'])
  })
})

describe('images in Markdown', () => {
  const svg = '<svg width="40" height="30"></svg>'
  const bodyJson = (r: Awaited<ReturnType<typeof read>>) => JSON.stringify((r.entries.docs![0]!.data.body as { de: { nodes: unknown[] } }).de.nodes)

  it('moves a co-located image to a content-addressed URL with its size', async () => {
    const r = await read({
      'content/docs/1.a.md': md('title: A', '![Alt](./cover.svg)'),
      'content/docs/cover.svg': svg,
    })
    expect(r.errors).toEqual([])
    const [url] = [...r.images.keys()]
    expect(url).toMatch(/^\/_ginko\/img\/[0-9a-f]{16}\.svg$/)
    expect(bodyJson(r)).toContain(`{"src":"${url}","alt":"Alt","width":40,"height":30}`)
  })

  it('resolves ../ against the file folder and accepts a bare file name', async () => {
    const r = await read({
      'content/docs/1.a.md': md('title: A', '![A](../shared/x.svg)\n\n![B](y.svg)'),
      'content/shared/x.svg': svg,
      'content/docs/y.svg': '<svg width="10" height="10"></svg>',
    })
    expect(r.errors).toEqual([])
    expect(r.images.size).toBe(2)
  })

  it.each([
    ['outside content/', '![A](../../escape.svg)', 'is outside content/'],
    ['missing', '![A](./nope.svg)', 'is missing'],
  ])('reports an image that is %s with its file', async (_name, body, message) => {
    const r = await read({ 'content/docs/1.a.md': md('title: A', body), 'escape.svg': svg })
    expect(r.errors.filter((e) => e.file === 'docs/1.a.md' && e.message.includes(message))).toHaveLength(1)
    expect(r.entries.docs ?? []).toEqual([])
  })

  it('adds the size to a public image and leaves remote images alone', async () => {
    const r = await read({
      'public/img/a.svg': svg,
      'content/docs/1.a.md': md('title: A', '![A](/img/a.svg)\n\n![R](https://example.com/r.jpg)'),
    })
    expect(r.errors).toEqual([])
    const json = bodyJson(r)
    expect(json).toContain('{"src":"/img/a.svg","alt":"A","width":40,"height":30}')
    expect(json).toContain('{"src":"https://example.com/r.jpg","alt":"R"}')
    expect(r.images.size).toBe(0)
  })

  // Bug caught: a relative image prop of a component reached validate() unchanged, so it failed as an unsafe URL.
  it('moves an image prop of a component to a content-addressed URL with its size', async () => {
    const r = await read({
      'content/pages/1.a.md': md('title: A', '::figure{src="./cover.svg"}\n::\n\n::card{image="./cover.svg"}\n::'),
      'content/pages/cover.svg': svg,
    })
    expect(r.errors).toEqual([])
    const [url] = [...r.images.keys()]
    expect(url).toMatch(/^\/_ginko\/img\/[0-9a-f]{16}\.svg$/)
    const body = JSON.stringify((r.entries.pages![0]!.data.body as { de: { nodes: unknown[] } }).de.nodes)
    expect(body).toContain(`{"src":"${url}","width":40,"height":30}`)
    // Bug caught: only `src` got a size, so a card image (`image`) made the page move while it loaded.
    expect(body).toContain(`{"image":"${url}","imageWidth":40,"imageHeight":30}`)
  })

  it.each([
    ['missing', './nope.svg', 'is missing'],
    // Bug caught: decodeURI threw a URIError, so readContent rejected and the build stopped without naming the file.
    ['a bare %', './50%off.svg', 'is not a valid path'],
  ])('reports a component image prop that is %s, with its file', async (_name, src, message) => {
    const r = await read({ 'content/pages/1.a.md': md('title: A', `::figure{src="${src}"}`) })
    expect(r.errors.filter((e) => e.file === 'pages/1.a.md' && e.message.includes(message))).toHaveLength(1)
  })

  // Bug caught: a co-located image got no srcset, so phones downloaded the full-size original.
  it.each([
    ['2000 px', 2000],
    ['400 px', 400],
  ])('reads a co-located %s PNG and sets its srcset only when a WebP copy is narrower', async (_name, width) => {
    const root = mkdtempSync(join(tmpdir(), 'ginko-content-'))
    mkdirSync(join(root, 'content/docs'), { recursive: true })
    writeFileSync(join(root, 'content/docs/kueche.png'), await sharp({ create: { width, height: 100, channels: 3, background: '#c33' } }).png().toBuffer())
    writeFileSync(join(root, 'content/docs/1.a.md'), md('title: A', '![Küche](./kueche.png)'))
    const r = await readContent(join(root, 'content'), join(root, 'public'), schema)
    expect(r.errors).toEqual([])
    const url = [...r.images.keys()][0]!
    const hash = url.slice('/_ginko/img/'.length, -'.png'.length)
    const srcset = width === 2000
      ? `/_ginko/img/${hash}-480.webp 480w, /_ginko/img/${hash}-960.webp 960w, /_ginko/img/${hash}-1600.webp 1600w, ${url} 2000w`
      : undefined
    expect(bodyJson(r)).toContain(srcset
      ? `{"src":"${url}","alt":"Küche","width":2000,"height":100,"srcset":"${srcset}","sizes":"100vw"}`
      : `{"src":"${url}","alt":"Küche","width":400,"height":100}`)
  })
})

describe('image variants', () => {
  const imageSchema = serializeSchema(defineSite({
    site: 'doku', name: 'Doku', url: 'https://doku.example', timeZone: 'Europe/Vienna',
    locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/' } },
    bricks: { docs: collection({ body: 'body', listing: { title: 'title' }, label: 'Doku', source: 'files', max: 50, order: 'manual', route: { de: '/doku/[slug]' }, fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), hero: f.image('Bild', { optional: true }), body: f.markdown('Text') } }) },
  }))
  const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#c33' } }).png().toBuffer()

  // Bug caught: srcset needs the copies on disk and on the image value; a missing file or a wider-than-image copy breaks the page.
  it.each([
    ['2000 px wide', 2000, [480, 960, 1600]],
    ['600 px wide', 600, [480]],
    ['480 px wide', 480, []],
  ])('makes WebP copies of a %s image narrower than itself', async (_name, width, widths) => {
    const root = mkdtempSync(join(tmpdir(), 'ginko-variants-'))
    mkdirSync(join(root, 'public/img'), { recursive: true })
    mkdirSync(join(root, 'content/docs'), { recursive: true })
    writeFileSync(join(root, 'public/img/a.png'), await png(width, 100))
    writeFileSync(join(root, 'content/docs/1.a.md'), md('title: A\nhero:\n  src: /img/a.png\n  alt: Rot'))
    const imageDir = join(root, 'out')
    const { bundles, imageFiles, errors } = await buildFileBundles({ contentDir: join(root, 'content'), publicDir: join(root, 'public'), schema: imageSchema, imageDir })
    expect(errors).toEqual([])
    const hero = (bundles.de!.bricks.docs as unknown as { items: { data: { hero: { variants?: { width: number; url: string }[] } } }[] }).items[0]!.data.hero
    expect(hero.variants?.map((v) => v.width)).toEqual(widths.length ? widths : undefined)
    for (const v of hero.variants ?? []) {
      expect(v.url).toMatch(new RegExp(`^/_ginko/img/[0-9a-f]{16}-${v.width}\\.webp$`))
      const meta = await sharp(join(imageDir, v.url.split('/').pop()!)).metadata()
      expect([meta.format, meta.width]).toEqual(['webp', v.width])
    }
    expect(imageFiles.size).toBe(widths.length)
  })

  it('makes no variants of an SVG', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ginko-variants-'))
    mkdirSync(join(root, 'public/img'), { recursive: true })
    mkdirSync(join(root, 'content/docs'), { recursive: true })
    writeFileSync(join(root, 'public/img/a.svg'), '<svg width="2000" height="1000"></svg>')
    writeFileSync(join(root, 'content/docs/1.a.md'), md('title: A\nhero:\n  src: /img/a.svg\n  alt: Rot'))
    const { bundles, imageFiles } = await buildFileBundles({ contentDir: join(root, 'content'), publicDir: join(root, 'public'), schema: imageSchema, imageDir: join(root, 'out') })
    expect(imageFiles.size).toBe(0)
    expect(JSON.stringify(bundles.de)).not.toContain('variants')
  })
})

describe('checks that never hide a broken entry', () => {
  const blog = serializeSchema(defineSite({
    site: 'blog', name: 'Blog', url: 'https://blog.example', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/', en: '/en' } },
    bricks: {
      authors: collection({ listing: { title: 'name' }, label: 'Authors', source: 'files', max: 5, order: 'manual', fields: { name: f.text('Name') } }),
      posts: collection({ listing: { title: 'title' }, label: 'Posts', source: 'files', max: 50, order: { field: 'date', dir: 'desc' }, fields: { title: f.text('Title'), date: f.date('Date'), author: f.ref('Author', { to: 'authors' }) } }),
      hours: single({
        label: 'Hours', source: 'files',
        fields: { exceptions: f.list('Exceptions', { itemLabel: 'Day', fields: { reason: f.text('Reason') }, max: 10, optional: true }) },
      }),
    },
  }))
  const readBlog = (files: Record<string, string>) => { const s = site(files); return readContent(s.content, s.public, blog, { drafts: false, now: new Date('2026-10-17T10:00:00Z') }) }
  const author = { 'content/authors/ann.yml': 'name: Ann' }

  // Wrong behaviour caught: a time with an offset or seconds (a second written form) is taken, or ignored so the entry
  // goes online at once.
  it('reports a $publishAt that is not a day or a day and time', async () => {
    const r = await readBlog({ ...author, 'content/posts/a.yml': "title: A\ndate: 2026-10-24\nauthor: authors/ann\n$publishAt: '2026-10-24T09:00:00+02:00'" })
    expect(r.errors).toMatchObject([{ file: 'posts/a.yml', path: '$publishAt', message: '“$publishAt” must be a day or a day and time in the site\'s time zone, such as 2026-12-01 or 2026-12-01T09:00 (no offset, no seconds).' }])
  })

  // Wrong behaviour caught: a planned post with a broken reference passes every check and fails at the later build that publishes it.
  it('checks a planned entry like an online one and leaves it out of the bundle', async () => {
    const r = await readBlog({ ...author, 'content/posts/a.yml': 'title: A\ndate: 2026-10-24\nauthor: authors/nobody\n$publishAt: 2026-10-24', 'content/posts/b.yml': 'title: B\ndate: 2026-10-24\nauthor: authors/ann\n$publishAt: 2026-10-24' })
    expect(r.errors.map((e) => [e.file, e.path])).toEqual([['posts/a.yml', 'author']])
    expect(r.entries.posts ?? []).toEqual([])
  })

  // Wrong behaviour caught: the duplicate was reported on one file only, often the old one, so the owner did not see the
  // file they had just added.
  it('names both files of an entry that exists twice', async () => {
    const r = await readBlog({ 'content/authors/1.ann.yml': 'name: Ann', 'content/authors/10.ann.yml': 'name: Ann' })
    expect(r.errors.map((e) => e.message)).toEqual(['Entry “authors/ann” is in two files: content/authors/1.ann.yml and content/authors/10.ann.yml. Keep one and delete or rename the other.'])
  })

  // Wrong behaviour caught: a file name the platform cannot keep as a name (capitals, an underscore) is read, and the
  // entry changes its name, and so every link by name, when the site moves its content to the platform.
  it('refuses a file name that is no entry name', async () => {
    const r = await readBlog({ 'content/authors/Ann_Smith.yml': 'name: Ann' })
    expect(r.errors).toMatchObject([{ file: 'authors/Ann_Smith.yml', message: 'The file name gives the entry name “Ann_Smith”. An entry name is 1 to 100 lower-case letters (a to z), digits and single hyphens between them, such as “summer-party”. Rename the file.' }])
  })

  // Wrong behaviour caught: rows are matched by position, so an extra main row shifts every translated reason by one.
  it('needs the same number of list rows in a translation, and lets it leave the list out', async () => {
    const rows = (n: number) => `exceptions:\n${Array.from({ length: n }, (_, i) => `  - reason: R${i}`).join('\n')}`
    const bad = await readBlog({ 'content/hours.yml': rows(3), 'content/hours.en.yml': rows(2) })
    expect(bad.errors.map((e) => [e.file, e.message])).toEqual([[
      'hours.en.yml',
      '“exceptions” has 2 rows here and 3 in content/hours.yml. Each row translates the row at the same place in the main file; write - {} for a row with nothing to translate.',
    ]])
    const empty = await readBlog({ 'content/hours.yml': rows(3), 'content/hours.en.yml': 'exceptions: []' })
    expect(empty.errors.map((e) => e.file)).toEqual(['hours.en.yml'])
    const none = await readBlog({ 'content/hours.yml': rows(3), 'content/hours.en.yml': '{}' })
    expect(none.errors).toEqual([])
  })
})

// What an owner who edits the files reads in `ginko check`: the key they typed, the row by place, the format to write.
describe('check messages for file owners', () => {
  const both = (de: string, en: string) => ({ de, en })
  const owners = serializeSchema(defineSite({
    site: 'studio', name: 'Studio', url: 'https://studio.example', timeZone: 'Europe/Vienna',
    locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/', en: '/en' } },
    bricks: {
      people: collection({ listing: { title: 'name' }, label: 'Personen', source: 'files', max: 20, order: 'manual', fields: { name: f.text('Name') } }),
      events: collection({
        listing: { title: 'title' },
        label: 'Termine', source: 'files', max: 20, order: 'manual',
        fields: {
          title: f.text('Titel'),
          price: f.money('Betrag', { optional: true }),
          date: f.date('Datum', { optional: true }),
          start: f.time('Beginn', { optional: true }),
          when: f.daterange('Wann', { optional: true }),
          until: f.date(both('Bis', 'Until'), { optional: true }),
          host: f.ref('Gastgeber', { to: 'people', optional: true }),
          hours: f.list('Zeiten', { itemLabel: 'Zeit', fields: { day: f.text('Tag'), closed: f.boolean('Geschlossen', { optional: true }) }, max: 10, optional: true }),
          photos: f.list('Fotos', { itemLabel: 'Foto', fields: { image: f.image('Bild', { optional: true }) }, max: 10, optional: true }),
        },
      }),
    },
  }))
  const fm = (front: string) => md(front, '')
  const people = { 'content/people/1.katrin-albers.md': fm('name: Katrin Albers') }

  it.each([
    ['money as a string', { 'content/events/1.a.md': fm('title: A\nprice: 65 EUR') }, ['content/events/1.a.md (price): “price” must be a number in EUR, like 65 or 12.50 (no currency sign, no thousands separator).']],
    ['a bad date', { 'content/events/1.a.md': fm('title: A\ndate: tomorrow') }, ['content/events/1.a.md (date): “date” is not a valid date: write it as YYYY-MM-DD, like 2026-10-24.']],
    ['a bad time', { 'content/events/1.a.md': fm('title: A\nstart: 9h') }, ['content/events/1.a.md (start): “start” is not a valid time: write it as HH:MM, like 09:30.']],
    ['a bad period', { 'content/events/1.a.md': fm('title: A\nwhen: 2026-11-14') }, ['content/events/1.a.md (when): “when” needs from and to: when: { from: 2026-11-14, to: 2026-11-14 } (the same date twice for one day).']],
    ['an unknown ref', { ...people, 'content/events/1.a.md': fm('title: A\nhost: people/2.tobias-brandt') }, ['content/events/1.a.md (host): There is no entry “people/2.tobias-brandt”. An id is the folder and the file name without number and language: content/people/1.katrin-albers.md is people/katrin-albers.']],
    ['a field error in row 3', { 'content/events/1.a.md': fm('title: A\nhours:\n  - day: Mo\n  - day: Tu\n  - day: We\n    closed: maybe') }, ['content/events/1.a.md (hours, row 3, closed): “closed” must be yes or no.']],
    ['a row converted before validation', { 'content/events/1.a.md': fm('title: A\nphotos:\n  - {}\n  - image: 5') }, ['content/events/1.a.md (photos, row 2, image): “image” needs src and alt.']],
    ['a main-language key in a translation', { 'content/events/1.a.md': fm('title: A'), 'content/events/1.a.en.md': fm('title: A\nuntil: 2026-12-01') }, ['content/events/1.a.en.md (until): “until” is set in the main-language file only.']],
    ['a colon in frontmatter', { 'content/events/1.a.md': fm('text: We are moving: from 1 December') }, ['content/events/1.a.md:2: Invalid YAML: bad indentation of a mapping entry. Put text with a colon in quotes: text: "We are moving: …"']],
    ['text that starts with *', { 'content/events/1.a.md': fm('title: A\ntext: *new*') }, ['content/events/1.a.md:3: Invalid YAML: aliases (*name) are not possible here. Write the value again, or put a text that starts with * in quotes.']],
  ])('%s', async (_, files, lines) => {
    const s = site(files)
    const r = await readContent(s.content, s.public, owners)
    expect(r.errors.map(errorLine)).toEqual(lines)
  })
})

// Wrong behaviour caught: deleting the allergen letters leaves `allergens: []`, which would publish "no allergens"
// for a dish nobody has checked. "None" has to be written as `none`.
describe('multi-choice values in files', () => {
  const dish = (options: string[], optional = false) => serializeSchema(defineSite({
    site: 'cafe', name: 'Café', url: 'https://cafe.example', timeZone: 'Europe/Vienna',
    locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
    bricks: {
      menu: collection({
        listing: { title: 'name' },
        label: 'Karte', source: 'files', max: 20, order: 'manual',
        fields: { name: f.text('Name'), allergens: f.choices('Allergene', { options: options.map((value) => ({ value, label: value })), optional }) },
      }),
    },
  }))
  it.each([
    ['none stores an empty list', ['A', 'G'], false, 'allergens: none', [], []],
    ['a list stays as written', ['A', 'G'], false, 'allergens: [A, G]', [], ['A', 'G']],
    ['an empty list on a required field is an error', ['A', 'G'], false, 'allergens: []', ['content/menu/1.a.md (allergens): “allergens” is empty: write the values, like [A, G], or none when there are none.'], undefined],
    ['an optional field keeps an empty list', ['A', 'G'], true, 'allergens: []', [], []],
    ['an option named none is that option', ['none', 'A'], false, 'allergens: [none]', [], ['none']],
    ['the word none is that option too', ['none', 'A'], false, 'allergens: none', [], ['none']],
  ])('%s', async (_, options, optional, line, lines, stored) => {
    const s = site({ 'content/menu/1.a.md': md(`name: A\n${line}`, '') })
    const r = await readContent(s.content, s.public, dish(options, optional))
    expect(r.errors.map(errorLine)).toEqual(lines)
    if (stored) expect(r.entries.menu![0]!.data.allergens).toEqual(stored)
  })
})
