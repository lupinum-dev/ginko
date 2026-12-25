import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { addFeatures, NOTE, noteText, readNote, removeFeature, templateNote, updateFeature } from '../../src/cli/feature-commands.ts'
import { readFeatures } from '../../src/cli/features.ts'
import { loadConfig } from '../../src/cli/config.ts'

const repo = fileURLToPath(new URL('../../../../', import.meta.url))
const featuresSource = join(repo, 'templates/_features')
const features = readFeatures(featuresSource)
const skip = new Set(['node_modules', '.nuxt', '.output', '.data', '.env'])

/** A copy of templates/starter with the note create-ginko gives it (ui, site, pages), and the input of the commands. */
function starter(featuresDir = featuresSource) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-features-'))
  cpSync(join(repo, 'templates/starter'), root, { recursive: true, filter: (path) => !skip.has(path.split('/').at(-1)!) })
  // As create-ginko's build: a synced copy loses its "Synced from" line, so it is the feature's file byte for byte.
  for (const path of readdirSync(root, { recursive: true }).map((p) => join(root, String(p)))) {
    if (statSync(path).isFile() && /\.(?:ts|mjs|vue|css)$/.test(path)) writeFileSync(path, readFileSync(path, 'utf8').replace(/^((?:#!.*\n)?)(?:<!--|\/\/|\/\*) Synced from templates\/_features\/[^\n]*\n/, '$1'))
  }
  const locales = ['en', 'de']
  writeFileSync(join(root, NOTE), noteText(templateNote(features, featuresSource, ['ui', 'site', 'pages'], locales, '0.18.0')))
  const log: string[] = []
  const input = { root, configPath: join(root, 'ginko.config.ts'), locales, features: readFeatures(featuresDir), featuresDir, version: '0.18.0', log: (line: string) => log.push(line) }
  return { root, input, log, config: () => readFileSync(input.configPath, 'utf8') }
}

/** No feature brings a package of its own today; the menu gets one here. */
const pkgOfMenu = '@lupinum/ginko-components'
function starterWithPackage() {
  const site = starter()
  site.input.features.set('menu', { ...site.input.features.get('menu')!, dependencies: [pkgOfMenu] })
  return site
}

/** Every file of a folder with its bytes, for "nothing else changed". */
function tree(root: string): Record<string, string> {
  return Object.fromEntries(readdirSync(root, { recursive: true }).map(String).filter((path) => statSync(join(root, path)).isFile()).sort().map((path) => [path, readFileSync(join(root, path), 'utf8')]))
}

describe('ginko add', () => {
  // Wrong behaviour caught: add writes the files but not the config lines or the note, so the pages exist without a brick.
  it('adds events: its files in the site languages, its page and brick lines, and the note', () => {
    const { root, input, config } = starter()
    const result = addFeatures({ ...input, names: ['events'], dryRun: false })
    expect(result).toMatchObject({ features: ['events'] })
    expect(result.ok).toBeUndefined()
    expect(existsSync(join(root, 'app/pages/events/index.vue'))).toBe(true)
    expect(existsSync(join(root, 'i18n/events/de.json'))).toBe(true)
    expect(existsSync(join(root, 'i18n/events/fr.json'))).toBe(false)
    expect(config()).toContain("    events: { en: '/events', de: '/veranstaltungen' },")
    expect(config()).toContain('    events: events(),')
    expect(Object.keys(readNote(root))).toEqual(['events', 'pages', 'site', 'ui'])
  })

  // Wrong behaviour caught: a feature that needs another one is added without it, or its package is not in package.json.
  it('adds menu with the hours it needs, and the package of its manifest', () => {
    const { root, input, log } = starterWithPackage()
    const result = addFeatures({ ...input, names: ['menu'], dryRun: false })
    expect(result.features).toEqual(['hours', 'menu'])
    expect(log).toContain('hours 0.18.0 (menu needs it)')
    expect(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies[pkgOfMenu]).toBe('^0.18.0')
  })

  // Wrong behaviour caught: add sessions writes `people: people(),` with speaker pages in `entries`, so check and the
  // build refuse the site until the owner edits the line by hand.
  it('writes a needed brick in the form the feature needs it, and remove takes that line out again', () => {
    const { root, input, log, config } = starter()
    const before = tree(root)
    expect(addFeatures({ ...input, names: ['sessions'], dryRun: false }).features).toEqual(['events', 'people', 'sessions'])
    expect(config()).toContain('    people: people({ pages: true }),')
    expect(log).toContain('    in bricks: people: people({ pages: true }),')
    expect(log.filter((line) => line.startsWith('  - ')).join('\n')).not.toContain('people')
    // Ruling H: with sessions gone nothing shows a person's page, and ginko check refuses `pages: true` without an
    // entries line; remove names the exact change and exits 1.
    expect(removeFeature({ ...input, name: 'sessions', dryRun: false }).ok).toBe(false)
    expect(log).toContain('  - sessions: “people” keeps `pages: true`, but no page shows its entries any more, and ginko check refuses that. In ginko.config.ts change `people({ pages: true })` to `people()`.')
    for (const name of ['people', 'events']) removeFeature({ ...input, name, dryRun: false })
    expect(tree(root)).toEqual(before)
  })

  // Wrong behaviour caught: add sessions on a site with `people()` writes speaker pages the config cannot have, or
  // rewrites the owner's people line (pages for every person is a visible change the owner makes knowingly).
  it('refuses, writing nothing, when the config has a needed brick without the option, and takes it with the option', () => {
    const { root, input, log, config } = starter()
    addFeatures({ ...input, names: ['people'], dryRun: false })
    const before = tree(root)
    expect(addFeatures({ ...input, names: ['sessions'], dryRun: false })).toMatchObject({ features: [], ok: false })
    expect(log.slice(-2)).toEqual([
      'sessions needs a page for each person. In ginko.config.ts change `people()` to `people({ pages: true })`, then run `ginko add sessions` again.',
      'Nothing was written.',
    ])
    expect(tree(root)).toEqual(before)
    writeFileSync(input.configPath, config().replace('people: people(),', "people: people({ pages: true, label: { en: 'Speakers' } }),"))
    expect(addFeatures({ ...input, names: ['sessions'], dryRun: false }).features).toEqual(['events', 'sessions'])
  })

  // Wrong behaviour caught: a field `hours:` inside a brick counts as the brick `hours`, so add skips the brick line and
  // the hours pages have no brick (ruling A).
  it('writes a brick line when a brick of the config has a field of that name', () => {
    const { input, config } = starter()
    writeFileSync(input.configPath, config().replace('      fields: {\n', "      fields: {\n        hours: f.text({ en: 'Hours' }, { optional: true }),\n"))
    addFeatures({ ...input, names: ['hours'], dryRun: false })
    expect(config()).toContain('    hours: hours(),\n')
  })

  // Wrong behaviour caught: a config in another form is rewritten by guesswork, or the lines are lost.
  it('leaves a config it cannot read as is, prints the lines with their place and exits 1', () => {
    const { root, input, log, config } = starter()
    const own = config().replace('  bricks: {', '  bricks: ({').replace(/\n {2}\},?\n\}\)/, '\n  }),\n})')
    writeFileSync(input.configPath, own)
    const result = addFeatures({ ...input, names: ['events'], dryRun: false })
    expect(result.ok).toBe(false)
    expect(config()).toBe(own)
    expect(log).toContain('    in bricks: events: events(),')
    expect(readNote(root).events!.config).toContain('events: events(),')
  })

  // Wrong behaviour caught: add overwrites a file the site made itself.
  it('refuses when the site has its own file where a feature file goes, and writes nothing', () => {
    const { root, input, log } = starter()
    writeFileSync(join(root, 'app/composables/useEvents.ts'), '// mine\n')
    const before = tree(root)
    expect(addFeatures({ ...input, names: ['events'], dryRun: false })).toMatchObject({ refused: ['app/composables/useEvents.ts'], ok: false })
    expect(log.at(-1)).toBe('Nothing was written. Move or rename those files, then run ginko add again.')
    expect(tree(root)).toEqual(before)
  })
})

