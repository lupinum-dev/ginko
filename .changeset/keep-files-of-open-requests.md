---
'@lupinum/ginko-server': patch
---

Fix a file that only a waiting request names being removed by the daily clean-up after 7 days. It now counts as used until the request is approved, rejected or withdrawn, also in Files; requests that are already open get this with the deploy.
