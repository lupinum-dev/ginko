---
'@lupinum/ginko': patch
'@lupinum/ginko-server': patch
'@lupinum/ginko-studio': patch
---

Fix two ways to lose or half-write content: a refused approval leaves the entry as it was, and a backup holds the unpublished changes of online entries and says how many open requests stay out.
