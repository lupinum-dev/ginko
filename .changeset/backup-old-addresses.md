---
"@lupinum/ginko-server": patch
"@lupinum/ginko": patch
---

Fix a backup that lost the old addresses of entries. An export now carries them, and after a restore the site still redirects its old links. A backup from before this version has none.
