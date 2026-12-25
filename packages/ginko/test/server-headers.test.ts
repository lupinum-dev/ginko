// The middleware that sets the framing and privacy headers on top of the site's own (runtime/server/headers.ts), and the plugin that
// keeps them on Nuxt 5 (rule-headers.ts).
import { describe, expect, test, vi } from 'vitest'

type Event = { url: URL; res: { headers: Headers }; rules?: { headers?: Record<string, string> } }

vi.mock('nuxt/server', () => ({
  defineEventHandler: <T>(handler: T) => handler,
  getRequestURL: (event: Event) => event.url,
  getRequestHost: (event: Event) => event.url.host,
  getRouteRules: (event: Event) => event.rules ?? {},
  useRuntimeConfig: () => ({ public: { ginko: { url: 'https://site.test', platform: 'https://cms.test/', noindex: false } } }),
}))

const { default: handler } = await import('../src/nuxt/runtime/server/headers.ts')
const { default: plugin } = await import('../src/nuxt/runtime/server/rule-headers.ts')
const middleware = handler as unknown as (event: Event) => void

/** The headers of a response whose `routeRules` set `own`: Nuxt 4 writes them before the middleware, Nuxt 5 after the page. */
function headersOf(path: string, own: Record<string, string>, nuxt: 4 | 5) {
  const event: Event = { url: new URL(path, 'https://site.test'), res: { headers: new Headers(nuxt === 4 ? own : {}) }, rules: { headers: own } }
  middleware(event)
  if (nuxt === 4) return event.res.headers
  const response = new Response('', { headers: event.res.headers })
  for (const [name, value] of Object.entries(own)) response.headers.set(name, value)
  plugin({ hooks: { hook: (_name, fn) => fn(response, event as never) } })
  return response.headers
}

describe.each([4, 5] as const)('Nuxt %i', (nuxt) => {
  // Wrong behaviour caught: the site's policy is lost without a message; or its own `frame-ancestors` stays, which opens the
  // preview to others or closes it to the platform (a browser takes the first of two, and enforces each policy of a list).
  test.each([
    ["default-src 'self'; script-src 'self' https://stats.test", "default-src 'self'; script-src 'self' https://stats.test; ANCESTORS"],
    ["default-src 'self'; frame-ancestors *; object-src 'none';", "default-src 'self'; object-src 'none'; ANCESTORS"],
    ['Frame-Ancestors https://evil.test', 'ANCESTORS'],
    ["frame-ancestors *; img-src 'self', frame-ancestors 'none'; font-src 'self'", "img-src 'self'; ANCESTORS, font-src 'self'"],
  ])('the site policy %j keeps all but its frame-ancestors', (policy, expected) => {
    const own = { 'Content-Security-Policy': policy }
    expect(headersOf('/about', own, nuxt).get('content-security-policy')).toBe(expected.replace('ANCESTORS', "frame-ancestors 'self'"))
    expect(headersOf('/__ginko/preview', own, nuxt).get('content-security-policy')).toBe(expected.replace('ANCESTORS', 'frame-ancestors https://cms.test'))
  })

  // Wrong behaviour caught: a site that needs the camera, or a stricter referrer policy, cannot set it.
  test('the referrer and permissions policy of the site win, its report-only policy is untouched', () => {
    const own = { 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(self)', 'content-security-policy-report-only': "frame-ancestors 'none'" }
    expect(Object.fromEntries(headersOf('/about', own, nuxt))).toMatchObject(own)
  })

  // Wrong behaviour caught: the plugin sites copied to put their policy back (it acts on a bare `frame-ancestors`) adds the
  // policy a second time.
  test('the old workaround plugin finds nothing to do', () => {
    const policy = headersOf('/about', { 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" }, nuxt).get('content-security-policy')
    expect(policy).not.toMatch(/^frame-ancestors [^;]+$/)
  })
})

// Wrong behaviour caught: an error answer of Nitro (its own strict policy, no rule wrote it) is loosened.
test('on Nuxt 5 a header that no rule names stays as it is', () => {
  const response = new Response('', { headers: { 'content-security-policy': "frame-ancestors 'none'" } })
  const event: Event = { url: new URL('https://site.test/about'), res: { headers: new Headers() }, rules: { headers: { 'x-frame-options': 'DENY' } } }
  plugin({ hooks: { hook: (_name, fn) => fn(response, event as never) } })
  expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
})
