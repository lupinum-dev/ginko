---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
"@lupinum/ginko-docs": patch
---

Change the Markdown parser to comark 0.11. A site can use Ginko and `@lupinum/nuxt-pdf` together again: both need the same comark version.

- Pages look the same as before. A changed paragraph, list or table can be written in a slightly different form, for example `[Text](/page "Title")` for a link with a title. Unchanged blocks keep their text.
- Fix footnotes that stand side by side, such as `[^1][^2]`. Before, the first one stayed as plain text and its note was lost.
- Fix code blocks that show a footnote, such as `[^1]: Note`. Before, that line was missing on the page.
- Fix text after an opening `{` without a closing `}`. Before, it was missing on the page.
- Remove YAML aliases (`&name`, `*name`) from front matter and from the properties of a component. A small file could expand to a very large one. The build now stops with an error that names the line. Write the value again in place of the alias.
