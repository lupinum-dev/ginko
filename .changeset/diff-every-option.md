---
"@lupinum/ginko": patch
---

Change the schema check so that a changed `profile`, `showWhen`, `askAgainWhen` or `body` gets a line in `ginko check`. A stricter Markdown `profile`, and a changed or removed `showWhen` on a field that stays required, are now refused like other stricter rules.
