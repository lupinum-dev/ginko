import type { ModuleDependencies, Nuxt } from 'nuxt/schema'
import type { SiteInput } from '../core/index.ts'

/** The hosts whose own image service @nuxt/image picks by itself, by the variable their builds set. */
const HOSTS_WITH_IMAGE_SERVICE = ['VERCEL', 'NETLIFY', 'AWS_APP_ID']

/** Whether @nuxt/image resizes with IPX, inside the site's server (dev, `nuxt preview`, a Node server). */
function resizesWithIpx(options: { provider?: string } | undefined): boolean {
  const provider = process.env.NUXT_IMAGE_PROVIDER || options?.provider || 'auto'
  return provider === 'auto' ? !HOSTS_WITH_IMAGE_SERVICE.some((name) => process.env[name]) : provider === 'ipx' || provider === 'ipxStatic'
}

/**
 * What Ginko hands @nuxt/image, as a Nuxt module dependency: `optional` installs nothing, and `defaults` fill only what
 * the site left unset, whatever the order of `modules`. IPX looks for a relative address in public/ only, so it would
 * miss the platform's files (`/__ginko/file/…`, runtime/server/file.ts): the alias sends it to the platform, whose host
 * it must be allowed to ask. It is an option of IPX, not `image.alias`: a server without Node gets no IPX, and there
 * @nuxt/image would write the alias, the platform's address, into the page. An image service of a host fetches the
 * address from the site and needs neither.
 */
export function nuxtImageDependency(site: SiteInput | undefined, nuxt: Nuxt): ModuleDependencies {
  const options = (nuxt.options as unknown as { image?: { provider?: string; alias?: Record<string, string> } | false }).image
  // A missing `ginko` option fails in setup with its own message.
  if (!site?.bricks || !Object.values(site.bricks).some((brick) => brick.source !== 'files')) return {}
  const platform = (process.env.NUXT_PUBLIC_GINKO_PLATFORM || site.platform || (nuxt.options.dev ? 'http://localhost:3100' : '')).replace(/\/+$/, '')
  // So does an invalid address.
  if (!URL.canParse(platform) || options === false || !resizesWithIpx(options)) return {}
  const domains = [new URL(platform).host]
  // The options of IPX win over `image.alias`, where a site has its own.
  if (options?.alias?.['/__ginko/file']) return { '@nuxt/image': { optional: true, defaults: { domains } } }
  const provider = options?.provider === 'ipxStatic' || process.env.NUXT_IMAGE_PROVIDER === 'ipxStatic' ? 'ipxStatic' : 'ipx'
  return { '@nuxt/image': { optional: true, defaults: { domains, [provider]: { alias: { '/__ginko/file': `${platform}/file/${site.site}` } } } } }
}
