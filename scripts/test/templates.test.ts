import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { demoReset, type Result, sync, syncCheck, test as testTemplate, withUnrun } from '../templates.ts'
import { studioJob } from '../templates/e2e/studio.ts'
import { studioSpecDirs } from '../templates/platform.ts'

const work = mkdtempSync(join(tmpdir(), 'templates-script-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))
let n = 0

const TODAY = '2026-10-15'
/** A feature manifest with these files and nothing else, in the shape `readManifest` checks. */
const manifest = (files: string[], bricks: Record<string, string> = {}) => JSON.stringify({ summary: 'A feature.', needs: [], files, imports: {}, bricks, pages: {}, entries: {}, feeds: {}, keys: [], dependencies: [], leftForYou: [] })
/** A small repository: the fixed group at 0.4.0, a feature with a component, and one template that uses it. */
function repo(change: (files: Record<string, string>) => void = () => {}) {
  const files: Record<string, string> = {
    '.changeset/config.json': JSON.stringify({ fixed: [['@lupinum/ginko', 'create-ginko']] }),
    'packages/ginko/package.json': JSON.stringify({ name: '@lupinum/ginko', version: '0.4.0' }),
    'packages/create-ginko/package.json': JSON.stringify({ name: 'create-ginko', version: '0.4.0' }),
    'templates/_features/site/feature.json': manifest(['app/components/SiteHeader.vue', 'app/lib/utils.ts', 'app/assets/css/base.css', 'content/legal/1.privacy.md']),
    'templates/_features/site/app/components/SiteHeader.vue': '<template><header /></template>\n',
    'templates/_features/site/app/lib/utils.ts': 'export const cn = () => \'\'\n',
    'templates/_features/site/app/assets/css/base.css': ':root { color: black; }\n',
    'templates/_features/site/content/legal/1.privacy.md': '---\ntitle: Privacy\n---\n',
    'templates/demo/package.json': JSON.stringify({ name: 'demo', dependencies: { '@lupinum/ginko': '^0.4.0', nuxt: '^4.6.1' }, ginko: { sampleAnchor: TODAY, features: ['site'] } }),
    // A config without imports: the check needs only its bricks.
    'templates/demo/ginko.config.ts': "export default { locales: ['en'], bricks: { events: { showUntil: { field: 'when' }, fields: { when: { type: 'daterange' } } } } }\n",
    'templates/demo/content/events/1.fair.md': '---\nwhen:\n  from: 2027-03-01\n  to: 2027-03-02\n---\n',
  }
  change(files)
  const root = join(work, String(n++))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

describe('templates sync', () => {
  it('copies the feature files, with a source comment in code files only, and sets the next minor range', async () => {
    const root = repo()
    expect((await sync(root, '0.5.0')).sort()).toEqual([
      'templates/demo/app/assets/css/base.css', 'templates/demo/app/components/SiteHeader.vue', 'templates/demo/app/lib/utils.ts',
      'templates/demo/content/legal/1.privacy.md', 'templates/demo/package.json',
    ])
    const read = (path: string) => readFileSync(join(root, 'templates/demo', path), 'utf8')
    expect(read('app/components/SiteHeader.vue')).toBe('<!-- Synced from templates/_features/site/app/components/SiteHeader.vue by `pnpm templates sync`. Edit the source, not this copy. -->\n<template><header /></template>\n')
    expect(read('app/lib/utils.ts')).toMatch(/^\/\/ Synced from templates\/_features\/site\/app\/lib\/utils\.ts /)
    expect(read('app/assets/css/base.css')).toMatch(/^\/\* Synced from .* \*\/\n:root/)
    // Content carries no comment: the manifest knows where it came from.
    expect(read('content/legal/1.privacy.md')).toBe('---\ntitle: Privacy\n---\n')
    expect(JSON.parse(read('package.json')).dependencies).toEqual({ '@lupinum/ginko': '^0.5.0', nuxt: '^4.6.1' })
    expect(await sync(root, '0.5.0')).toEqual([])
  })

  it('deletes a synced copy whose source left feature.json, and keeps the template\'s own files', async () => {
    const root = repo()
    await sync(root, null)
    writeFileSync(join(root, 'templates/demo/app/components/Own.vue'), '<template><p /></template>\n')
    writeFileSync(join(root, 'templates/_features/site/feature.json'), manifest(['app/lib/utils.ts', 'app/assets/css/base.css', 'content/legal/1.privacy.md']))
    expect(await sync(root, null)).toEqual(['templates/demo/app/components/SiteHeader.vue (deleted)'])
    expect(existsSync(join(root, 'templates/demo/app/components/SiteHeader.vue'))).toBe(false)
    expect(existsSync(join(root, 'templates/demo/app/components/Own.vue'))).toBe(true)
  })

  it('copies feature content and texts only in the template\'s languages, and the check agrees', async () => {
    // Wrong behaviour caught: a template without French gets content/legal/1.privacy.fr.md or i18n/site/fr.json, files
    // in a language the site does not have, or the check asks for them.
    const root = repo((files) => {
      files['templates/_features/site/feature.json'] = manifest([
        'content/legal/1.privacy.md', 'content/legal/1.privacy.de.md', 'content/legal/1.privacy.fr.md', 'i18n/site/en.json', 'i18n/site/fr.json',
      ])
      files['templates/_features/site/content/legal/1.privacy.de.md'] = '---\ntitle: Datenschutz\n---\n'
      files['templates/_features/site/content/legal/1.privacy.fr.md'] = '---\ntitle: Confidentialité\n---\n'
      files['templates/_features/site/i18n/site/en.json'] = '{ "close": "Close" }\n'
      files['templates/_features/site/i18n/site/fr.json'] = '{ "close": "Fermer" }\n'
      files['templates/demo/ginko.config.ts'] = files['templates/demo/ginko.config.ts']!.replace("locales: ['en']", "locales: ['en', 'de']")
    })
    expect((await sync(root, null)).sort()).toEqual([
      'templates/demo/content/legal/1.privacy.de.md', 'templates/demo/content/legal/1.privacy.md', 'templates/demo/i18n/site/en.json',
    ])
    expect(existsSync(join(root, 'templates/demo/content/legal/1.privacy.fr.md'))).toBe(false)
    expect(existsSync(join(root, 'templates/demo/i18n/site/fr.json'))).toBe(false)
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([])
  })
})

describe('templates sync --check', () => {
  const synced = async () => {
    const root = repo()
    await sync(root, null)
    return root
  }

  it('passes right after sync', async () => {
    expect(await syncCheck(await synced(), { next: null, today: TODAY })).toEqual([])
  })

  // Wrong behaviour caught: on the "Version packages" pull request (every changeset consumed, the packages bumped)
  // `changeset status` exits 1, and the check failed all ten template gates instead of answering "no next version".
  it('needs no changeset status when no changeset is left', async () => {
    expect(await syncCheck(await synced(), { today: TODAY })).toEqual([])
  })

  // Wrong behaviour caught: each of these reaches a user who copies the template, and the check lets it through.
  it.each([
    ['a synced file edited in the template', (root: string) => writeFileSync(join(root, 'templates/demo/app/lib/utils.ts'), 'export const cn = 1\n'), 'demo: app/lib/utils.ts differs from its source'],
    ['a synced file deleted', (root: string) => rmSync(join(root, 'templates/demo/app/components/SiteHeader.vue')), 'demo: app/components/SiteHeader.vue is missing'],
    ['a range older than the current version', (root: string) => {
      const path = join(root, 'templates/demo/package.json')
      writeFileSync(path, readFileSync(path, 'utf8').replace('^0.4.0', '^0.3.0'))
    }, 'demo: @lupinum/ginko is "^0.3.0"; expected ^0.4.0 or ^0.5.0'],
    ['a synced copy whose source left feature.json', (root: string) => {
      writeFileSync(join(root, 'templates/_features/site/feature.json'), manifest(['app/lib/utils.ts', 'app/assets/css/base.css', 'content/legal/1.privacy.md']))
    }, 'demo: app/components/SiteHeader.vue is a synced copy, but no feature\'s feature.json lists it any more'],
    // `ginko add` writes a feature's bricks; a template that has the feature without them would teach the opposite.
    ['a brick of a feature missing in the config', (root: string) => {
      writeFileSync(join(root, 'templates/_features/site/feature.json'), manifest(['app/components/SiteHeader.vue', 'app/lib/utils.ts', 'app/assets/css/base.css', 'content/legal/1.privacy.md'], { notices: 'notices()' }))
    }, 'demo: the feature "site" brings the brick "notices", which ginko.config.ts does not have'],
    ['a share card colour that is not the accent', (root: string) => {
      mkdirSync(join(root, 'templates/demo/app/assets/css'), { recursive: true })
      writeFileSync(join(root, 'templates/demo/app/assets/css/main.css'), ':root {\n  --brand: #c2410c;\n}\n.dark {\n  --brand: #fdba74;\n}\n')
    }, 'demo: seo.color in ginko.config.ts is not set; set it to #c2410c'],
    ['a Latin line that ends in punctuation in an Arabic text', (root: string) => {
      mkdirSync(join(root, 'templates/demo/content/pages'), { recursive: true })
      // The second line is isolated (U+2068 … U+2069) and passes; the first would show as ".River Commons e.V".
      writeFileSync(join(root, 'templates/demo/content/pages/1.donate.ar.md'), '---\ntitle: "تبرّعوا"\n---\n\nRiver Commons e.V.\\\n\u2068River Commons e.V.\u2069\\\nIBAN: DE00 0000\n')
    }, 'demo: content/pages/1.donate.ar.md:5: "River Commons e.V." ends in punctuation'],
    ['the email of content/site.md written out in a page text', (root: string) => {
      mkdirSync(join(root, 'templates/demo/content/pages'), { recursive: true })
      writeFileSync(join(root, 'templates/demo/content/site.md'), '---\nemail: hello@example.com\nphone: \'+43 1 000 00 00\'\n---\n')
      writeFileSync(join(root, 'templates/demo/content/pages/1.contact.md'), '---\ntitle: Contact\n---\n\nWrite to [us](mailto:hello@example.com).\n')
    }, 'demo: content/pages/1.contact.md: "hello@example.com" is the value of content/site.md'],
    ['a lockfile in the template', (root: string) => writeFileSync(join(root, 'templates/demo/package-lock.json'), '{}'), 'demo: package-lock.json must not be committed'],
    ['sample dates less than 90 days ahead', (root: string) => {
      const path = join(root, 'templates/demo/content/events/1.fair.md')
      writeFileSync(path, readFileSync(path, 'utf8').replace('2027-03-02', '2026-12-01').replace('2027-03-01', '2026-11-30'))
    }, 'demo: the last sample date (2026-12-01) is 47 days ahead of 2026-10-15; it must be at least 90 days ahead'],
  ])('fails on %s', async (_name, breakIt, problem) => {
    const root = await synced()
    breakIt(root)
    const problems = await syncCheck(root, { next: null, today: TODAY })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(problem)
  })

  // Wrong behaviour caught: a new template gets the ui feature but never loads its lint rule, so unknown classes stay silent.
  it('fails when a ui template does not load the unknown-class lint', async () => {
    const root = repo((files) => {
      files['templates/_features/ui/feature.json'] = manifest(['eslint.tailwind.mjs'])
      files['templates/_features/ui/eslint.tailwind.mjs'] = 'export const tailwindClassesConfig = {}\n'
      files['templates/demo/package.json'] = JSON.stringify({ name: 'demo', dependencies: { '@lupinum/ginko': '^0.4.0' }, ginko: { sampleAnchor: TODAY, features: ['site', 'ui'] } })
      files['templates/demo/eslint.config.mjs'] = 'export default []\n'
    })
    await sync(root, null)
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([expect.stringContaining('demo: eslint.config.mjs must pass tailwindClassesConfig')])
    // The name only in a comment, or imported but never passed on, does not load the rule.
    for (const config of ["// tailwindClassesConfig\nexport default []\n", "import { tailwindClassesConfig } from './eslint.tailwind.mjs'\nexport default []\n", 'export default [tailwindClassesConfig]\n']) {
      writeFileSync(join(root, 'templates/demo/eslint.config.mjs'), config)
      expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([expect.stringContaining('demo: eslint.config.mjs must pass tailwindClassesConfig')])
    }
    writeFileSync(join(root, 'templates/demo/eslint.config.mjs'), "import { tailwindClassesConfig } from './eslint.tailwind.mjs'\nexport default [tailwindClassesConfig]\n")
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([])
  })

  // Wrong behaviour caught: a bare ignore entry such as 'dark' is an unanchored regex and silently allows `dark:bg-red-500`.
  it('keeps every ignore entry of the unknown-class lint anchored', async () => {
    // Read as text: the file imports the lint plugin, which only the templates install.
    const source = readFileSync(join(process.cwd(), 'templates/_features/ui/eslint.tailwind.mjs'), 'utf8')
    const list = /const allowedClasses = \[([\s\S]*?)\n\]/.exec(source)?.[1] ?? ''
    const ignore = [...list.replace(/\/\/.*$/gm, '').matchAll(/'([^']*)'/g)].map((m) => m[1]!)
    expect(ignore.length).toBeGreaterThan(0)
    for (const entry of ignore) expect(entry).toMatch(/^\^[a-z-]+\$$/)
  })

  // Wrong behaviour caught: an aliased pattern builds on a developer's machine and hangs the production build (two cores) for 45 minutes.
  it('fails on an import.meta.glob pattern with an alias, and accepts a relative one', async () => {
    const lookup = (pattern: string) => `<script setup lang="ts">\nconst Top = Object.values(import.meta.glob<Component>('${pattern}', { eager: true, import: 'default' }))[0]\n</script>\n`
    const root = repo((files) => { files['templates/demo/app/pages/index.vue'] = lookup('~/components/Top.vue') })
    await sync(root, null)
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([expect.stringContaining('demo: app/pages/index.vue: import.meta.glob has a pattern with an alias')])
    writeFileSync(join(root, 'templates/demo/app/pages/index.vue'), lookup('../components/Top.vue'))
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([])
  })

  it('accepts the next minor range while the release is pending', async () => {
    const root = repo()
    await sync(root, '0.5.0')
    expect(await syncCheck(root, { next: '0.5.0', today: TODAY })).toEqual([])
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([])
  })

  // Wrong behaviour caught: the "Version packages" pull request of a patch release (0.4.0 → 0.4.1) failed every
  // template gate, because the check wanted `^0.4.1` there, a range it refuses on main while the changeset is pending.
  it('keeps the range of the release line through a patch release', async () => {
    const root = await synced()
    expect(await syncCheck(root, { next: '0.4.1', today: TODAY })).toEqual([])
    for (const name of ['ginko', 'create-ginko']) {
      const path = join(root, 'packages', name, 'package.json')
      writeFileSync(path, readFileSync(path, 'utf8').replace('0.4.0', '0.4.1'))
    }
    expect(await syncCheck(root, { next: null, today: TODAY })).toEqual([])
    expect(await sync(root, null)).toEqual([])
  })
})

describe('test --only', () => {
  // Wrong behaviour caught: `--only 4 --mode single` or `--only 3` after a failed setup prints "0 passed, 0 failed"
  // and exits 0, though the requested gate never ran.
  const setupFailed: Result = { gate: 1, mode: 'both', check: 'create-ginko build + pack', ok: false }
  const gate3: Result = { gate: 3, mode: 'multi', check: 'e2e', ok: true }
  it.each([
    { gates: [4], modes: ['single'] as const, results: [], failed: ['gate 4 did not run: needs multi mode'] },
    { gates: [3], modes: ['single', 'multi'] as const, results: [setupFailed], failed: [undefined, 'gate 3 did not run: a setup step it needs failed'] },
    { gates: [3], modes: ['multi'] as const, results: [gate3], failed: [] },
  ])('gates $gates in $modes', ({ gates, modes, results, failed }) => {
    expect(withUnrun(results, gates, [...modes]).filter((r) => !r.ok).map((r) => r.detail)).toEqual(failed)
  })
})

describe('test', () => {
  // Wrong behaviour caught: an error outside a gate's steps (here: the template's package.json cannot be read) ends
  // the script with a stack trace and no summary, or the gates count as skipped instead of failed.
  it('turns an error of the run into a failed result with its reason', async () => {
    const results = withUnrun(await testTemplate('no-such-template', [1, 3], ['multi']), [1, 3], ['multi'])
    expect(results.map((r) => [r.gate, r.ok, r.check])).toEqual([[0, false, 'run'], [1, false, 'did not run'], [3, false, 'did not run']])
    expect(results[0]!.detail).toContain('templates/no-such-template/package.json')
  })
})

describe('test --platform', () => {
  // Wrong behaviour caught: gate 7 runs the Studio specs of a feature the template does not sync (a failing job it
  // does not have), or skips the template's own folder (templates/_studio/<name>, not a feature folder of the same name), or counts a folder without a spec as a proven job.
  it('picks the Studio specs of the synced features and of the template itself', () => {
    const root = repo((files) => {
      files['templates/_features/site/e2e/studio/notice.spec.ts'] = ''
      files['templates/_features/pages/e2e/studio/page.spec.ts'] = ''
      files['templates/_features/menu/e2e/studio/dish.spec.ts'] = ''
      files['templates/_features/hours/e2e/studio/README.md'] = ''
      files['templates/_studio/demo/own.spec.ts'] = ''
      files['templates/_features/demo/e2e/studio/other.spec.ts'] = ''
    })
    expect(studioSpecDirs(root, 'demo', ['site', 'pages', 'hours'])).toEqual([
      'templates/_features/site/e2e/studio', 'templates/_features/pages/e2e/studio', 'templates/_studio/demo',
    ])
  })

  // Wrong behaviour caught: a template without the names for a shared job runs the spec on `undefined` (a page or label
  // that does not exist) and fails with an error about the page, not about the missing jobs.json entry.
  it('names the missing entry when a template does not say what its content is called', () => {
    const all = { notice: { brick: 'notice', textField: '^Text' }, page: { brick: 'pages', title: 'About' } }
    expect(studioJob(all, 'notice', ['brick', 'textField'])).toEqual({ brick: 'notice', textField: '^Text' })
    expect(() => studioJob(all, 'page', ['brick', 'title', 'path', 'bodyField'])).toThrow('"page": { "path", "bodyField" }')
    expect(() => studioJob(all, 'menu', ['brick'])).toThrow('"menu": { "brick" }')
  })
})

describe('demo-reset --from', () => {
  // Wrong behaviour caught: a site checkout outside templates/ cannot be reset (the path was tied to templates/<name>),
  // its sample dates stay old although it has a sampleAnchor, the dates are moved in the checkout itself instead of the
  // work copy, or --dry-run still imports.
  it('exports a site checkout with its dates moved in a copy, and a dry run stops before the import', async () => {
    const site = join(work, 'own-site')
    const event = join(site, 'content/events/1.fair.md')
    const original = '---\nwhen:\n  from: 2027-03-01\n  to: 2027-03-02\n---\n'
    mkdirSync(dirname(event), { recursive: true })
    writeFileSync(event, original)
    writeFileSync(join(site, 'ginko.config.ts'), "export default { site: 'own', locales: ['en'], bricks: { events: { kind: 'collection', showUntil: { field: 'when' }, fields: { when: { type: 'daterange' } } } } }\n")
    // Two weeks before today: the dates move by 14 days.
    const anchor = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)
    writeFileSync(join(site, 'package.json'), JSON.stringify({ name: 'own-site', ginko: { sampleAnchor: anchor } }))
    const calls: string[][] = []
    let exported = ''
    const run = async (_command: string, args: string[]) => {
      calls.push(args)
      if (args.includes('files-export')) {
        const config = args[args.indexOf('--config') + 1]!
        exported = readFileSync(join(dirname(config), 'content/events/1.fair.md'), 'utf8')
        const dir = args.at(-1)!
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'export.json'), JSON.stringify({ entries: [{}], files: [] }))
      }
      return ''
    }
    expect(await demoReset([site], { dryRun: true, run, root: work })).toEqual([])
    expect(exported).toContain('from: 2027-03-15')
    expect(readFileSync(event, 'utf8')).toBe(original)
    expect(calls.some((args) => args.includes('ops:import'))).toBe(false)
  })
})

