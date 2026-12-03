---
'@lupinum/ginko': patch
---

Fix `ginko push --yes` that fails: the files it did not send keep their old note, so the next diff lists the change again and a pull refuses to overwrite them.
