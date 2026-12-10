---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
---

Add `problems` to the JSON line of `ginko check`: one record per message with its code (`model.<kind>`, a message key, or `content.`, `candidate.` and `check.` codes), severity, file, line, field path and fix; a choice fault names the allowed values, an unknown fact names the site's facts, and a missing `/…` image in Markdown is an error.
