// Response headers (SPEC 8 "Header"): framing, nosniff, referrer policy; the values come from `siteHeaders`.
// Nitro 2 (Nuxt 4) applies the headers of `routeRules` before any middleware, on cached addresses too, so
// `event.res.headers` holds the site's own values here. Nitro 3 applies them after the page: rule-headers.ts.
import { defineEventHandler, getRequestHost, getRequestURL, useRuntimeConfig } from 'nuxt/server'
import { isPreviewHost, siteHeaders } from '../../../internal.ts'
import type { GinkoPublicConfig } from '../shared.ts'

/** Ginko's headers for a request, on top of the site's `own`. */
export function headersFor(event: Parameters<typeof getRequestURL>[0], own: Pick<Headers, 'get'>): Record<string, string> {
  const { platform, url, noindex } = useRuntimeConfig().public.ginko as GinkoPublicConfig
  const preview = /^\/__ginko(\/|$)/.test(getRequestURL(event).pathname)
  const origin = platform ? new URL(platform).origin : ''
  // Only the site's own host is indexable (SPEC 8 "SEO"); previews, staging and a deployment with `noindex` never are.
  return siteHeaders({ preview, platformOrigin: origin, noindex: noindex || isPreviewHost(getRequestHost(event), url) }, own)
}

export default defineEventHandler((event) => {
  for (const [name, value] of Object.entries(headersFor(event, event.res.headers))) event.res.headers.set(name, value)
})
