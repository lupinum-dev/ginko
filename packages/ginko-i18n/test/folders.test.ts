import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { withAppFolders } from '../src/folders.ts'

const root = mkdtempSync(join(tmpdir(), 'ginko-i18n-folders-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

// Wrong behaviour caught: an upgraded site that still has its own copy of modules/feature-messages.ts registers
// i18n/site twice, so the folder is read, watched and listed in the manifest twice; or the site's own
// i18n/<code>.json is read as a namespace.
it('reads each folder under i18n/ once, also when a local module registered it already', () => {
  mkdirSync(join(root, 'i18n/site'), { recursive: true })
  mkdirSync(join(root, 'i18n/menu'))
  writeFileSync(join(root, 'i18n/en.json'), '{}')
  const library = { namespace: 'ginko', dir: '/lib/i18n' }
  const localCopy = { namespace: 'site', dir: join(root, 'i18n', 'site/') }
  expect(withAppFolders(root, [library, localCopy]).map(s => s.namespace).sort()).toEqual(['ginko', 'menu', 'site'])
})
