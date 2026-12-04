---
'@lupinum/ginko-server': patch
---

Add a limit of 6 MiB on the open requests of a site, so reading them never passes the platform's read limit.
