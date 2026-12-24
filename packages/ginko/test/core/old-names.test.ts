import { describe, expect, it } from 'vitest'
import { answeredOldNames, takenOldName, type DatedMigration } from '../../src/core/old-names.ts'
import type { Schema } from '../../src/core/types.ts'

// A brick `menu` whose fields today are `title` and `price`, in Vienna.
const schema = { timeZone: 'Europe/Vienna', bricks: { menu: { fields: { title: {}, price: {} } } } } as unknown as Schema
// Released 1 Dec 2026, 10:00 in Vienna.
const at = Date.parse('2026-12-01T09:00:00Z')
const m = (rename: [string, string][], extra: Partial<DatedMigration> = {}): DatedMigration => ({ rename: rename.map(([from, to]) => ({ from, to })), remove: [], keepOld: 30, at, ...extra })
const names = (migrations: DatedMigration[], today: string) => answeredOldNames(migrations, schema, today).map((n) => `${n.brick}.${n.from}→${n.to} until ${n.until}`)

describe('the old names a bundle answers', () => {
  // Wrong behaviour caught: an old name answered one day too long or too short (a site built before the rename breaks
  // early, or a new field cannot take the name on the day the release named), a chain answering a name nobody has,
  // a removed field answered again, or a field answering its own name after a rename was taken back.
  it.each([
    ['on the release day', [m([['menu.headline', 'title']])], '2026-12-01', ['menu.headline→title until 2026-12-31']],
    ['on the last day', [m([['menu.headline', 'title']])], '2026-12-30', ['menu.headline→title until 2026-12-31']],
    ['on the day it is free', [m([['menu.headline', 'title']])], '2026-12-31', []],
    ['keepOld 0', [m([['menu.headline', 'title']], { keepOld: 0 })], '2026-12-01', []],
    ['a chain over two releases', [m([['menu.name', 'headline']]), m([['menu.headline', 'title']], { at: at + 86_400_000 })], '2026-12-02',
      ['menu.name→title until 2026-12-31', 'menu.headline→title until 2027-01-01']],
    ['a rename whose field a later release removed', [m([['menu.cost', 'note']]), m([], { remove: ['menu.note'] })], '2026-12-02', []],
    // Taken back the next day: `title` is the field's own name again, so it answers nothing (a release would refuse
    // the field `title` as "still answered"); `name` still answers `title`.
    ['a rename taken back', [m([['menu.title', 'name']]), m([['menu.name', 'title']], { at: at + 86_400_000 })], '2026-12-02', ['menu.name→title until 2027-01-01']],
  ])('%s', (_, migrations, today, expected) => {
    expect(names(migrations, today)).toEqual(expected)
  })
})

describe('a new field under an old name', () => {
  // Wrong behaviour caught: a removal after the rename frees the old name early, so a website built before the rename
  // reads a new field under the old meaning.
  it('is refused until the day keepOld names, also when the renamed field was removed later', () => {
    const next = { ...schema, bricks: { menu: { fields: { title: {}, price: {}, cost: {} } } } } as unknown as Schema
    const migrations = [m([['menu.cost', 'note']]), m([], { remove: ['menu.note'] })]
    expect([takenOldName(migrations, next, '2026-12-30'), takenOldName(migrations, next, '2026-12-31')]).toEqual([{ brick: 'menu', from: 'cost', to: 'note', until: '2026-12-31' }, undefined])
  })
})