describe('ginko remove', () => {
  // Wrong behaviour caught: remove leaves lines, an import, a dependency or a note entry behind.
  it('after add gives the site back byte for byte', () => {
    const { root, input } = starter()
    const before = tree(root)
    addFeatures({ ...input, names: ['menu'], dryRun: false })
    expect(removeFeature({ ...input, name: 'menu', dryRun: false }).ok).toBeUndefined()
    expect(removeFeature({ ...input, name: 'hours', dryRun: false }).ok).toBeUndefined()
    expect(tree(root)).toEqual(before)
  })

  // Wrong behaviour caught: remove deletes a file the owner changed.
  // Wrong behaviour caught: remove deletes a file the owner changed, or calls the kept file a failure (it is theirs now).
  it('keeps a file that changed since add, and exits 0', () => {
    const { root, input } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(join(root, 'app/composables/useEvents.ts'), '// changed\n')
    const result = removeFeature({ ...input, name: 'events', dryRun: false })
    expect(result).toMatchObject({ kept: 1 })
    expect(result.ok).toBeUndefined()
    expect(readFileSync(join(root, 'app/composables/useEvents.ts'), 'utf8')).toBe('// changed\n')
    expect(existsSync(join(root, 'app/pages/events/index.vue'))).toBe(false)
  })

  // Wrong behaviour caught: a brick line the owner changed stays in the config and remove reports success.
  // Wrong behaviour caught: a page line that stays beside it is reported as the brick a second time.
  it('names a brick whose line changed since add, and exits 1', () => {
    const { input, log, config } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(input.configPath, config().replace('    events: events(),', "    events: extend(events(), { preview: 'events' }),"))
    expect(removeFeature({ ...input, name: 'events', dryRun: false })).toMatchObject({ configLeft: 1, ok: false })
    expect(log).toContain('  - events: ginko.config.ts still has the brick “events”: remove its lines by hand.')
  })

  it('names the block of a page line that stays beside the brick line', () => {
    const { input, log, config } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(input.configPath, config().replace('    events: events(),', "    events: extend(events(), { preview: 'events' }),").replace("    events: { en: '/events', de: '/veranstaltungen' },", "    events: { en: '/whats-on', de: '/veranstaltungen' },"))
    expect(removeFeature({ ...input, name: 'events', dryRun: false })).toMatchObject({ configLeft: 2, ok: false })
    expect(log.filter((line) => line.startsWith('  - '))).toEqual([
      '  - events: ginko.config.ts still has a line for “events” in pages: remove it by hand.',
      '  - events: ginko.config.ts still has the brick “events”: remove its lines by hand.',
    ])
  })

  // Wrong behaviour caught: removing hours leaves menu with a missing brick.
  it('refuses a feature another noted feature needs', () => {
    const { input } = starter()
    addFeatures({ ...input, names: ['menu'], dryRun: false })
    expect(() => removeFeature({ ...input, name: 'hours', dryRun: false })).toThrow('hours is needed by menu. Remove menu first: ginko remove menu.')
  })

  // Wrong behaviour caught: `pages: {` (the block) counts as a use of the imported `pages`, so the import of the deleted
  // app/bricks/pages.ts stays and the config no longer loads (ruling B).
  it('remove pages on the starter leaves a config that loads', async () => {
    const { root, input, config } = starter()
    // The template's packages; its tsconfig points into .nuxt, which only a Nuxt run makes.
    symlinkSync(join(repo, 'templates/starter/node_modules'), join(root, 'node_modules'))
    rmSync(join(root, 'tsconfig.json'))
    expect(removeFeature({ ...input, name: 'pages', dryRun: false }).ok).toBeUndefined()
    expect(config()).not.toContain('./app/bricks/pages.ts')
    await expect(loadConfig(input.configPath)).resolves.toBeDefined()
  })

  // Wrong behaviour caught: remove ui deletes tokens.css and DESIGN.md, which no `ginko add` can bring back (ruling C).
  it('refuses a feature that is part of the template, and writes nothing', () => {
    const { root, input } = starter()
    const before = tree(root)
    expect(() => removeFeature({ ...input, name: 'ui', dryRun: false })).toThrow('“ui” is part of the template, and ginko add could not bring it back, so remove does not take it out.')
    expect(tree(root)).toEqual(before)
  })

  // Wrong behaviour caught: remove takes out the first line that reads `pages,` anywhere, here a member of a multi-line
  // import, and leaves the brick line (ruling A). The import of the deleted file then stays: a blocking Left line.
  it('leaves an import member that reads like a noted line, and names the import of a deleted file', () => {
    const { input, log, config } = starter()
    writeFileSync(input.configPath, config().replace("import { pages } from './app/bricks/pages.ts'", "import {\n  pages,\n} from './app/bricks/pages.ts'"))
    expect(removeFeature({ ...input, name: 'pages', dryRun: false }).ok).toBe(false)
    expect(config()).toContain("import {\n  pages,\n} from './app/bricks/pages.ts'")
    expect(config()).not.toContain('    pages,\n')
    expect(log).toContain('  - pages: ginko.config.ts still imports ./app/bricks/pages.ts, which remove deleted: take out that import and the lines that use it.')
  })

  // Wrong behaviour caught: remove deletes a file that a file which stays still uses, exits 0, and the build then fails
  // (ruling J). One row per kind of use the templates have; uses among the files that go (the events pages and
  // useEvents.ts) are no hit, or the remove would refuse on its own files.
  it.each([
    ['a component by its tag', 'app/pages/index.vue', '<template><div><EventUpcoming :limit="2" /></div></template>\n', 'uses <EventUpcoming> (app/components/event/Upcoming.vue).'],
    ['a file by its import path', 'app/components/Mine.vue', "<script setup lang=\"ts\">\nimport { useEventBooking } from '~/composables/useEvents'\n</script>\n", 'uses ~/composables/useEvents (app/composables/useEvents.ts).'],
    ['an auto-imported composable by its name', 'app/pages/index.vue', '<script setup lang="ts">\nconst booking = useEventBooking()\n</script>\n', 'uses useEventBooking (app/composables/useEvents.ts).'],
  ])('refuses, writing nothing, while a file that stays uses %s', (_kind, file, text, use) => {
    const { root, input } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(join(root, file), text)
    const before = tree(root)
    const message = `events was not removed: ${file} ${use} Take it out there, then run ginko remove events again.`
    expect(() => removeFeature({ ...input, name: 'events', dryRun: true })).toThrow(message)
    expect(() => removeFeature({ ...input, name: 'events', dryRun: false })).toThrow(message)
    expect(tree(root)).toEqual(before)
  })

  // Wrong behaviour caught: a file that imports a name of the same spelling from another module counts as a use of the
  // auto-import, and remove refuses with no way past it.
  it('does not count a name the file imports itself from a module that stays', () => {
    const { root, input } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(join(root, 'app/pages/index.vue'), "<script setup lang=\"ts\">\nimport { useEventBooking } from '~/composables/booking'\nconst booking = useEventBooking()\n</script>\n")
    expect(removeFeature({ ...input, name: 'events', dryRun: false }).ok).toBeUndefined()
  })

  // Wrong behaviour caught: remove pages exits 0 while another brick's content links to a page entry, and ginko check
  // then refuses the link (the remove probe on nonprofit).
  it('refuses while content of another brick links to an entry of the brick it takes out', () => {
    const { root, input } = starter()
    const home = join(root, 'content/home.md')
    writeFileSync(home, `${readFileSync(home, 'utf8')}\n[About us]($pages.about)\n`)
    expect(() => removeFeature({ ...input, name: 'pages', dryRun: false })).toThrow('pages was not removed: content/home.md uses $pages.about (an entry of the brick “pages”, which remove takes out of ginko.config.ts). Take it out there, then run ginko remove pages again.')
  })

  // Wrong behaviour caught: the owner's changed BlockFaq stays (it is theirs) while the accordion it draws goes.
  it('refuses while a changed feature file that stays uses a file that would go', () => {
    const { root, input } = starter()
    addFeatures({ ...input, names: ['faq'], dryRun: false })
    const faq = join(root, 'app/components/block/Faq.vue')
    writeFileSync(faq, readFileSync(faq, 'utf8').replace('class="border-t"', 'class="border-t-2"'))
    expect(() => removeFeature({ ...input, name: 'faq', dryRun: false })).toThrow(/^faq was not removed:\n {2}app\/components\/block\/Faq\.vue, which you changed, so it stays, uses <Accordion> \(app\/components\/ui\/accordion\/Accordion\.vue\)\.\n/)
  })

  const pkgOf = (root: string) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }

  // Wrong behaviour caught: remove takes out the package while the owner keeps a changed menu file that imports it (ruling D).
  it('keeps the package add wrote while a changed file of the feature stays, with a Left line', () => {
    const { root, input, log } = starterWithPackage()
    addFeatures({ ...input, names: ['menu'], dryRun: false })
    writeFileSync(join(root, 'app/components/menu/Diet.vue'), '<template>mine</template>\n')
    expect(removeFeature({ ...input, name: 'menu', dryRun: false }).ok).toBeUndefined()
    expect(pkgOf(root).dependencies[pkgOfMenu]).toBe('^0.18.0')
    expect(log).toContain(`  - menu: kept ${pkgOfMenu} in package.json, because app/components/menu/Diet.vue stayed and may use it. Remove it when nothing does.`)
  })

  // Wrong behaviour caught: remove takes out a package the site had before add (ruling D).
  it('keeps a package that add did not write', () => {
    const { root, input } = starterWithPackage()
    const pkg = pkgOf(root)
    writeFileSync(join(root, 'package.json'), `${JSON.stringify({ ...pkg, dependencies: { ...pkg.dependencies, [pkgOfMenu]: '^0.17.0' } }, null, 2)}\n`)
    addFeatures({ ...input, names: ['menu'], dryRun: false })
    expect(readNote(root).menu!.dependencies).toBeUndefined()
    removeFeature({ ...input, name: 'menu', dryRun: false })
    expect(pkgOf(root).dependencies[pkgOfMenu]).toBe('^0.17.0')
  })
})

