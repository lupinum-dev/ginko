---
'@lupinum/ginko-server': patch
---

Fix a push whose key lost its rights midway: the answer keeps the entries already written and refuses the rest, instead of dropping them.
