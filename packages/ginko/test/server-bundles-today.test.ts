// loadServerBundles (runtime/server/bundles.ts): the bundles every server route reads. '#ginko/schema' is the restaurant
// config (test shim), the platform's answer is stubbed, the clock is fixed.
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import type { GinkoPublicConfig } from '../src/nuxt/runtime/shared.ts'

const config = { site: 'restaurant', locales: ['de'], mainLocale: 'de', timeZone: 'Europe/Vienna' } as GinkoPublicConfig
const price = (amount: number) => ({ amount, currency: 'EUR' })

vi.mock('nuxt/server', () => ({
  createError: (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input),
  getRequestHeader: () => undefined,
  useRuntimeConfig: () => ({ public: { ginko: config } }),
}))
vi.mock('#ginko/files', () => ({ default: {} }))
// A bundle built the day before (from a cache): the new price of the dish starts today and is still in `upcoming`, beside
// a later one.
vi.mock('../src/nuxt/runtime/fetch.ts', () => ({
  PlatformError: class extends Error {},
  loadBundle: async () => ({
    locale: 'de',
    mainLocale: 'de',
    bricks: { menu: { kind: 'collection', items: [{ id: 'menu/suppe', fallback: [], data: { name: 'Suppe', price: price(900) }, upcoming: [{ from: '2026-10-15', data: { price: price(950) } }, { from: '2026-11-01', data: { price: price(990) } }] }] } },
  }),
}))

const { loadServerBundles } = await import('../src/nuxt/runtime/server/bundles.ts')

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-15T10:00:00Z'))
})
afterAll(() => vi.useRealTimers())

// Wrong behaviour caught: the Markdown twin, llms.txt or search of a site names yesterday's price on the day it changes.
test('a server route reads the values of the site\'s day, with the waiting changes kept', async () => {
  const { de } = await loadServerBundles({} as Parameters<typeof loadServerBundles>[0], config, ['de'])
  const brick = de!.bricks.menu!
  const [item] = brick.kind === 'collection' ? brick.items : []
  expect([item?.data.price, item?.upcoming]).toEqual([price(950), [{ from: '2026-11-01', data: { price: price(990) } }]])
})
