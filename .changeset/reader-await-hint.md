---
"@lupinum/ginko": patch
---

Change useGinko, useGinkoEntry, useGinkoQuery and useGinkoNeighbors to say "write `await` before the call" when a page reads `.value` of the promise, instead of returning undefined.
