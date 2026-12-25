import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli/index.ts'
import type { CliDeps } from '../../src/cli/run.ts'
import { CHECK_CODES } from '../../src/cli/codes.ts'
import { DISCOVERY_PATH } from '../../src/cli/platform.ts'
import { collection, defineSite, f, MIGRATIONS_GONE, RETIRED_GONE, serializeSchema, single } from '../../src/core/index.ts'

// One file brick (docs/<name>.md) with a route, and a home page that a link can point to.
const config = defineSite({
  site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna',
  locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
  bricks: {
    docs: collection({ body: 'body', untranslated: 'hide',
      listing: { title: 'title' },
      label: 'Doku', source: 'files', max: 50, order: 'manual',
      route: { de: '/doku/[slug]' },
      fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), body: f.markdown('Text') },
    }),
  },
})

// A platform brick: `ginko check` compares it with production unless --offline.
const news = collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'News', max: 10, order: 'manual', fields: { title: f.text('Titel') } })

/** A site folder: ginko.config.ts (a plain module, so the test needs no imports), content/ and public/. */
function siteWith(markdown: string, site: object = config, front = '') {
  const root = mkdtempSync(join(tmpdir(), 'ginko-check-'))
  const files: Record<string, string> = {
    'ginko.config.ts': `export default ${JSON.stringify(site)}\n`,
    'content/docs/einstieg.md':`---\ntitle: Einstieg\n${front}---\n\n${markdown}\n`,
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return join(root, 'ginko.config.ts')
}

const NO_MARKS = 'Note: No page marks its content with v-ginko: the Studio\'s website view will have nothing to click.'

/** The exit code and the report on stderr, without the closing line of a failed check. */
async function runCheck(configPath: string, argv: string[] = [], fetch: CliDeps['fetch'] = async () => { throw new Error('no platform call expected') }) {
  const lines: string[] = []
  const stdout: string[] = []
  const code = await main(['check', '--config', configPath, ...argv], {
    env: {}, // a site of file bricks only needs no platform
    git: async () => '',
    stdout: (text) => stdout.push(text),
    log: (line) => lines.push(line),
    fetch,
  })
  const result = JSON.parse(stdout.join('')) as { ok: boolean }
  return { code, lines: result.ok ? lines : lines.slice(0, -1), result }
}

describe('ginko check and links in content files', () => {
  it('reports a broken route link and exits 1', async () => {
    const { code, lines } = await runCheck(siteWith('Siehe [Nichts]($page.nope).'))
    expect(lines.filter((l) => l.startsWith('content/'))).toEqual([expect.stringContaining('content/docs/einstieg')])
    expect(lines.find((l) => l.startsWith('content/'))).toContain('$page.nope')
    expect(code).toBe(1)
  })

  // Wrong behaviour caught: an update raised only some Ginko packages, and the site runs two copies of ginko-i18n unnoticed.
  it('warns about Ginko packages of different versions and names the command', async () => {
    const path = siteWith('Siehe [Start]($page.home).')
    const root = dirname(path)
    const install = (versions: Record<string, string>) => {
      for (const [name, version] of Object.entries(versions)) {
        mkdirSync(join(root, 'node_modules', name), { recursive: true })
        writeFileSync(join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }))
      }
    }
    writeFileSync(join(root, 'pnpm-lock.yaml'), '')
    writeFileSync(join(root, 'package.json'), JSON.stringify({
      dependencies: { '@lupinum/ginko': '^0.16.9', '@lupinum/ginko-i18n': '^0.16.1', '@lupinum/nuxt-photo': '^1.0.0' },
      devDependencies: { '@lupinum/ginko-content': '^0.16.9' },
    }))
    install({ '@lupinum/ginko': '0.16.10', '@lupinum/ginko-i18n': '0.16.9', '@lupinum/ginko-content': '0.16.10', '@lupinum/nuxt-photo': '1.0.0' })
    const mixed = await runCheck(path)
    expect(mixed.lines[0]).toBe('Warning: The Ginko packages of this site have different versions: @lupinum/ginko 0.16.10, @lupinum/ginko-i18n 0.16.9, @lupinum/ginko-content 0.16.10. Run pnpm add @lupinum/ginko-i18n@0.16.10')
    expect(mixed).toMatchObject({ code: 0, result: { problems: [{ code: 'check.packageVersions', severity: 'warning' }] } })
    install({ '@lupinum/ginko-i18n': '0.16.10' })
    expect((await runCheck(path)).lines).toEqual(['OK: schema and links are fine.'])
  })

  // Wrong behaviour caught: the command goes back from a release to its beta, or names npm inside a pnpm monorepo.
  it('names the release over its beta, and the package manager of the monorepo', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ginko-mono-'))
    const site = join(root, 'apps/site')
    mkdirSync(join(site, 'content/docs'), { recursive: true })
    writeFileSync(join(root, 'pnpm-lock.yaml'), '')
    writeFileSync(join(site, 'ginko.config.ts'), `export default ${JSON.stringify(config)}\n`)
    writeFileSync(join(site, 'package.json'), JSON.stringify({ dependencies: { '@lupinum/ginko': 'catalog:', '@lupinum/ginko-i18n': 'workspace:*' } }))
    // One package is hoisted to the root, one lies in the site.
    for (const [dir, name, version] of [[root, '@lupinum/ginko', '0.20.0'], [site, '@lupinum/ginko-i18n', '0.20.0-beta.1']] as const) {
      mkdirSync(join(dir, 'node_modules', name), { recursive: true })
      writeFileSync(join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }))
    }
    expect((await runCheck(join(site, 'ginko.config.ts'))).lines[0]).toContain('Run pnpm add @lupinum/ginko-i18n@0.20.0')
  })

  // Wrong behaviour caught: `ginko check` says OK while every page's og:image is a 404.
  it('reports a seo.image that is missing from public/ and exits 1', async () => {
    const site = { ...config, seo: { image: '/og.png' } }
    const path = siteWith('Siehe [Start]($page.home).', site)
    const missing = await runCheck(path)
    expect(missing.lines).toEqual([expect.stringContaining('seo.image "/og.png" is missing')])
    expect(missing.lines[0]).toContain('public/og.png')
    expect(missing.code).toBe(1)
    mkdirSync(join(dirname(path), 'public'))
    writeFileSync(join(dirname(path), 'public/og.png'), '')
    expect(await runCheck(path)).toMatchObject({ code: 0, lines: ['OK: schema and links are fine.'] })
    // An absolute URL is not looked up in public/.
    expect((await runCheck(siteWith('Siehe [Start]($page.home).', { ...config, seo: { image: 'https://cdn.example/og.png' } }))).code).toBe(0)
  })

  // Wrong behaviour caught: a French site silently gets no public holidays in its opening hours.
  it.each([
    [{ country: 'FR' }, true],
    [{ country: 'FR', calendar: 'none' }, false],
    [{ country: 'AT' }, false],
  ])('warns about a country without a holiday calendar: %o', async (over, warns) => {
    const { code, lines } = await runCheck(siteWith('Siehe [Start]($page.home).', { ...config, ...over }))
    expect(code).toBe(0)
    expect(lines.some((l) => l.startsWith('Warning: Ginko has no public-holiday calendar for country “FR”'))).toBe(warns)
  })

  it('prints only the OK line for a clean site and exits 0', async () => {
    const { code, lines, result } = await runCheck(siteWith('Siehe [Start]($page.home).'))
    expect(lines).toEqual(['OK: schema and links are fine.'])
    expect(result).toEqual({ ok: true, compared: false, problems: [] })
    expect(code).toBe(0)
  })

  // Wrong behaviour caught: a site from a template that uses a feature without one of its bricks (portfolio's gallery,
  // `withoutBricks`) fails check on day one, because check asks for every brick of the feature, not the noted ones.
  it('asks only for the bricks the note has a line for', async () => {
    const path = siteWith('Siehe [Start]($page.home).')
    writeFileSync(join(dirname(path), 'ginko.features.json'), `${JSON.stringify({ events: { version: '0.18.0', files: {}, config: [] } })}\n`)
    expect(await runCheck(path)).toMatchObject({ code: 0, result: { ok: true, problems: [] } })
  })

  // Wrong behaviour caught: a pull request from a fork has no GINKO_KEY, and check fails before it checks anything.
  it('--offline checks a site with platform bricks without the platform and says it skipped the comparison', async () => {
    const path = siteWith('Siehe [Start]($page.home).', { ...config, bricks: { ...config.bricks, news } })
    expect((await runCheck(path)).result).toMatchObject({ ok: false, error: { code: 'USAGE' } })
    const offline = await runCheck(path, ['--offline'])
    expect(offline.lines).toEqual([NO_MARKS, 'OK: schema and links are fine.', 'Skipped the comparison with production (--offline).'])
    expect(offline.result).toEqual({ ok: true, compared: false, problems: [
      { code: 'check.noMarks', severity: 'note', message: NO_MARKS.replace('Note: ', '') },
      { code: 'check.comparisonSkipped', severity: 'note', message: 'Skipped the comparison with production (--offline).' },
    ] })
    expect(offline.code).toBe(0)
  })

  // Wrong behaviour caught: a typo such as `redirect` instead of `redirects` passes and does nothing.
  it('reports an unknown key of the site config and exits 1', async () => {
    const { code, lines } = await runCheck(siteWith('Text.', { ...config, redirect: [] }))
    expect(lines.slice(0, 2)).toEqual(['ginko.config.ts is invalid:', expect.stringContaining('Unknown key “redirect”')])
    // The keys as the site file writes them, not the stored ones (`site`, `platform`), which defineSite refuses.
    expect(lines[1]).toContain('Known keys: name, url, timeZone,')
    expect(lines[1]).toContain('entries, studio')
    expect(code).toBe(1)
  })

  // Wrong behaviour caught: a site file that still states retired or migrations passes and its model changes do nothing.
  it.each([
    ['retired', { retired: { 'docs.title': { drop: true } } }, RETIRED_GONE],
    ['migrations', { migrations: {} }, MIGRATIONS_GONE],
  ])('refuses %s in the site file with the sentence that names the way now', async (_, extra, sentence) => {
    const { code, lines } = await runCheck(siteWith('Text.', { ...config, ...extra }))
    expect(lines.slice(0, 2)).toEqual(['ginko.config.ts is invalid:', `  ✗ ${sentence}`])
    expect(code).toBe(1)
  })

  // Wrong behaviour caught: --offline (a pull request from a fork) never reads migrations/, so a file whose form is
  // wrong passes the check and fails only at the release.
  it.each([
    ['a key of the old form', { '2026-12-01-old.ts': "export default { brick: 'docs', fills: 'title' }\n" }, ['migrations/ is invalid:', '  ✗ migrations/2026-12-01-old.ts: unknown key “brick”. Known keys: rename, remove, fill, keepOld.', '  ✗ migrations/2026-12-01-old.ts: unknown key “fills”. Known keys: rename, remove, fill, keepOld.']],
    ['a file name without a day', { 'remove-note.ts': "export default { remove: ['docs.note'] }\n" }, ['ginko.config.ts is invalid:', '  ✗ Migration “remove-note”: the file name must look like “2026-11-30-rename-headline.ts”.']],
  ])('reads migrations/ beside the site file, also offline: %s', async (_, files, expected) => {
    const path = siteWith('Text.')
    mkdirSync(join(dirname(path), 'migrations'))
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dirname(path), 'migrations', name), text)
    // A declaration file beside them is not a migration.
    writeFileSync(join(dirname(path), 'migrations', 'types.d.ts'), 'export {}\n')
    const { code, lines, result } = await runCheck(path, ['--offline'])
    const said = [...lines, ...('error' in result ? (result.error as { message: string }).message.split('\n') : [])]
    expect(said.filter((l) => expected.includes(l))).toEqual(expected)
    expect(said.filter((l) => l.includes('types.d.ts'))).toEqual([])
    expect(code).toBe(1)
    // Each problem is also a record of the JSON line, with a code the list names.
    const records = (result as { problems?: { code: string; message: string }[] }).problems ?? []
    expect(records.map((r) => r.message)).toEqual(expected.filter((l) => l.startsWith('  ✗ ')).map((l) => l.slice(4).replace(/^migrations\/[^:]+: /, '')))
    expect(records.filter((r) => !CHECK_CODES.includes(r.code))).toEqual([])
  })

  // Wrong behaviour caught: with a platform brick and no GINKO_PLATFORM, check stopped at the missing variable (exit 2)
  // and never showed the config problems.
  it('reports an invalid config before it needs the platform and exits 1', async () => {
    // Pages are keyed by name, not by locale: the Nuxt build rejects this config.
    const { code, lines } = await runCheck(siteWith('Text.', { ...config, bricks: { ...config.bricks, news }, pages: { de: ['/'] } }))
    expect(lines[0]).toBe('ginko.config.ts is invalid:')
    expect(lines[1]).toContain('pages.de')
    expect(code).toBe(1)
  })

  // Wrong behaviour caught: with a platform brick, a missing GINKO_PLATFORM (exit 2) replaced a broken link (exit 1).
  it('keeps exit 1 for a broken link when the platform comparison fails', async () => {
    const { code, lines, result } = await runCheck(siteWith('Siehe [Nichts]($page.nope).', { ...config, bricks: { ...config.bricks, news } }))
    expect(lines).toEqual([
      NO_MARKS,
      expect.stringContaining('$page.nope'),
      'Skipped the comparison with production: The environment variable GINKO_PLATFORM is missing.',
    ])
    expect(result).toMatchObject({ ok: false, error: { code: 'INVALID' } })
    expect(code).toBe(1)
  })

  // Wrong behaviour caught: a button target in a file (a `format: 'link'` text) names a missing page, and only a visitor finds out.
  it('reports a broken link text and an unknown path of a file and exits 1', async () => {
    const withButton = { ...config, bricks: { docs: { ...config.bricks.docs, fields: { ...config.bricks.docs.fields, button: f.text('Knopf', { format: 'link', optional: true }) } } } }
    const broken = await runCheck(siteWith('Text.', withButton, 'button: $page.nope\n'))
    expect(broken.lines.filter((l) => l.startsWith('content/'))).toEqual([expect.stringContaining('$page.nope')])
    expect(broken.code).toBe(1)
    expect((await runCheck(siteWith('Text.', withButton, 'button: $page.home\n'))).code).toBe(0)
    const unknown = await runCheck(siteWith('Text.', withButton, 'button: /nirgends\n'))
    expect(unknown.lines.filter((l) => l.startsWith('content/'))).toEqual([expect.stringContaining('/nirgends')])
    expect(unknown.code).toBe(1)
  })

  // Wrong behaviour caught: the external-link check ignored the CLI's fetch and sent real requests from tests.
  it('checks external links through the CLI fetch', async () => {
    const urls: string[] = []
    const path = siteWith('Siehe [Linde](https://linde.example/about).', { ...config, linkCheck: { external: 'error' } })
    const { code } = await runCheck(path, [], async (url) => { urls.push(url); return new Response(null, { status: 200 }) })
    expect(urls).toEqual(['https://linde.example/about'])
    expect(code).toBe(0)
  })

  // Wrong behaviour caught: a schema allows entries larger than the platform accepts, and nobody hears of it until a Save fails.
  // A file brick never reaches the platform, so the same maxima there get no warning.
  it('warns when a platform brick\'s maxima can pass the entry limit', async () => {
    const legal = single({ body: 'body', label: 'Rechtliches', fields: { body: f.markdown('Text', { max: 300_000 }) } })
    const docs = collection({ body: 'body', untranslated: 'hide',
      listing: { title: 'title' },
      label: 'Doku', source: 'files', max: 50, order: 'manual', route: { de: '/doku/[slug]', en: '/docs/[slug]' },
      fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), body: f.markdown('Text', { max: 300_000 }) },
    })
    const site = { ...config, locales: ['de', 'en'], bricks: { docs, legal } }
    const { lines, result } = await runCheck(siteWith('Text.', site), ['--offline'])
    expect(lines.filter((line) => line.startsWith('Warning:'))).toEqual(['Warning: brick “legal” can hold about 586 KiB per entry (largest: body 300,000 × 2 languages); the entry limit is 480 KiB. Lower a max so a full entry fits.'])
    expect(result.ok).toBe(true)
  })

  // Wrong behaviour caught: a change whose day has come stays in the file and silently hides every later edit of its
  // field, or the author does not learn that a change ahead needs a build on its day.
  it('warns for a dated change whose day has come and notes one still ahead, and exits 0', async () => {
    const menu = collection({ listing: { title: 'title' }, label: 'Karte', source: 'files', max: 50, order: 'manual', fields: { title: f.text('Titel'), price: f.money('Preis') } })
    const path = siteWith('Text.', { ...config, bricks: { ...config.bricks, menu } })
    mkdirSync(join(dirname(path), 'content/menu'))
    writeFileSync(join(dirname(path), 'content/menu/suppe.yml'), 'title: Suppe\nprice: 9\n$changes:\n  - from: 2020-01-01\n    set: { price: 9.5 }\n  - from: 2099-01-01\n    set: { price: 12 }\n')
    const { code, lines } = await runCheck(path)
    expect(lines.filter((l) => /^(Warning|Note): content\/menu/.test(l))).toEqual([
      'Warning: content/menu/suppe.yml ($changes.0.set.price): The day of this change (2020-01-01) has come: write 9.5 into “price” and remove the change. While it stays, it wins over the field.',
      'Note: content/menu/suppe.yml ($changes.1): A change from 2099-01-01 is still to come: a page shows the fields its brick names in timeline.public on that day without a build; other fields change with the first build on or after it. A host\'s HTML cache can hold the old page until it is rebuilt or revalidated.',
    ])
    expect(code).toBe(0)
  })

  // Bug caught: the content package knows the line of a CSV row, but `ginko check` printed only the file and field.
  it('prints the line of a data file error', async () => {
    const menu = collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'Karte', source: 'files', max: 50, order: 'manual', fields: { title: f.text('Titel'), price: f.number('Preis', { min: 0, max: 100, step: 0.1 }) } })
    const path = siteWith('Text.', { ...config, bricks: { ...config.bricks, menu } })
    mkdirSync(join(dirname(path), 'content/menu'))
    writeFileSync(join(dirname(path), 'content/menu/preise.csv'), 'slug,title,price\nkaffee,Kaffee,"3,5"\n')
    const { code, lines } = await runCheck(path)
    expect(lines).toContainEqual(expect.stringMatching(/^content\/menu\/preise\.csv:2 \(price\): Column “price”/))
    expect(code).toBe(1)
  })
})

