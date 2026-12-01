---
'@lupinum/ginko-i18n': patch
---

Add namespaces from folders: each folder in the app's `i18n/` (`i18n/site/en.json`) is read as the namespace of the same name, so a site no longer needs its own `modules/feature-messages.ts`.
