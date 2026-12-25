// Nitro 3 (Nuxt 5) writes the headers of `routeRules` when the page is done, over those of the middleware (headers.ts).
// A site's own `frame-ancestors` would then decide who may frame the preview. So each header a rule wrote gets Ginko's
// value again, the same as on Nuxt 4. A header no rule names stays as the page or an error answer left it.
// Nitro 2 has no `response` hook, so nothing runs there. A plain function, not `defineNitroPlugin`, so it loads on both.
import { getRouteRules } from 'nuxt/server'
import { headersFor } from './headers.ts'

type RequestEvent = Parameters<typeof headersFor>[0] & Parameters<typeof getRouteRules>[0]
type ServerApp = { hooks: { hook: (name: 'response', fn: (response: Response, event: RequestEvent) => void) => void } }

export default (app: ServerApp) => {
  app.hooks.hook('response', (response, event) => {
    // `headers` is Nitro's rule: Nuxt's type knows it only where Nitro's types are loaded.
    const rule = (getRouteRules(event) as { headers?: Record<string, string> }).headers
    if (!rule) return
    const headers = headersFor(event, response.headers)
    for (const name of Object.keys(rule).map((key) => key.toLowerCase())) {
      if (headers[name] !== undefined) response.headers.set(name, headers[name])
    }
  })
}
