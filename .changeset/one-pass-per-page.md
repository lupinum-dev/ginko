---
"@lupinum/ginko": patch
---

Change how a page reads its content: all readers of a page (`useGinko`, facts, navigation) now share one pass over the content instead of one each. The server renders pages with many readers and much content with less work: 17.9 ms became 7.9 ms on a contact page with 17 readers.
