---
"@lupinum/ginko-components": patch
---

Fix the default colours of the components in a production build. On a site whose CSS sets no `color-scheme`, notices, cards, tabs and the other components had no background, border and accent colours after `nuxt build`; the dev server showed them.