// Wrong behaviour caught: a site with Studio bricks ships without a single mark and nobody learns why the website view
// outlines nothing, or the note turns into a failure, or it nags a site of file bricks or a site that marks its pages.
describe('ginko check notes a site without marks', () => {
  it.each([
    ['Studio bricks, no mark under app/', { news }, '<template><h1>Start</h1></template>', true],
    ['Studio bricks, a mark in a component', { news }, '<template><li v-ginko="item">x</li></template>', false],
    ['file bricks only', {}, '<template><h1>Start</h1></template>', false],
  ])('%s', async (_name, bricks, vue, noted) => {
    const path = siteWith('Siehe [Start]($page.home).', { ...config, bricks: { ...config.bricks, ...bricks } })
    mkdirSync(join(dirname(path), 'app/components/list'), { recursive: true })
    writeFileSync(join(dirname(path), 'app/components/list/Item.vue'), vue)
    const { code, lines } = await runCheck(path, ['--offline'])
    expect([code, lines.includes(NO_MARKS)]).toEqual([0, noted])
  })
})

// Wrong behaviour caught: the line for people names the entry (`content/docs/einstieg`), which is no file they can open.
it('names the file and the field of a broken link', async () => {
  const { lines } = await runCheck(siteWith('Siehe [Nichts](/nirgends).'))
  expect(lines).toContain('content/docs/einstieg.md (body): Path /nirgends matches no entry, no page and no file in public/.')
})

