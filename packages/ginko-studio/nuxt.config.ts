import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/**
 * Origins from the env, with the local defaults for development: the platform UI on 3100 (as in apps/platform and
 * the server's `SITE_URL`), the local Convex backend on 3210 (functions) and 3211 (HTTP actions). The Convex URLs
 * are read as the module reads them, the `NUXT_PUBLIC_*` name first. Passing them explicitly gives the module and
 * the /bundle proxy one value, and keeps `nuxt prepare` and typecheck (which load no env) free of URL warnings.
 */
const fromEnv = (...names: string[]) => names.map((name) => process.env[name]).find(Boolean)
const env = {
  site: fromEnv('SITE_URL'),
  convex: fromEnv('NUXT_PUBLIC_CONVEX_URL', 'CONVEX_URL'),
  convexSite: fromEnv('NUXT_PUBLIC_CONVEX_SITE_URL', 'CONVEX_SITE_URL'),
}
const missing = [
  !env.site && 'SITE_URL',
  !env.convex && 'NUXT_PUBLIC_CONVEX_URL (or CONVEX_URL)',
  !env.convexSite && 'NUXT_PUBLIC_CONVEX_SITE_URL (or CONVEX_SITE_URL)',
].filter((name) => name !== false)
const siteUrl = env.site || 'http://localhost:3100'
const convexUrl = env.convex || 'http://127.0.0.1:3210'
const convexSiteUrl = env.convexSite || 'http://127.0.0.1:3211'
/** The platform's Ginko version (the packages release together); 0.0.0 inside the monorepo means unknown. */
const { version } = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as { version: string }

export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  modules: [
    // A production build stops when an origin is missing: with the local default, sign-in and the bundle
    // proxy would fail later in confusing ways. `nuxt prepare` (install, typecheck) and dev keep the defaults.
    (_options, nuxt) => {
      if (nuxt.options.dev || nuxt.options._prepare || !missing.length) return
      throw new Error(`${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not set. A production build of the Studio needs ${missing.length > 1 ? 'them' : 'it'} (see the ginko-studio README).`)
    },
    // Pages under /dev (the base components on one page) are for development: a production build has no such route.
    (_options, nuxt) => {
      if (nuxt.options.dev) return
      nuxt.hook('pages:extend', (pages) => {
        for (let i = pages.length - 1; i >= 0; i--) if (pages[i]!.path.startsWith('/dev')) pages.splice(i, 1)
      })
    },
    '@lupinum/ginko-i18n', '@lupinum/better-convex-nuxt', 'shadcn-nuxt',
  ],
  // The whole Studio is one user-locale zone: no URL prefix; the person's language comes from the `ginko_locale`
  // cookie, then Accept-Language, then English. The account setting overrides it (useAccountLocale).
  i18n: { locales: ['en', 'de', 'es', 'fr'], defaultLocale: 'en', userLocale: ['/**'], baseUrl: siteUrl },
  // `~` and `@` point at the host app, not at this layer, so the layer has its own alias for imports of its files.
  alias: { '@studio': here('./app') },
  // Absolute paths: the same reason. Tokens and Tailwind first, then the old CSS (it sits in a lower-priority layer).
  css: [here('./app/assets/css/tailwind.css'), here('./app/assets/ui.css')],
  // Nuxt DevTools adds a client plugin in dev whose `@vue/devtools-core` import Vite finds only when the browser loads it,
  // after the scan below: it optimizes again and reloads the page, which loses a form a person (or the install walk)
  // is filling in on the first start. The Studio is a finished app for its host; a host can turn DevTools on again.
  devtools: { enabled: false },
  // A platform project has no app/ folder, so `nuxt dev` watches the project root, and with it the local backend's data
  // in .convex/. SQLite adds and removes its journal file there on writes; Nuxt takes each added or removed file as a
  // change of the app structure and reloads the page, which loses a form a person is filling in (sign-in, New site).
  ignore: ['**/.convex'],
  vite: {
    plugins: [tailwindcss()],
    // Dev: scan every Studio file for dependencies at start. Without it Vite finds a dependency only when a page first
    // loads it, optimizes again and reloads the browser, and on a cold server (CI) such a reload can swallow a click.
    optimizeDeps: { entries: [here('./app/**/*.{vue,ts}')] },
  },
  // The components are shipped as source (.vue, .ts) and must be compiled with the app.
  build: { transpile: ['@lupinum/ginko-components'] },
  shadcn: { prefix: '', componentDir: here('./app/components/ui') },
  // The editor is behind sign-in and reads live data; nothing here is cached or indexed.
  routeRules: {
    // No other website may show the Studio in a frame: it could lead a signed-in person to click what they do not see.
    '/**': { headers: { 'x-robots-tag': 'noindex', 'content-security-policy': "frame-ancestors 'self'", 'x-content-type-options': 'nosniff' } },
    // A site needs only the platform origin: the bundle endpoint is proxied to Convex (SPEC 6).
    '/bundle/**': { proxy: `${convexSiteUrl}/bundle/**` },
    // Stable file addresses of a site (/__ginko/file/…) end here; the platform answers with a redirect to the storage.
    '/file/**': { proxy: `${convexSiteUrl}/file/**` },
  },
  // The discovery document (server/ginko-platform.ts): the backend address and the version, for the `ginko` CLI.
  // Server-only config; `routes: 'protected'` below guards pages, not server handlers, so the document stays public.
  runtimeConfig: { ginkoPlatform: { backend: convexSiteUrl, version } },
  serverHandlers: [{ route: '/.well-known/ginko-platform', method: 'get', handler: here('./server/ginko-platform.ts') }],
  // Sign-in for people in the platform (SPEC 10). Origin and trusted IP header come from the env (see docs: Better Auth setup).
  convex: {
    url: convexUrl,
    siteUrl: convexSiteUrl,
    auth: {
      origin: siteUrl,
      trustedClientIpHeader: process.env.BCN_AUTH_TRUSTED_CLIENT_IP_HEADER,
      // The module looks for app/convex-auth.ts in the host app; it lives in this layer.
      client: here('./app/convex-auth.ts'),
      redirectTo: '/login',
      // Every page needs a signed-in person; only /login (`convexAuth: 'guest'`) and /invite/[token] (public,
      // `convexAuth: false`: it explains the invite before sign-in) opt out.
      routes: 'protected',
      defaultQueryAuth: 'required',
    },
  },
  // The Vercel server build left an absolute import of the `convex` package unresolved (/login 500 on
  // the hosted demo, Phase 10); bundling it into the server output fixes that.
  nitro: { externals: { inline: ['convex'] } },
  app: {
    head: {
      title: 'Ginko',
      meta: [{ name: 'theme-color', content: '#ffffff' }],
    },
  },
})
