---
"@lupinum/ginko": minor
---

Add a way to move a collection to another address: change its line in `entries` and add a rule to `redirects` from the old addresses to the new ones; `ginko check` and `ginko release` no longer refuse the change, and they print the rule when it is missing.
