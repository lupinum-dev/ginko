---
"@lupinum/ginko-i18n": patch
---

Fix the build of a site on Windows. It stopped with "failed to resolve import", because the module wrote its import paths with backslashes.
