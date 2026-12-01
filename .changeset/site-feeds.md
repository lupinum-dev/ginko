---
'@lupinum/ginko': minor
---

Add `feeds` to `defineSite`: an RSS feed per collection at the address you write (one path or one per language), served by `@lupinum/ginko` and written by a static build. A collection says what an item reads with `feed: { title, date, description?, authors? }`; `posts()` and `changelog()` bring their own. The channel description is `seo.description` in the main language and the channel title in the others.
