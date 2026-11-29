// The models a platform stores for every template and demo site (`platformSchema`): what a first push sends.
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { checkSchema, platformSchema, serializeSchema, type SiteInput } from '../../src/core/index.ts'

const configs = {
  ...import.meta.glob<SiteInput>('../../../../templates/*/ginko.config.ts', { eager: true, import: 'default' }),
  ...import.meta.glob<SiteInput>('../../../../sites/*/ginko.config.ts', { eager: true, import: 'default' }),
}

describe('the platform model of every template and demo site', () => {
  // Wrong behaviour caught (review R1): a template whose roles name bricks that live in files is refused at its first
  // push, because the platform model leaves those bricks out and keeps the items that name them.
  it.each(Object.entries(configs).map(([path, config]) => [path.replace(/^(\.\.\/)+/, '').replace('/ginko.config.ts', ''), config] as const))('%s', (_, config) => {
    expect(checkSchema(platformSchema(serializeSchema(config)), statusRules)).toEqual([])
  })
})
