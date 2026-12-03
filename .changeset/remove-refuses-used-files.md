---
"@lupinum/ginko": patch
---

Fix `ginko remove`, which deleted a feature's files while another file of the site still used them: it now refuses, writes nothing and names each use (a component tag, an import, an auto-imported composable or util).