// Wrong behaviour caught: a tool that reads the JSON line gets a problem without its kind or place (the id
// `content/docs/einstieg` instead of the file, a path glued into the text, an absolute config path, a guessed line).
describe('ginko check records', () => {
  const KEY = `ginko_linde_${'a'.repeat(32)}`
  const URL = 'https://platform.example'
  /** The release state of a production whose news brick still has a `teaser` field this config removed. */
  const production = () => {
    const before = { ...config, bricks: { news: collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'News', max: 10, order: 'manual', fields: { title: f.text('Titel'), teaser: f.text('Teaser', { optional: true }) } }) } }
    return { site: 'linde', schema: serializeSchema(before as never), schemaRev: 1, contentRev: 1, migrations: [], entries: [] }
  }
  const platformFetch: CliDeps['fetch'] = async (url) => String(url).endsWith(DISCOVERY_PATH) ? Response.json({ backend: URL }) : Response.json(production())
  const docsWith = (markdown: string, front = '') => siteWith(markdown, config, front)
  /** The docs body as a page text, where components (the fact component too) are allowed. */
  const pageDocs = { ...config, bricks: { docs: { ...config.bricks.docs, fields: { ...config.bricks.docs.fields, body: f.markdown('Text', { profile: 'page' }) } } } }
  const cases: [string, () => string, Record<string, unknown>[], { env?: Record<string, string>; fetch?: CliDeps['fetch'] }?][] = [
    ['model: a config checkSite refuses', () => siteWith('Text.', { ...config, seo: { noindex: ['nope'] } }), [{ code: 'model.unknownName', severity: 'error', file: 'ginko.config.ts', path: 'seo.noindex' }]],
    ['model: a config defineSite refuses while it loads', () => {
      const path = siteWith('Text.')
      writeFileSync(path, `throw Object.assign(new Error('ginko.config.ts:\\n- entries: “nope” names no brick.'), { ginkoProblems: [{ code: 'model.unknownName', message: 'entries: “nope” names no brick.' }] })\n`)
      return path
    }, [{ code: 'model.unknownName', severity: 'error', file: 'ginko.config.ts', path: 'entries' }]],
    ['content reader: a key no field has', () => docsWith('Text.', '$nope: 1\n'), [{ code: 'content.unknownDollarKey', severity: 'error', file: 'content/docs/einstieg.md', line: 3, path: '$nope' }]],
    ['entry validation: a front-matter field', () => docsWith('Text.', 'slug: Nicht gültig\n'), [{ code: 'issues.badSlug', severity: 'error', file: 'content/docs/einstieg.md', line: 3, path: 'slug.de' }]],
    ['links: a path that names nothing', () => docsWith('Siehe [Nichts](/nirgends).'), [{ code: 'links.pathUnknown', severity: 'error', file: 'content/docs/einstieg.md', path: 'body' }]],
    // The English file translates only the title: its link in the body is the German file's.
    ['links: a link in a field the translation takes from the main file', () => {
      const path = siteWith('Siehe [Nichts](/nirgends).', { ...config, locales: ['de', 'en'], bricks: { docs: { ...config.bricks.docs, untranslated: 'fallback', route: { de: '/doku/[slug]', en: '/docs/[slug]' } } } })
      writeFileSync(join(dirname(path), 'content/docs/einstieg.en.md'), '---\ntitle: Start\n---\n')
      return path
    }, [
      { code: 'links.pathUnknown', severity: 'error', file: 'content/docs/einstieg.md', path: 'body' },
      { code: 'links.pathUnknown', severity: 'error', file: 'content/docs/einstieg.md', path: 'body' },
    ]],
    ['texts: a Markdown problem with its line', () => docsWith('Erste Zeile.\n\n::note\nOhne Ende.'), [
      { code: 'markdown.componentNotClosed', severity: 'error', file: 'content/docs/einstieg.md', line: 7, path: 'body.de' },
      { code: 'markdown.tagNotInProfile', severity: 'error', file: 'content/docs/einstieg.md', path: 'body.de' },
    ]],
    ['entry validation: a choice value the field does not allow', () => siteWith('Text.', { ...config, bricks: { docs: { ...config.bricks.docs, fields: { ...config.bricks.docs.fields, kind: f.choice('Art', { options: [{ value: 'guide', label: 'Anleitung' }, { value: 'note', label: 'Notiz' }] }) } } } }, 'kind: rezept\n'), [
      { code: 'issues.badChoice', severity: 'error', file: 'content/docs/einstieg.md', line: 3, path: 'kind', message: '“kind” cannot be “rezept”. Allowed: guide, note.' },
    ]],
    // 22 tags: the message names the wrong values in quotes and the first 20 allowed ones.
    ['entry validation: choices the field does not allow', () => siteWith('Text.', { ...config, bricks: { docs: { ...config.bricks.docs, fields: { ...config.bricks.docs.fields, tags: f.choices('Tags', { options: Array.from({ length: 22 }, (_, i) => ({ value: `t${i + 1}`, label: `T${i + 1}` })) }) } } } }, 'tags: [t1, x, y]\n'), [
      { code: 'issues.badChoices', severity: 'error', file: 'content/docs/einstieg.md', line: 3, path: 'tags', message: '“tags” cannot hold “x”, “y”. Allowed: t1, t2, t3, t4, t5, t6, t7, t8, t9, t10, t11, t12, t13, t14, t15, t16, t17, t18, t19, t20, ….' },
    ]],
    ['texts: a fact the site does not have', () => {
      const path = siteWith('Ruf an: :fact{name="info.fax"}', { ...pageDocs, facts: ['info.phone'], bricks: { ...pageDocs.bricks, info: single({ label: 'Info', source: 'files', fields: { phone: f.text('Telefon') } }) } })
      writeFileSync(join(dirname(path), 'content/info.yml'), 'phone: 01 234 56\n')
      return path
    }, [{ code: 'markdown.factUnknown', severity: 'error', file: 'content/docs/einstieg.md', path: 'body.de', message: '“body”: There is no fact “info.fax”. This site has: info.phone. They are set under facts in ginko.config.ts.' }]],
    ['texts: a fact in a site without facts', () => siteWith('Ruf an: :fact{name="info.phone"}', pageDocs), [
      { code: 'markdown.noFacts', severity: 'error', file: 'content/docs/einstieg.md', path: 'body.de', message: '“body”: There is no fact “info.phone”: this site has no facts. Add it under facts in ginko.config.ts.' },
    ]],
    ['content reader: a Markdown image missing in public/', () => docsWith('![Küche](/bilder/kueche.jpg)'), [{ code: 'content.imageMissing', severity: 'error', file: 'content/docs/einstieg.md', message: 'Image “/bilder/kueche.jpg” is missing (looked for public/bilder/kueche.jpg).' }]],
    ['local extra: seo.image missing in public/', () => siteWith('Text.', { ...config, seo: { image: '/og.png' } }), [{ code: 'check.seoImageMissing', severity: 'error', file: 'ginko.config.ts', path: 'seo.image' }]],
    // Wrong behaviour caught: `ginko add` could not write the config, the owner never pasted the lines, and check is silent.
    ['local extra: a noted feature without its brick', () => {
      const path = siteWith('Text.')
      writeFileSync(join(dirname(path), 'ginko.features.json'), `${JSON.stringify({ events: { version: '0.18.0', files: {}, config: ['events: events(),'] } })}\n`)
      return path
    }, [{ code: 'check.featureNotInConfig', severity: 'error', file: 'ginko.config.ts', path: 'bricks.events' }]],
    ['diff against production: a removed field', () => siteWith('Text.', { ...config, bricks: { ...config.bricks, news } }), [{ code: 'diff.fieldRemoved', severity: 'error', path: 'news.teaser' }], { env: { GINKO_PLATFORM: URL, GINKO_KEY: KEY }, fetch: platformFetch }],
  ]
  it.each(cases)('%s', async (_, setup, expected, platform) => {
    const lines: string[] = []
    const stdout: string[] = []
    const code = await main(['check', '--config', setup()], { env: platform?.env ?? {}, git: async () => '', stdout: (t) => stdout.push(t), log: (l) => lines.push(l), fetch: platform?.fetch ?? (async () => { throw new Error('no platform call expected') }) })
    const result = JSON.parse(stdout.join('')) as { ok: boolean; problems: { code: string; severity: string; file?: string; line?: number; path?: string; message: string }[] }
    // Only the keys a record has: a left-out file or line must stay left out. The message where a row names it.
    const errors = result.problems.filter((p) => p.severity === 'error').map(({ code, severity, file, line, path, message }, i) => JSON.parse(JSON.stringify({ code, severity, file, line, path, message: 'message' in (expected[i] ?? {}) ? message : undefined })))
    expect([code, result.ok, errors]).toEqual([1, false, expected])
    // Every record's code, warnings and notes too, is one the code list names.
    expect(result.problems.filter((p) => !CHECK_CODES.includes(p.code))).toEqual([])
  })
})
