---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
---

Fix content files that went missing without a clear message:

- `ginko check` and the build warn about a file or folder in `content/` that no brick reads, for example after a brick got a new name.
- Front matter without its closing `---` is reported as that. Before, the message said that a field is missing.
- A file that starts with a byte order mark, as some Windows editors save it, is read like any other. Before, its front matter was not seen.
