---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
---

Add `problems` to the JSON line of `ginko check`: one record per message with its code (`model.<kind>`, a message key, or `content.`, `candidate.` and `check.` codes), severity, file, line, field path and fix.
