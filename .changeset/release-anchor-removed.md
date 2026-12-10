---
'@lupinum/ginko': minor
'@lupinum/ginko-docs': minor
---

Remove `releaseAnchor` from `@lupinum/ginko/patterns`: a changelog page anchors a release by its entry's name, the part of `entry.id` after the slash, as the feed links it. A file named `v4-6-0.md` stays `#v4-6-0`; a release made in the Studio is now anchored `#4-6-0`.
