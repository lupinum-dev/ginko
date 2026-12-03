---
"@lupinum/ginko-server": patch
"@lupinum/ginko": patch
---

Fix `ginko pull` stopping on every photo the Studio processed ("arrived with other bytes"): a photo comes as the Studio's copy without the hash of its original, and an original already in `public/` keeps its file.
