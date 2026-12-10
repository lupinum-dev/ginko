---
"create-ginko": patch
"@lupinum/ginko-studio": patch
---

Change new sites to require Nuxt 4.7.1 or newer. Nuxt 4.7.0 writes Vue into the server output as an ES module only, so a CommonJS dependency that loads Vue, such as `@lucide/vue`, stops the server on Vercel with `ERR_REQUIRE_ESM`, and every page answers 500.
