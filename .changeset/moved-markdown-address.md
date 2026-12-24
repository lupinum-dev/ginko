---
"@lupinum/ginko": patch
---

Fix the Markdown address of a moved page: `/old.md` now redirects to `/new.md` when the page has `$redirectFrom: /old`. It answered 404 before.
