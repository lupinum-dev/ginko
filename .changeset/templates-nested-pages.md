---
'create-ginko': patch
---

Change the templates: the blog template's tag pages answer at `<news page>/tags/<tag>` in every language, like the other templates; the restaurant's print page is the page `menuPrint` (in `seo.noindex`), so its link works whatever the main language is; `app/routes.ts` is gone.
