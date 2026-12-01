---
'create-ginko': patch
---

Change the templates: their RSS feeds are `feeds` lines in `ginko.config.ts`, and `modules/feeds/` and `server/middleware/*-feed.ts` are gone. A changelog feed item's title is the version itself (`4.6.0`, was `Version 4.6.0`), a feed's channel description is `seo.description`, and a release's anchor on the changelog page is its entry's name (`v4-6-0.md` gives `#v4-6-0`, as before).
