---
"@lupinum/ginko": patch
"create-ginko": patch
---

Change the declared Node versions to 22.22.3+, 24.15+ or 26, in every package and template.

These are the versions that Nuxt 4.7 supports. The packages said 22.18 and any 24 before, so `npm create ginko` gave no warning on a Node version that Nuxt then refused.
