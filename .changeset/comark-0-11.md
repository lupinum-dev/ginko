---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
"@lupinum/ginko-docs": patch
---

Change the Markdown parser to comark 0.11. A site that also uses `@lupinum/nuxt-pdf` needs a nuxt-pdf version for comark 0.11: update both together, because two comark versions in one site stop its build.

- Pages look the same as before. A changed paragraph, list or table can be written in a slightly different form, for example `[Text](/page "Title")` for a link with a title. Unchanged blocks keep their text.
- Fix footnotes that stand side by side, such as `[^1][^2]`. Before, the first one stayed as plain text and its note was lost.
- Fix code blocks that show a footnote, such as `[^1]: Note`. Before, that line was missing on the page.
- Fix text after an opening `{` without a closing `}`. Before, it was missing on the page.
- Fix mermaid diagrams in a list, a quote or a component. Before, they were missing on the page.
- Fix component properties that are not valid YAML. The Studio and `ginko check` now name the line. Before, the Studio could not open the text.
- Remove YAML aliases (`*name`) from front matter and from the properties of a component. A small file could expand to a very large one. A site build stops with an error that names the line; the Studio shows a problem at the component. Write the value again in place of the alias. Data files (`.yml`) still read aliases.
