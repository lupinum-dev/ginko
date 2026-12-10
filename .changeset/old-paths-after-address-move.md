---
'@lupinum/ginko': patch
---

Change `ginko push`: an old path in `$redirectFrom` that the site's `redirects` forward to an address of the collection is sent as that address, so the paths of a collection's former address keep working in files. A path that leads to no address of the collection holds back its entry, and the push names the path.
