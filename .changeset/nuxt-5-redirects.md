---
'@lupinum/ginko': patch
---

Fix redirects on Nuxt 5: a rule in `redirects` now answers with 301, or with the status that you set. Nuxt 5 ignored the status and answered with a temporary redirect.
