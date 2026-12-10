---
'@lupinum/ginko': patch
---

Change the Nuxt module so that it checks the site address before each build: a Vercel build with an example.com address stops, other builds warn. Remove the `build:before` hook from `nuxt.config.ts`.
