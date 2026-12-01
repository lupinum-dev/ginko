---
"@lupinum/ginko": patch
"create-ginko": patch
---

Add `ginko add`, `ginko remove` and `ginko update`: they put a template feature (events, menu, blog and the others) into a site made from a template, take it out again, and show what a newer release changed in it; a new site from `--template` notes its features in ginko.features.json, and `ginko check` reports a noted feature whose brick is not in the config.
