---
"@lupinum/ginko": patch
---

Fix the message for an unknown key in `ginko.config.ts`: it lists the keys that the file takes, with `entries` and `studio`. Before, it named `site` and `platform`, which the file no longer takes.
