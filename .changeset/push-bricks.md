---
'@lupinum/ginko': minor
'@lupinum/ginko-server': minor
'@lupinum/ginko-content': minor
---

Add `ginko diff` and `ginko push <brick…>`: they list and send what the files of Studio bricks changed since the last pull (values, new entries, removals with `--remove`, order, images, focus points, and translations marked still right by removing `$outdated`), refuse an entry someone changed in the Studio meanwhile, and with `--propose` open proposals that wait for a yes instead of writing.
