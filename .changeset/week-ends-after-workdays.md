---
'@lupinum/ginko': patch
---

Fix the end of a week entry with `early: 'afterWorkdays'`: last week's entry now leaves `items` after the last workday, when the page already shows the coming week, and the Studio calls it over (a site that lists `items` sees that).
