---
'@lupinum/ginko-content': minor
---

Add `writeEntryFile` and `newEntryFile`, which write an entry as a content file: an existing file changes only in the keys whose values changed (comments, quoting, key order and the body stay as they are), a new file gets one fixed form; the reader now takes Markdown fields beside `body` as front-matter blocks, `$outdated` in a translation file for its texts that are older than the main text, and gives a translation without its own slug the main slug.
