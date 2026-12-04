---
"@lupinum/ginko": patch
---

Fix the first release of a site with a docs collection being refused ("docs.icon: format cannot be changed"): the upgrade of a stored model takes `format: 'icon'` of a text field from the site file.
