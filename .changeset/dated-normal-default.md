---
'@lupinum/ginko': patch
'@lupinum/ginko-server': patch
'@lupinum/ginko-studio': patch
---

Fix the "otherwise" value of a dated change when the entry stores no value: it now reads the field's default, as the page does, and the sheet of a task with only fixed values says when they already hold for the entry.
