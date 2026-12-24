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
 * it must be allowed to ask. An image service of a host fetches the address from the site and needs neither.
 */
export function nuxtImageDependency(site: SiteInput | undefined, nuxt: Nuxt): ModuleDependencies {
  const options = (nuxt.options as unknown as { image?: { provider?: string } | false }).image
  // A missing `ginko` option fails in setup with its own message.
  if (!site?.bricks || !Object.values(site.bricks).some((brick) => brick.source !== 'files')) return {}
  const platform = (process.env.NUXT_PUBLIC_GINKO_PLATFORM || site.platform || (nuxt.options.dev ? 'http://localhost:3100' : '')).replace(/\/+$/, '')
  if (!platform || options === false || !resizesWithIpx(options)) return {}
  return { '@nuxt/image': { optional: true, defaults: { alias: { '/__ginko/file': `${platform}/file/${site.site}` }, domains: [new URL(platform).host] } } }
}