describe('the note and the config file', () => {
  // Wrong behaviour caught: a note entry `../x` makes remove delete a file outside the site; `files: null` crashes later.
  it.each([
    [{ files: { '../x': 'abc' } }, 'ginko.features.json: the feature “events” has the entry “../x” in “files”, which is not a path inside the site (absolute, or with a .. part).'],
    [{ files: { '/etc/x': 'abc' } }, 'ginko.features.json: the feature “events” has the entry “/etc/x” in “files”, which is not a path inside the site (absolute, or with a .. part).'],
    [{ files: null }, 'ginko.features.json: the feature “events” has “files” that is not an object of paths and hashes.'],
  ])('refuses a note with %j', (entry, message) => {
    const { root, input } = starter()
    writeFileSync(join(root, NOTE), JSON.stringify({ events: { version: '0.18.0', config: [], ...entry } }))
    expect(() => removeFeature({ ...input, name: 'events', dryRun: false })).toThrow(message)
  })

  // Wrong behaviour caught: a --dry-run deletes or writes a file.
  it('--dry-run of add and remove, and update without --merged, leave every file as it was', () => {
    const { root, input } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    const before = tree(root)
    addFeatures({ ...input, names: ['menu'], dryRun: true })
    removeFeature({ ...input, name: 'events', dryRun: true })
    removeFeature({ ...input, name: 'pages', dryRun: true })
    updateFeature({ ...input, name: 'events', merged: false })
    expect(tree(root)).toEqual(before)
  })

  // Wrong behaviour caught: add writes LF lines into a CRLF config, which leaves it with mixed line ends (ruling G).
  it('add, remove and update --merged leave a config with Windows line ends alone and write nothing', () => {
    const { root, input, config } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(input.configPath, config().replace(/\n/g, '\r\n'))
    const before = tree(root)
    const reason = 'ginko.config.ts was not changed, because it has Windows line ends (CRLF); save it with LF line ends.'
    expect(() => addFeatures({ ...input, names: ['hours'], dryRun: false })).toThrow(reason)
    expect(() => removeFeature({ ...input, name: 'events', dryRun: false })).toThrow(reason)
    expect(() => updateFeature({ ...input, name: 'events', merged: true })).toThrow(reason)
    expect(tree(root)).toEqual(before)
  })
})

