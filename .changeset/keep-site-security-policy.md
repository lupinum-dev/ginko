---
"@lupinum/ginko": minor
---

Fix the security headers of a site: Ginko keeps your `Content-Security-Policy`, `Referrer-Policy` and `Permissions-Policy` from `routeRules`, and only sets `frame-ancestors` itself.

Before, Ginko replaced the whole policy, so a policy that never counted counts now. Check that it allows the platform in `connect-src`, then look for blocked requests in the browser console. On Nuxt 5, a site's own `frame-ancestors` no longer decides who may show the preview. You can delete a server plugin that put your policy back.
