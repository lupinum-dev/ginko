// What Ginko hands @nuxt/image (nuxt-image.ts), merged by Nuxt itself: the options a module of that name gets in its setup.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineNuxtModule, loadNuxt } from '@nuxt/kit'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { SiteInput } from '../src/core/index.ts'
import { nuxtImageDependency } from '../src/nuxt/nuxt-image.ts'

const studio = { site: 'linde', platform: 'https://cms.test/', bricks: { news: {}, docs: { source: 'files' } } } as unknown as SiteInput
const files = { ...studio, bricks: { docs: { source: 'files' } } } as unknown as SiteInput
const ALIAS = { '/__ginko/file': 'https://cms.test/file/linde' }

beforeEach(() => { for (const name of ['VERCEL', 'NETLIFY', 'AWS_APP_ID', 'NUXT_IMAGE_PROVIDER', 'NUXT_PUBLIC_GINKO_PLATFORM']) vi.stubEnv(name, '') })
afterEach(() => vi.unstubAllEnvs())

type Alias = Record<string, string>
type ImageOptions = { alias: Alias; domains: string[]; provider?: string; ipx?: { alias: Alias }; ipxStatic?: { alias: Alias } }

async function imageOptions(site: SiteInput, image: Partial<ImageOptions> | undefined, first: 'ginko' | 'image' = 'ginko') {
  let seen: ImageOptions | undefined
  const ginko = defineNuxtModule({ meta: { name: 'ginko-under-test' }, moduleDependencies: (nuxt) => nuxtImageDependency(site, nuxt), setup() {} })
  const nuxtImage = defineNuxtModule<ImageOptions>({ meta: { name: '@nuxt/image', configKey: 'image' }, defaults: { alias: {}, domains: [] }, setup(options) { seen = options } })
  const nuxt = await loadNuxt({
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    overrides: { buildDir: mkdtempSync(join(tmpdir(), 'ginko-image-')), modules: first === 'ginko' ? [ginko, nuxtImage] : [nuxtImage, ginko], ...(image ? { image } : {}) } as never,
  })
  await nuxt.close()
  const { alias, domains, ipx, ipxStatic } = seen!
  return { alias, domains, ...(ipx && { ipx }), ...(ipxStatic && { ipxStatic }) }
}

// Wrong behaviour caught: in dev and on a Node server every resized Studio photo is a 404, because IPX looks in public/.
test.each(['ginko', 'image'] as const)('IPX gets the files of the platform, with %s first in modules', async (first) => {
  expect(await imageOptions(studio, { alias: { '/cdn': 'https://cdn.test' }, domains: ['cdn.test'] }, first))
    .toEqual({ alias: { '/cdn': 'https://cdn.test' }, domains: ['cdn.test', 'cms.test'], ipx: { alias: ALIAS } })
})

test('a static build with IPX gets it too', async () => {
  expect(await imageOptions(studio, { provider: 'ipxStatic' })).toEqual({ alias: {}, domains: ['cms.test'], ipxStatic: { alias: ALIAS } })
})

test('the alias of the site wins', async () => {
  const alias = { '/__ginko/file': 'https://own.test/files' }
  expect(await imageOptions(studio, { alias })).toEqual({ alias, domains: ['cms.test'] })
})

// Wrong behaviour caught: the build stops with a bare "Invalid URL" before Ginko names the wrong `platform`.
test('an invalid address of the platform is left to the check of the site', async () => {
  expect(await imageOptions({ ...studio, platform: 'cms.test' }, undefined)).toEqual({ alias: {}, domains: [] })
})

// Wrong behaviour caught: the image service of a host gets the platform's address instead of the site's own.
test.each([
  ['on Vercel', studio, undefined, { VERCEL: '1' }],
  ['with another provider', studio, { provider: 'cloudflare' }, {}],
  ['on a site of files only', files, undefined, {}],
] as const)('no alias %s', async (_name, site, image, env) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  expect(await imageOptions(site, image)).toEqual({ alias: {}, domains: [] })
})
