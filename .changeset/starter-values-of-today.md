---
'create-ginko': patch
---

Fix the gastro starters' page: the week and the menu are read through `valuesOn(item, today)`, so a page built before today shows today's season, closure and dish sold out.
