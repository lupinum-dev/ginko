---
'@lupinum/ginko': minor
---

Remove `useGinkoLang` and the `fallback` list of items: every item and single has `lang`, the main language's tag per text shown in that language, for `:lang="item.lang.title"`. An optional text that nobody filled in is now `undefined`, not `''`.
