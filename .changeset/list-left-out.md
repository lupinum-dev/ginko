---
"@lupinum/ginko-content": patch
---

Fix a list that a content file leaves out: an optional list stays missing, so its default applies and `min` does not refuse it, and a required list takes its default. A required list without a default stays `[]`. `ginko pull` writes `[]` where leaving an empty list out would give another value.
