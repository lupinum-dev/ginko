---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
---

Fix slow writing of a content file that holds a very long line of spaces, or very many `![` or `-` in a row: it took seconds, now it does not grow with the length.
