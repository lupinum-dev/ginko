// A fact reads the same day as the bricks do (useVisibleBundle), not the raw bundle in the state. The restaurant demo has no
// single brick with a timeline, so this file adds one to the schema shim ('#ginko/schema').
import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vitest'
import { BUNDLE_STATE, TODAY_STATE, useGinkoFact } from '../src/nuxt/runtime/composables.ts'
import { resetStates, useState } from './shims/imports.ts'

vi.mock('#ginko/schema', async () => {
  const { serializeSchema, f, single } = await import('../src/internal.ts')
  const { default: restaurant } = await import('../../../sites/restaurant/ginko.config.ts')
  const practice = single({ label: 'Practice', fields: { price: f.money('Price') }, timeline: { public: ['price'] } })
  return { default: serializeSchema({ ...restaurant, bricks: { ...restaurant.bricks, practice } } as never) }
})

const contract = JSON.parse(readFileSync(new URL('../../../contracts/restaurant/bundle.format3.de.json', import.meta.url), 'utf8'))

beforeEach(() => resetStates())

// Wrong behaviour caught: `:fact{name="practice.price"}` shows yesterday's price from a bundle built the day before,
// while useGinko shows today's.
test('a fact shows the value that holds today, from a bundle built the day before', () => {
  const practice = { kind: 'single', data: { price: { amount: 9800, currency: 'EUR' } }, upcoming: [{ from: '2026-10-09', data: { price: { amount: 10500, currency: 'EUR' } } }] }
  useState(BUNDLE_STATE).value = { de: { ...contract, bricks: { ...contract.bricks, practice } } }
  const price = useGinkoFact('practice.price')
  const on = (today: string) => {
    useState(TODAY_STATE).value = today
    return price.value
  }
  expect([on('2026-10-08'), on('2026-10-09')]).toEqual(['€\u00a098', '€\u00a0105'])
})
