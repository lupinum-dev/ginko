---
'create-ginko': patch
---

Change the templates so that `ginko.config.ts` writes the languages and each page path as plain data, without `localized()`: a string is the same path in every language, a map names the path per language. `--locales` edits only `ginko.config.ts`.
