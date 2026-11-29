// The models a platform stores for every template and demo site (`platformSchema`): what a first push sends.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { checkSchema, platformSchema, serializeSchema, type SiteInput } from '../../src/core/index.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const sites = ['templates', 'sites'].flatMap((dir) => readdirSync(join(root, dir)).filter((name) => !name.startsWith('_') && existsSync(join(root, dir, name, 'ginko.config.ts'))).map((name) => `${dir}/${name}`))
const configs = await Promise.all(sites.map(async (site) => [site, ((await import(join(root, site, 'ginko.config.ts'))) as { default: SiteInput }).default] as const))

describe('the platform model of every template and demo site', () => {
  // Wrong behaviour caught (review R1): a template whose roles name bricks that live in files is refused at its first
  // push, because the platform model leaves those bricks out and keeps the items that name them.
  it.each(configs)('%s', (_, config) => {
    expect(checkSchema(platformSchema(serializeSchema(config)), statusRules)).toEqual([])
  })

  // Wrong behaviour caught: the folder listing finds nothing and the table above passes empty.
  it('reads the sites whose roles name bricks in files', () => {
    expect(sites).toEqual(expect.arrayContaining(['templates/nonprofit', 'templates/restaurant', 'sites/restaurant']))
  })
})
