---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
---

Fix a Markdown field beside `body` in a content file: it is built into a tree like the text of the file, so the Nuxt build no longer stops and `ginko check` checks its links. The same holds for a `body` with `translate: false`, which `ginko` now also writes back into the file.