// Wrong behaviour caught: a template or a feature's feature.json brings back a local copy of code that now lives in
// @lupinum/ginko or @lupinum/ginko-i18n, so new sites carry two versions of the same rule again.
describe('templates', () => {
  const templates = join(import.meta.dirname, '../../templates')
  const folders = [...readdirSync(templates).filter((name) => !name.startsWith('_')), ...readdirSync(join(templates, '_features')).map((name) => `_features/${name}`)]
    .filter((folder) => statSync(join(templates, folder)).isDirectory())
  const listed = (folder: string): string[] => (existsSync(join(templates, folder, 'feature.json')) ? (JSON.parse(readFileSync(join(templates, folder, 'feature.json'), 'utf8')) as { files: string[] }).files : [])
  // `modules/` held the page paths, the feature texts and the feed prerendering; all three are Ginko's now.
  it.each(['site-url.ts', 'app/routes.ts', 'app/utils/telHref.ts', 'modules', 'server/plugins/font-preload.ts'])('carry no %s', (path) => {
    expect(folders.filter((folder) => existsSync(join(templates, folder, path)) || listed(folder).some((file) => file === path || file.startsWith(`${path}/`)))).toEqual([])
  })
  // A feed is a `feeds` line in ginko.config.ts, served by @lupinum/ginko.
  it('carry no server/middleware/*-feed.ts', () => {
    const middleware = (folder: string) => (existsSync(join(templates, folder, 'server/middleware')) ? readdirSync(join(templates, folder, 'server/middleware')).map((name) => `server/middleware/${name}`) : [])
    expect(folders.filter((folder) => [...middleware(folder), ...listed(folder)].some((file) => /^server\/middleware\/[^/]+-feed\.ts$/.test(file)))).toEqual([])
  })
})
