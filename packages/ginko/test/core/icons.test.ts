import { describe, expect, it } from 'vitest'
import { withFileBricks, type Bundle, type Schema } from '../../src/core/index.ts'
import { iconLookup, withIcons } from '../../src/internal.ts'

// Services with an icon each, and a page head with an icon in a list of features; `note` is a text without a format.
const schema = {
  bricks: {
    services: { kind: 'collection', fields: { title: { type: 'text' }, icon: { type: 'text', format: 'icon' } } },
    head: { kind: 'single', fields: { note: { type: 'text' }, features: { type: 'list', of: { icon: { type: 'text', format: 'icon' } } } } },
    team: { kind: 'collection', source: 'files', fields: { icon: { type: 'text', format: 'icon' } } },
  },
} as unknown as Pick<Schema, 'bricks'>

const base = { format: 3, site: 'beispiel', locale: 'de', locales: ['de'], mainLocale: 'de', currency: 'EUR', schemaRev: 1, contentRev: 1, generatedAt: '2026-11-30T10:00:00.000Z' }
const bundleOf = (bricks: Record<string, unknown>) => ({ ...base, bricks }) as unknown as Bundle
const drawing = (name: string) => ({ body: `<path d="${name}"/>`, viewBox: '0 0 24 24' })

describe('withIcons', () => {
  // Wrong behaviour caught: a drawing missing for a name in a list cell or a value ahead, one drawing per use instead of
  // per name, `lucide:book-open` drawn as a second icon, an unknown name in the map, or an icon the site draws itself
  // (`docs:github`) looked up in the set.
  it('carries the drawing of each used name once, by its bare name', () => {
    const asked: string[] = []
    const bundle = bundleOf({
      services: { kind: 'collection', items: [
        { id: 'a', data: { title: 'Beratung', icon: 'book-open' }, upcoming: [{ from: '2026-12-01', data: { title: 'Beratung', icon: 'sprout' } }] },
        { id: 'b', data: { title: 'Planung', icon: 'lucide:book-open' } },
        { id: 'c', data: { title: 'Pflege', icon: 'gibt-es-nicht' } },
        { id: 'd', data: { title: 'Quellcode', icon: 'docs:github' } },
      ] },
      head: { kind: 'single', data: { note: 'leaf', features: [{ icon: 'leaf' }, { icon: '' }] }, fallback: [] },
    })
    const out = withIcons(bundle, schema, (name) => { asked.push(name); return name === 'gibt-es-nicht' ? undefined : drawing(name) })
    expect(out.icons).toEqual({ 'book-open': drawing('book-open'), leaf: drawing('leaf'), sprout: drawing('sprout') })
    expect(asked.sort()).toEqual(['book-open', 'gibt-es-nicht', 'leaf', 'sprout'])
    // The values stay as stored.
    expect(out.bricks).toEqual(bundle.bricks)
  })

  // Wrong behaviour caught: every bundle gets `icons: {}`, which changes every served bundle and the contract fixtures.
  it('leaves a bundle that uses no icon without the key', () => {
    const bundle = bundleOf({ head: { kind: 'single', data: { note: 'book-open', features: [] }, fallback: [] } })
    const out = withIcons(bundle, schema, drawing)
    expect(Object.hasOwn(out, 'icons')).toBe(false)
    expect(out).toEqual(bundle)
  })

  // Wrong behaviour caught: an icon the site draws itself gets an empty map, or a drawing of the set with the same name.
  it('leaves a bundle whose only icon has another prefix without the key', () => {
    const bundle = bundleOf({ services: { kind: 'collection', items: [{ id: 'a', data: { title: 'Quellcode', icon: 'docs:github' } }] } })
    const out = withIcons(bundle, schema, drawing)
    expect(Object.hasOwn(out, 'icons')).toBe(false)
  })
})

describe('withFileBricks and icons', () => {
  // Wrong behaviour caught: the file bundle's drawings are dropped, so an icon of a file brick draws nothing on the page.
  it('keeps the drawings of both bundles', () => {
    const platform = { ...bundleOf({ services: { kind: 'collection', items: [] } }), icons: { leaf: drawing('leaf') } }
    const files = { ...bundleOf({ team: { kind: 'collection', items: [] } }), icons: { sprout: drawing('sprout') } }
    expect(withFileBricks(platform, files, schema).icons).toEqual({ leaf: drawing('leaf'), sprout: drawing('sprout') })
    expect(Object.hasOwn(withFileBricks(bundleOf({}), bundleOf({}), schema), 'icons')).toBe(false)
  })
})

describe('iconLookup', () => {
  // Wrong behaviour caught: a stored alias (an icon's old name) draws nothing, or an icon of its own size is squeezed into the set's grid.
  it('reads an icon, an alias of it and an icon of its own size', () => {
    const drawingOf = iconLookup({ width: 24, height: 24, icons: { leaf: { body: '<path/>' }, wide: { body: '<rect/>', width: 32 } }, aliases: { blatt: { parent: 'leaf' } } })
    expect([drawingOf('leaf'), drawingOf('blatt'), drawingOf('wide'), drawingOf('constructor')]).toEqual([
      { body: '<path/>', viewBox: '0 0 24 24' }, { body: '<path/>', viewBox: '0 0 24 24' }, { body: '<rect/>', viewBox: '0 0 32 24' }, undefined,
    ])
  })
})
