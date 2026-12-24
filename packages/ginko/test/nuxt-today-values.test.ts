// What a page reads on the reader's day from a bundle built before it (useVisibleBundle): the restaurant's JSON-LD takes
// the price of a dish from `useGinko('menu')`. '#imports' and '#ginko/schema' are test shims.
import { readFileSync } from 'node:fs'
import { beforeEach, expect, test } from 'vitest'
import { restaurantJsonLd } from '../../ginko-preset-gastro/src/jsonld.ts'
import { BUNDLE_STATE, TODAY_STATE, useGinko } from '../src/nuxt/runtime/composables.ts'
import { resetStates, useState } from './shims/imports.ts'

type Menu = { items: { id: string; data: { name: string; category: string; price: { amount: number; currency: string } } }[] }
const contract = JSON.parse(readFileSync(new URL('../../../contracts/restaurant/bundle.format4.de.json', import.meta.url), 'utf8'))

beforeEach(() => resetStates())

// Wrong behaviour caught: a price that starts today is still announced to search engines as yesterday's price.
test('the JSON-LD price of a dish is the price that holds today, from a bundle built the day before', async () => {
  const [first] = contract.bricks.menu.items
  const dish = { ...first, data: { ...first.data, price: { amount: 1350, currency: 'EUR' } }, upcoming: [{ from: '2026-10-09', data: { price: { amount: 1500, currency: 'EUR' } } }] }
  useState(BUNDLE_STATE).value = { de: { ...contract, bricks: { ...contract.bricks, menu: { kind: 'collection', items: [dish] } } } }
  const priceOn = async (today: string) => {
    useState(TODAY_STATE).value = today
    const { items } = (await useGinko('menu')).value as unknown as Menu
    const ld = restaurantJsonLd({ name: 'R', url: 'https://r.example', currency: 'EUR', today, hours: { hours: contract.bricks.hours }, menu: { sections: [{ name: 'S', items: items.map((i) => ({ name: i.data.name, price: i.data.price })) }] } })
    return ((ld.hasMenu as { hasMenuSection: { hasMenuItem: { offers: { price: string } }[] }[] }).hasMenuSection[0]!.hasMenuItem[0]!.offers.price)
  }
  expect([await priceOn('2026-10-08'), await priceOn('2026-10-09')]).toEqual(['13.50', '15.00'])
})

// Wrong behaviour caught: every reader on a page (each useGinko, each fact, the navigation) goes over the whole content
// again, so the work to render a page grows with content times readers. A replaced bundle (the Studio's
// preview) and a new day must still be read.
test('the readers of a page share one pass over the content, until the bundle is replaced or the day changes', async () => {
  let passes = 0
  const bundleWith = (name: string) => {
    const [first] = contract.bricks.menu.items
    const dish = { ...first, data: { ...first.data, name } }
    return { ...contract, bricks: { ...contract.bricks, menu: { kind: 'collection', get items() { passes++; return [dish] } } } }
  }
  const nameOf = async () => ((await useGinko('menu')).value as unknown as Menu).items[0]!.data.name
  useState(TODAY_STATE).value = '2026-10-08'
  useState(BUNDLE_STATE).value = { de: bundleWith('Suppe') }
  expect(await nameOf()).toBe('Suppe')
  const once = passes
  expect([await nameOf(), await nameOf(), passes]).toEqual(['Suppe', 'Suppe', once])
  useState(BUNDLE_STATE).value = { de: bundleWith('Strudel') }
  expect(await nameOf()).toBe('Strudel')
  const before = passes
  useState(TODAY_STATE).value = '2026-10-09'
  expect(await nameOf()).toBe('Strudel')
  expect(passes).toBeGreaterThan(before)
})
