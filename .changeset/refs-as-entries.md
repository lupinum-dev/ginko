---
'@lupinum/ginko': minor
---

Change how a page reads references: an `f.ref` field is the entry it points to (`undefined` when that entry is not shown) and an `f.refs` field a list of entries, one level deep, also in list rows; `getGinkoItems` gives the same entries. Content files and the Studio still store ids.