// Wrong behaviour caught: right after `ginko add menu` every command fails with Node's module error and no next step.
it('a config that imports a dependency not installed yet says to install it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ginko-features-'))
  writeFileSync(join(root, 'package.json'), `${JSON.stringify({ dependencies: { '@lupinum/ginko-preset-nowhere': '^0.18.0' } })}\n`)
  writeFileSync(join(root, 'pnpm-lock.yaml'), '')
  writeFileSync(join(root, 'ginko.config.ts'), "import { menu } from '@lupinum/ginko-preset-nowhere'\nexport default menu\n")
  await expect(loadConfig(join(root, 'ginko.config.ts'))).rejects.toThrow('ginko.config.ts imports “@lupinum/ginko-preset-nowhere”, which is not installed. Run pnpm install.')
})

describe('ginko update', () => {
  /** A site with events added from a copy of the features, and that copy to change as a newer release would. */
  function added() {
    const dir = mkdtempSync(join(tmpdir(), 'ginko-features-src-'))
    cpSync(featuresSource, dir, { recursive: true })
    const site = starter(dir)
    addFeatures({ ...site.input, names: ['events'], dryRun: false })
    const file = 'app/composables/useEvents.ts'
    const release = (text: string) => writeFileSync(join(dir, 'events', file), text)
    return { ...site, file, release }
  }

  it('says nothing to do when the feature did not change', () => {
    const { input } = added()
    expect(updateFeature({ ...input, name: 'events', merged: false })).toMatchObject({ changed: 0, nothingToDo: true })
  })

  // Wrong behaviour caught: a feature change the owner never touched is reported as a conflict, or not at all.
  it('shows the change of a file only the feature changed', () => {
    const { root, input, log, file, release } = added()
    release(`${readFileSync(join(root, file), 'utf8')}// new\n`)
    expect(updateFeature({ ...input, name: 'events', merged: false })).toMatchObject({ changed: 1, nothingToDo: false })
    expect(log).toContain(`  ${file}: the feature changed it, you did not. The change (- your file, + the feature's):`)
    expect(log).toContain('    + // new')
  })

  // Wrong behaviour caught: the owner's change is shown as "you did not change it", inviting a blind overwrite.
  it('says when both the feature and the owner changed a file', () => {
    const { root, input, log, file, release } = added()
    release('// release\n')
    writeFileSync(join(root, file), '// mine\n')
    expect(updateFeature({ ...input, name: 'events', merged: false })).toMatchObject({ changed: 1, changedByBoth: 1 })
    expect(log.some((line) => line.startsWith(`  ${file}: the feature changed it, and so did you.`))).toBe(true)
  })

  // Wrong behaviour caught: after merging by hand, update keeps reporting the same change because the site differs.
  it('after --merged says nothing to do, also while the site file differs from the feature', () => {
    const { root, input, file, release } = added()
    release('// release\n')
    writeFileSync(join(root, file), '// merged my way\n')
    updateFeature({ ...input, name: 'events', merged: true })
    expect(updateFeature({ ...input, name: 'events', merged: false })).toMatchObject({ nothingToDo: true })
  })

  // Wrong behaviour caught: --merged keeps the old config lines in the note, so remove leaves the line the owner pasted
  // from the new release and exits 1 (ruling E).
  it('--merged notes the pasted config line, and remove then takes it out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ginko-features-src-'))
    cpSync(featuresSource, dir, { recursive: true })
    const { input, config } = starter(dir)
    addFeatures({ ...input, names: ['events'], dryRun: false })
    const manifest = join(dir, 'events/feature.json')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"events": "events()"', '"events": "events({ days: 7 })"'))
    writeFileSync(input.configPath, config().replace('    events: events(),', '    events: events({ days: 7 }),'))
    const released = { ...input, features: readFeatures(dir), version: '0.19.0' }
    updateFeature({ ...released, name: 'events', merged: true })
    expect(removeFeature({ ...released, name: 'events', dryRun: false }).ok).toBeUndefined()
    expect(config()).not.toContain('events({ days: 7 })')
  })
})
