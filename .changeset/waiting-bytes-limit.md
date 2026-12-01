---
"@lupinum/ginko": patch
"@lupinum/ginko-server": patch
---

Add a limit of 1 MiB per site for changes that wait (planned and unpublished changes); a change past it is refused until some are published or discarded, and an entry keeps at most five stopped changes.
