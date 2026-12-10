// The models a platform stores for every template and demo site (`platformSchema`): what a first push sends.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { checkSchema, platformSchema, roleSummary, roleTasks, serializeSchema, type Schema, type SiteInput } from '../../src/core/index.ts'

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

describe('the summary of every role of every template and demo site', () => {
  /** "brick: task label" for each task, from the rule (role refs) and from the words (summary groups). */
  const fromRefs = (schema: Schema, refs: string[]) => refs.map((ref) => {
    const [brick, id] = ref.split('.') as [string, string]
    return `${brick}: ${JSON.stringify(schema.bricks[brick]!.tasks!.find((t) => t.id === id)!.label)}`
  })
  const fromGroups = (groups: ReturnType<typeof roleSummary>['alone']) => groups.flatMap((g) => g.tasks.map((label) => `${g.brick}: ${JSON.stringify(label)}`))
  const roles = configs.flatMap(([site, config]) => {
    const full = serializeSchema(config)
    return Object.keys(full.roles ?? {}).flatMap((key) => [[`${site} ${key}`, full, key] as const, [`${site} ${key} (platform model)`, platformSchema(full), key] as const])
  })

  // Wrong behaviour caught: the words drift from the rule, so the Team page or the mail says "alone" for a task that
  // waits for a yes, or leaves out a task the person holds.
  it.each(roles)('%s', (_, schema, key) => {
    const { held, withYes } = roleTasks(schema, key)
    const summary = roleSummary(schema, key)
    expect(fromGroups(summary.withYes)).toEqual(fromRefs(schema, withYes))
    expect([...fromGroups(summary.alone), ...fromGroups(summary.withYes)].sort()).toEqual(fromRefs(schema, held).sort())
  })

  // Wrong behaviour caught: the table above runs over no role and passes empty.
  it('reads the roles', () => {
    expect(roles.map(([name]) => name)).toEqual(expect.arrayContaining(['sites/restaurant kitchen', 'templates/nonprofit volunteers']))
  })
})
