import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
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
  const locales = ['en', 'de']
  writeFileSync(join(root, NOTE), noteText(templateNote(features, featuresSource, ['ui', 'site', 'pages'], locales, '0.18.0')))
  const log: string[] = []
  const input = { root, configPath: join(root, 'ginko.config.ts'), locales, features: readFeatures(featuresDir), featuresDir, version: '0.18.0', log: (line: string) => log.push(line) }
  return { root, input, log, config: () => readFileSync(input.configPath, 'utf8') }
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
  it('adds menu with the hours it needs, and the preset package', () => {
    const { root, input, log } = starter()
    const result = addFeatures({ ...input, names: ['menu'], dryRun: false })
    expect(result.features).toEqual(['hours', 'menu'])
    expect(log).toContain('hours 0.18.0 (menu needs it)')
    expect(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies['@lupinum/ginko-preset-gastro']).toBe('^0.18.0')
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
    for (const name of ['sessions', 'people', 'events']) removeFeature({ ...input, name, dryRun: false })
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
  it('names a brick whose line changed since add, and exits 1', () => {
    const { input, log, config } = starter()
    addFeatures({ ...input, names: ['events'], dryRun: false })
    writeFileSync(input.configPath, config().replace('    events: events(),', "    events: extend(events(), { preview: 'events' }),"))
    expect(removeFeature({ ...input, name: 'events', dryRun: false })).toMatchObject({ configLeft: 1, ok: false })
    expect(log).toContain('  - events: ginko.config.ts still has the brick “events”: remove its lines by hand.')
  })

  // Wrong behaviour caught: removing hours leaves menu with a missing brick.
  it('refuses a feature another noted feature needs', () => {
    const { input } = starter()
    addFeatures({ ...input, names: ['menu'], dryRun: false })
    expect(() => removeFeature({ ...input, name: 'hours', dryRun: false })).toThrow('hours is needed by menu. Remove menu first: ginko remove menu.')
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
})
