---
"@lupinum/ginko-server": patch
---

Fix the backup and `ginko pull` of a site with many entries. They failed near the limit of 2,000 entries, and earlier with many files, because they made more database reads than Convex allows in one call.
