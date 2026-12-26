---
"@lupinum/ginko-studio": patch
---

Fix saving in the full editor. "Publish now" with new input is one save, so a person whose changes need a yes gets one request and no error after it. A save that fails after you left the page says so, and a new entry that lands after you left still gets its place.
