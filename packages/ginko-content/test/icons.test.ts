// Icon names on a file site: checked against `@iconify-json/lucide` and drawn from the bundle when the site has the set
// installed; without it, only the form is checked and a note says how to get the rest.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collection, defineSite, f, serializeSchema } from '@lupinum/ginko/internal'
import { buildFileBundles } from '../src/index.ts'

const schema = serializeSchema(defineSite({
  site: 'beispiel', name: 'Beispiel', url: 'https://beispiel.example', timeZone: 'Europe/Vienna',
  locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
  bricks: {
    services: collection({ label: 'Leistungen', source: 'files', listing: { title: 'title' }, order: { field: 'title', dir: 'asc' }, fields: { title: f.text('Titel'), icon: f.text('Symbol', { format: 'icon', optional: true }) } }),
  },
}))

// A folder whose dependencies include the set (the docs layer), standing in for a site that installed it.
const WITH_SET = fileURLToPath(new URL('../../ginko-docs', import.meta.url))

function site(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ginko-icons-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return { root, contentDir: join(root, 'content'), publicDir: join(root, 'public') }
}
const files = { 'content/services/a.yml': 'title: Beratung\nicon: lucide:leaf\n', 'content/services/b.yml': 'title: Pflege\nicon: gibt-es-nicht\n' }

describe('icon names on a file site', () => {
  // Wrong behaviour caught: a typo in a name passes `ginko check` and the page draws nothing; the bundle lacks the drawing.
  it('with the set installed: refuses an unknown name and carries the drawings', async () => {
    const s = site(files)
    const { bundles, errors } = await buildFileBundles({ ...s, rootDir: WITH_SET, schema })
    expect(errors).toEqual([expect.objectContaining({ file: 'services/b.yml', path: 'icon' })])
    expect(Object.keys(bundles.de!.icons ?? {})).toEqual(['leaf'])
  })

  // Wrong behaviour caught: a site without the set fails its build on every icon name, or learns nothing about the missing check.
  it('without the set: checks the form only, and says so once', async () => {
    const s = site(files)
    const { bundles, errors, notes } = await buildFileBundles({ ...s, schema })
    expect(errors).toEqual([])
    expect(notes.filter((n) => n.message.includes('@iconify-json/lucide'))).toEqual([expect.objectContaining({ file: 'services/' })])
    expect(Object.hasOwn(bundles.de!, 'icons')).toBe(false)
  })
})
