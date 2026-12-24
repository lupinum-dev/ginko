import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { explainChanges, explainRejected } from '../../src/cli/report.ts'
import { checkSchema, collection, defineSite, diffSchema, f, serializeSchema } from '../../src/core/index.ts'

const site = (fields: Parameters<typeof collection>[0]['fields']) => serializeSchema(defineSite({
  site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna',
  locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
  bricks: { menu: collection({ label: 'Karte', listing: { title: Object.keys(fields)[0]! }, max: 50, order: 'manual', fields }) },
}))

describe('ginko check report', () => {
  // The core's `message` is German; the terminal renders `key`/`params` in English.
  it('prints schema changes and fixes in English', () => {
    const prod = site({ a: f.text('A'), b: f.text('B') })
    const { rejected } = diffSchema(prod, site({ a: f.text('A') }))
    // Wrong behaviour caught: "+ Text changed." alone, so nobody can tell which label of the site changed.
    const { changes } = diffSchema(prod, site({ a: f.text('A'), b: f.text('Anders'), c: f.text('C', { optional: true }) }))
    expect([...explainRejected(rejected), ...explainChanges(changes)]).toMatchInlineSnapshot(`
      [
        "The schema changes in a way that is not allowed:",
        "  ✗ menu.b: Field “menu.b” is missing.",
        "    → Keep the field, or name it under remove or rename in a migration file.",
        "      // Keep “b” in bricks.menu.fields as it is in production, or remove it (or rename it) in a migration file:",
        "      // migrations/YYYY-MM-DD-remove-menu-b.ts",
        "      import { defineMigration } from '@lupinum/ginko'",
        "      ",
        "      export default defineMigration({",
        "        remove: ['menu.b'], // or rename: { 'menu.b': '<new key>' }",
        "      })",
        "  + menu.b: Text changed.",
        "  + New field “menu.c”.",
      ]
    `)
  })

  // Wrong behaviour caught: the fix said only "add a new field…", or the snippet wrote a file the next check refuses.
  it('spells out the allowed way with the site’s names, as a migration file', () => {
    const prod = site({ price: f.text('Preis'), note: f.text('Notiz', { max: 300 }), tag: f.text('Tag', { optional: true }) })
    const next = site({ price: f.number('Preis', { min: 0, max: 1000, step: 1 }), note: f.text('Notiz', { max: 100 }), tag: f.number('Tag', { min: 0, max: 100, step: 1, optional: true }) })
    expect(explainRejected(diffSchema(prod, next).rejected)).toMatchInlineSnapshot(`
      [
        "The schema changes in a way that is not allowed:",
        "  ✗ menu.price: “menu.price”: type text → number.",
        "    → Add a new field and fill it in a migration file; once the pages read it, remove the old field in a later one.",
        "      // To change it: keep “price” in bricks.menu.fields as it is in production, add the new definition as “price2” (any new key)",
        "      // and fill it in a migration file. Once the pages read “price2”, remove “price” in a later one.",
        "      // migrations/YYYY-MM-DD-fill-menu-price2.ts",
        "      import { defineMigration } from '@lupinum/ginko'",
        "      ",
        "      export default defineMigration({",
        "        fill: { 'menu.price2': (entry) => entry.price }, // convert text to number",
        "      })",
        "  ✗ menu.note: “menu.note”: max cannot be lowered.",
        "    → Keep max.",
        "      // To change it: keep “note” in bricks.menu.fields as it is in production, add the new definition as “note2” (any new key)",
        "      // and fill it in a migration file. Once the pages read “note2”, remove “note” in a later one.",
        "      // migrations/YYYY-MM-DD-fill-menu-note2.ts",
        "      import { defineMigration } from '@lupinum/ginko'",
        "      ",
        "      export default defineMigration({",
        "        fill: { 'menu.note2': (entry) => entry.note },",
        "      })",
        "  ✗ menu.tag: “menu.tag”: type text → number.",
        "    → Add a new field and fill it in a migration file; once the pages read it, remove the old field in a later one.",
        "      // To change it: keep “tag” in bricks.menu.fields as it is in production, add the new definition as “tag2” (any new key)",
        "      // and fill it in a migration file. Once the pages read “tag2”, remove “tag” in a later one.",
        "      // migrations/YYYY-MM-DD-fill-menu-tag2.ts",
        "      import { defineMigration } from '@lupinum/ginko'",
        "      ",
        "      export default defineMigration({",
        "        fill: { 'menu.tag2': (entry) => entry.tag }, // convert text to number",
        "      })",
      ]
    `)
  })

  // Wrong behaviour caught: a config written as the snippet says is refused by the next release.
  it('a config that follows the snippets is accepted', () => {
    const prod = site({ price: f.text('Preis'), note: f.text('Notiz', { max: 300 }) })
    const next = serializeSchema(defineSite({
      site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
      bricks: { menu: collection({ listing: { title: 'note2' }, label: 'Karte', max: 50, order: 'manual', fields: { price: f.text('Preis'), note: f.text('Notiz', { max: 300 }), price2: f.number('Preis', { min: 0, max: 1000, step: 1 }), note2: f.text('Notiz', { max: 100 }) } }) },
    }), {
      '2026-11-01-fill-menu-price2': { fill: { 'menu.price2': (entry) => Number(entry.price) } },
      '2026-11-02-fill-menu-note2': { fill: { 'menu.note2': (entry) => entry.note } },
    })
    expect(checkSchema(next, statusRules)).toEqual([])
    expect(diffSchema(prod, next).rejected).toEqual([])
  })
})
