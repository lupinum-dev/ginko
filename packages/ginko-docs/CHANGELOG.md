# @lupinum/ginko-docs

## 0.21.1

### Patch Changes

- Updated dependencies [[`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723)]:
  - @lupinum/ginko@0.21.1
  - @lupinum/ginko-content@0.21.1
  - @lupinum/ginko-components@0.21.1
  - @lupinum/ginko-i18n@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.21.0
  - @lupinum/ginko-components@0.21.0
  - @lupinum/ginko-content@0.21.0
  - @lupinum/ginko-i18n@0.21.0

## 0.20.0

### Minor Changes

- [#189](https://github.com/lupinum-dev/ginko/pull/189) [`fc18817`](https://github.com/lupinum-dev/ginko/commit/fc188170866260a09c91dc622cbb9effe5b72efa) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.11. A site that also uses `@lupinum/nuxt-pdf` needs a nuxt-pdf version for comark 0.11: update both together, because two comark versions in one site stop its build.
  
  - Pages look the same as before. A changed paragraph, list or table can be written in a slightly different form, for example `[Text](/page "Title")` for a link with a title. Unchanged blocks keep their text.
  - Fix footnotes that stand side by side, such as `[^1][^2]`. Before, the first one stayed as plain text and its note was lost.
  - Fix code blocks that show a footnote, such as `[^1]: Note`. Before, that line was missing on the page.
  - Fix text after an opening `{` without a closing `}`. Before, it was missing on the page.
  - Fix mermaid diagrams in a list, a quote or a component. Before, they were missing on the page.
  - Fix component properties that are not valid YAML. The Studio and `ginko check` now name the line. Before, the Studio could not open the text.
  - Remove YAML aliases (`*name`) from front matter and from the properties of a component. A small file could expand to a very large one. A site build stops with an error that names the line; the Studio shows a problem at the component. Write the value again in place of the alias. Data files (`.yml`) still read aliases.

### Patch Changes

- [#188](https://github.com/lupinum-dev/ginko/pull/188) [`a325236`](https://github.com/lupinum-dev/ginko/commit/a325236d8125c7c98df307fa9d251a44162c183b) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the side navigation of long docs: it now scrolls to the entry of the current page.
- Updated dependencies [[`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73), [`fc18817`](https://github.com/lupinum-dev/ginko/commit/fc188170866260a09c91dc622cbb9effe5b72efa), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`e7917a3`](https://github.com/lupinum-dev/ginko/commit/e7917a3a4416400fc8ba278396aabee4ee99a784), [`7eac8ea`](https://github.com/lupinum-dev/ginko/commit/7eac8ea66a0c81b2c86467593013ee3c09f60101), [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73), [`7eac8ea`](https://github.com/lupinum-dev/ginko/commit/7eac8ea66a0c81b2c86467593013ee3c09f60101), [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73), [`2497cfa`](https://github.com/lupinum-dev/ginko/commit/2497cfa7dacbbc79bae7b64d20a537830ac3d7cd), [`482def9`](https://github.com/lupinum-dev/ginko/commit/482def914442cf6e5ff5e36fd4f73df09f6e20a8), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`583be33`](https://github.com/lupinum-dev/ginko/commit/583be3333f6518a411824e75a2b615d3c89d2055), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7)]:
  - @lupinum/ginko@0.20.0
  - @lupinum/ginko-content@0.20.0
  - @lupinum/ginko-components@0.20.0
  - @lupinum/ginko-i18n@0.20.0

## 0.19.2

### Patch Changes

- [#170](https://github.com/lupinum-dev/ginko/pull/170) [`55b2eb5`](https://github.com/lupinum-dev/ginko/commit/55b2eb5a3f75bbaa3f38a4da2d5816d2242d8bf5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the docs search and the phone menu.
  
  - The search dialog says that it is loading, or that the search could not be loaded, with a button to try again. Before, it said "No results".
  - Hits of a blog or a changelog at another address than `/blog` and `/changelog` get their group label.
  - Tab no longer leaves the open phone menu for the page behind it. The menu is a modal dialog now, with its own close button.

- [#172](https://github.com/lupinum-dev/ginko/pull/172) [`c98dbcc`](https://github.com/lupinum-dev/ginko/commit/c98dbcca4b3dfdcd4f35cb04d6f76a1038cda7e5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the contrast of the `green` preset in light mode: links and filled buttons use a darker green (4.9:1 instead of 3.4:1).
- Updated dependencies [[`b060858`](https://github.com/lupinum-dev/ginko/commit/b06085891f6ed681d67f64b5b872a9b8d8b94b66), [`f654c96`](https://github.com/lupinum-dev/ginko/commit/f654c96d83deb611ec80c7ec99b8b262a88a1e9d), [`7ac4ed7`](https://github.com/lupinum-dev/ginko/commit/7ac4ed7022136c141509ec5da7e02e93a070ed72), [`7dc1cb0`](https://github.com/lupinum-dev/ginko/commit/7dc1cb0eedba6da9f61ab8b8a40bfd1f980e6269), [`634aab7`](https://github.com/lupinum-dev/ginko/commit/634aab7e2c8259dfd08658b4579cb0e6b5a558c2), [`b3db457`](https://github.com/lupinum-dev/ginko/commit/b3db457c65291931c638808a5c85263ea64a65be), [`55b2eb5`](https://github.com/lupinum-dev/ginko/commit/55b2eb5a3f75bbaa3f38a4da2d5816d2242d8bf5), [`003901a`](https://github.com/lupinum-dev/ginko/commit/003901aa7af83b4e4e646fa4edbbfd61e1826f2b)]:
  - @lupinum/ginko@0.19.2
  - @lupinum/ginko-i18n@0.19.2
  - @lupinum/ginko-components@0.19.2
  - @lupinum/ginko-content@0.19.2

## 0.19.1

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.19.1
  - @lupinum/ginko-components@0.19.1
  - @lupinum/ginko-content@0.19.1
  - @lupinum/ginko-i18n@0.19.1

## 0.19.0

### Minor Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove the `ginkoDocs.brick` option and `docsCollection({ brick })`: the layer serves every docs collection by its own key, and the "Parent page" field points at its own brick.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the page icon and the start page feature icon to `format: 'icon'`: the Studio shows an icon picker, a text that is no icon name is refused, and a name with another prefix such as `docs:github` stays accepted as written.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `v-ginko` marks to the docs pages, posts, releases and the start page, so the Studio's website view outlines them.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the docs bricks to patterns: `extend(changelogCollection(), { preview: 'changelog' })` changes one, the address of the docs and of a post is a line in `entries` (`docs: '/docs/[slug]'`, `posts: '/blog/[slug]'`), and the options `locales`, `base` and `source` are gone (`studio.bricks` says where a brick lives); the stored model of each brick stays the same. Remove `homePages`, `blogPages` and `changelogPages`, which gave paths with the language prefix that `defineSite` refuses: write `home: '/'`, `blog: '/blog'` and `changelog: '/changelog'` in `pages`. The type `DocsSource` is gone.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the docs kit's reads to the awaited readers: a post's `authors` are the author entries, and `useDocsBlog` no longer has `authorsOf`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add several docs collections per site: every `docsCollection` (any key, with its line in `entries`) gets its own address, side navigation, search area and header link, named by its `label`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the keys of a content file that are no fields to start with `$`: `$draft: true` and `$redirectFrom` replace `draft` and `redirectFrom` (now free field names), an unknown `$` key is an error, `$publishAt: 2026-12-01T09:00` puts an entry online at a time in the site's time zone while a date field in the future no longer hides it, a collection may name its date field in `publishedOn` (the posts and changelog patterns do, and `ginko check` notes a date that does not fit `$publishAt`), `ginko check` notes each entry whose `$publishAt` is still to come (it needs a build that day), and an entry's `data` no longer carries `draft` or `redirectFrom`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `releaseAnchor` from `@lupinum/ginko/patterns`: a changelog page anchors a release by its entry's name, the part of `entry.id` after the slash, as the feed links it. A file named `v4-6-0.md` stays `#v4-6-0`; a release made in the Studio is now anchored `[#4](https://github.com/lupinum-dev/ginko/issues/4)-6-0`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a site to state what Ginko guessed before: a collection needs `listing: { title }` and, with more than one language, `untranslated: 'hide' | 'fallback'`; a navigation tree is `tree: { parent }`, with `label` and `badge` naming the fields of its short name and badge; a file brick names its text field with `body`; a brick without pages names the page its preview opens with `preview` (patterns through `extend`, which also takes `listing` and `untranslated`); every site states its week in day keys, `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`, in place of `firstDayOfWeek`; task ids are checked, a collection has at most one `f.slug`, `timeZone` and `locales` have no default, a table with fixed rows is `f.rows(label, { rows: 'weekdays' | 'workdays' | [{ key, label }], fields })`, stored as one object per row (`{ mo: { … } }`), a removed row named in `retired` as `'brick.field.row': { drop: true }` (also a workday that leaves `week`) in place of a list with `min = max` and `unique` (`unique` stays on lists, where two rows may not share that column's value), and the stored model carries `format: 2`, so site and platform must run the same Ginko.

### Patch Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `DocsIcon` to draw a Lucide icon from the bundle when the build did not see its name, such as one picked in the Studio after the build.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the build warning "is not in an installed Iconify set" for every icon of a site's own Nuxt Icon collection (`icon.customCollections`).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the docs search: its dialog loads when it is first opened, so every docs page loads about 4 kB less script.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the phone navigation of the docs closing when a section tab is chosen: the sheet inside a site's layout and the menu of the standalone header stay open and show the pages of that section.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the build warnings of the docs layer about a missing blog, changelog or post page: they now name the line to write in the site file (`blog: '/blog'` in `pages`, `posts: '/blog/[slug]'` in `entries`).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the stored end of an entry from `visible: { mode: 'until', … }` to `showUntil: { field, plusDays?, thenDelete? }`, the shape the site file writes, and remove `mode: 'always'` and the `Visibility` type.
- Updated dependencies [[`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82)]:
  - @lupinum/ginko@0.19.0
  - @lupinum/ginko-content@0.19.0
  - @lupinum/ginko-components@0.19.0
  - @lupinum/ginko-i18n@0.19.0

## 0.18.0

### Patch Changes

- [#138](https://github.com/lupinum-dev/ginko/pull/138) [`661531d`](https://github.com/lupinum-dev/ginko/commit/661531de2c827fd8db0b3f1a68021f29a54987d9) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the tabs above the side navigation of a docs site with four or more tabs: a button names the active tab and opens the list of all tabs, instead of one row of cut-off names.
- Updated dependencies [[`05c6945`](https://github.com/lupinum-dev/ginko/commit/05c69459b076ca87e9fee376098c10f3b15f66f7), [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c), [`ed2eb8e`](https://github.com/lupinum-dev/ginko/commit/ed2eb8ebc757f20bbfee8077fc6a3ecc690c38e5), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808), [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c), [`103d424`](https://github.com/lupinum-dev/ginko/commit/103d4243c63e3ad0e9507a9efb0173eb1b3b4573), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808), [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808)]:
  - @lupinum/ginko@0.18.0
  - @lupinum/ginko-components@0.18.0
  - @lupinum/ginko-content@0.18.0
  - @lupinum/ginko-i18n@0.18.0

## 0.17.1

### Patch Changes

- Updated dependencies [[`fabcaa6`](https://github.com/lupinum-dev/ginko/commit/fabcaa6095a9364995aab0e8f9d42f82c9e6cdaf)]:
  - @lupinum/ginko@0.17.1
  - @lupinum/ginko-components@0.17.1
  - @lupinum/ginko-content@0.17.1
  - @lupinum/ginko-i18n@0.17.1

## 0.17.0

### Patch Changes

- [#125](https://github.com/lupinum-dev/ginko/pull/125) [`96bf45b`](https://github.com/lupinum-dev/ginko/commit/96bf45b0f9de6647449b6624bbd684ddd7f1ef09) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.9 and math to KaTeX 0.19 (a site that installs `katex` itself needs `^0.19.1`); bare URLs and domains in text still become links.
- Updated dependencies [[`96bf45b`](https://github.com/lupinum-dev/ginko/commit/96bf45b0f9de6647449b6624bbd684ddd7f1ef09), [`c309803`](https://github.com/lupinum-dev/ginko/commit/c3098032b6ee20d9fd9132f7a97e95d0194ece0d)]:
  - @lupinum/ginko@0.17.0
  - @lupinum/ginko-content@0.17.0
  - @lupinum/ginko-components@0.17.0
  - @lupinum/ginko-i18n@0.17.0

## 0.16.5

### Patch Changes

- Updated dependencies [[`9f3b9d7`](https://github.com/lupinum-dev/ginko/commit/9f3b9d73943446611c32a89086d26e93f6e77913)]:
  - @lupinum/ginko-i18n@0.16.5
  - @lupinum/ginko-components@0.16.5
  - @lupinum/ginko@0.16.5
  - @lupinum/ginko-content@0.16.5

## 0.16.4

### Patch Changes

- [#114](https://github.com/lupinum-dev/ginko/pull/114) [`423e001`](https://github.com/lupinum-dev/ginko/commit/423e001a84473f31dc70478370adcc230b835581) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the blog feeds of the docs layer (`/blog/rss.xml` and `/<locale>/blog/rss.xml`) answering 404 in a production build of a site that has its own `app/pages` folder.
- Updated dependencies [[`423e001`](https://github.com/lupinum-dev/ginko/commit/423e001a84473f31dc70478370adcc230b835581)]:
  - @lupinum/ginko-i18n@0.16.4
  - @lupinum/ginko-components@0.16.4
  - @lupinum/ginko@0.16.4
  - @lupinum/ginko-content@0.16.4

## 0.16.3

### Patch Changes

- Updated dependencies [[`e4c1939`](https://github.com/lupinum-dev/ginko/commit/e4c193936874683ab2010174e43028d9d3d65175)]:
  - @lupinum/ginko@0.16.3
  - @lupinum/ginko-components@0.16.3
  - @lupinum/ginko-content@0.16.3
  - @lupinum/ginko-i18n@0.16.3

## 0.16.2

### Patch Changes

- Updated dependencies [[`715100e`](https://github.com/lupinum-dev/ginko/commit/715100e769879fdf98e65cd84f157ca03cc27dcf)]:
  - @lupinum/ginko-components@0.16.2
  - @lupinum/ginko-content@0.16.2
  - @lupinum/ginko@0.16.2
  - @lupinum/ginko-i18n@0.16.2

## 0.16.1

### Patch Changes

- Updated dependencies [[`f725055`](https://github.com/lupinum-dev/ginko/commit/f7250554f1c5d1830ab760dbeb29a1e43cb4e211)]:
  - @lupinum/ginko@0.16.1
  - @lupinum/ginko-components@0.16.1
  - @lupinum/ginko-content@0.16.1
  - @lupinum/ginko-i18n@0.16.1

## 0.16.0

### Patch Changes

- Updated dependencies [[`d207ad7`](https://github.com/lupinum-dev/ginko/commit/d207ad799be1eb09b70734673578feb5ca5b75c8)]:
  - @lupinum/ginko@0.16.0
  - @lupinum/ginko-components@0.16.0
  - @lupinum/ginko-content@0.16.0
  - @lupinum/ginko-i18n@0.16.0

## 0.15.1

### Patch Changes

- [#100](https://github.com/lupinum-dev/ginko/pull/100) [`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change dependencies to their latest non-major versions: new sites start on Nuxt 4.6.3, which fixes a security issue where dot segments in a request path bypass server middleware and route rules (GHSA-9v7c-q64q-vv33), and the packages require `@nuxt/kit` 4.6.3, `shiki` 4.6 and current icon sets. Existing sites should update `nuxt` to 4.6.3 too.
- Updated dependencies [[`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7), [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b), [`f237499`](https://github.com/lupinum-dev/ginko/commit/f237499e22f93bd33f34436bc835eb09ad447e13), [`498fe18`](https://github.com/lupinum-dev/ginko/commit/498fe1854ee30c99cae12e370aef82df0040f8d4), [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b)]:
  - @lupinum/ginko@0.15.1
  - @lupinum/ginko-components@0.15.1
  - @lupinum/ginko-content@0.15.1
  - @lupinum/ginko-i18n@0.15.1

## 0.15.0

### Minor Changes

- [#92](https://github.com/lupinum-dev/ginko/pull/92) [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `ginkoDocs: { brick }` option (with `docsCollection({ brick })`), so a site can name its docs brick otherwise than `docs`, for example `wissen`.

### Patch Changes

- Updated dependencies [[`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22), [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22)]:
  - @lupinum/ginko@0.15.0
  - @lupinum/ginko-content@0.15.0
  - @lupinum/ginko-components@0.15.0
  - @lupinum/ginko-i18n@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`1140222`](https://github.com/lupinum-dev/ginko/commit/11402224fcc89dc2488cfb081eb41fd9376091c3)]:
  - @lupinum/ginko@0.14.0
  - @lupinum/ginko-components@0.14.0
  - @lupinum/ginko-content@0.14.0
  - @lupinum/ginko-i18n@0.14.0

## 0.13.0

### Minor Changes

- [#88](https://github.com/lupinum-dev/ginko/pull/88) [`1fd53a1`](https://github.com/lupinum-dev/ginko/commit/1fd53a1524d9b5301ebf444982ccb5654b714b37) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Studio to one way of saving on every site: Speichern never puts anything online, and Veröffentlichen does.
  
  For editors: a new entry starts as a draft, and Speichern on an entry or a single page that is online (Startseite, Preise, Öffnungszeiten) keeps the change as unpublished changes. "Veröffentlichen …" puts it online now or at a time, "Verwerfen" goes back to the version on the website, and an entry of a collection can still go back to a draft. Today lists what waits, with a Veröffentlichen button. A task on Today (for example "Heute geschlossen") has Veröffentlichen as its main button, so it still goes online with one press; its Speichern keeps the change unpublished. Moves in the navigation tree still go online at once. An AI assistant connected to the site also saves without publishing, unless you ask it to publish.
  
  For site developers: remove `drafts` from `collection()` and `docsCollection()`; it is no longer an option. Schemas released with `drafts: true` or `drafts: false` still load and release. A file collection that lists its entries newest first by a date now always leaves out entries dated after the build day (before, only with `drafts: true`).

### Patch Changes

- Updated dependencies [[`1fd53a1`](https://github.com/lupinum-dev/ginko/commit/1fd53a1524d9b5301ebf444982ccb5654b714b37)]:
  - @lupinum/ginko@0.13.0
  - @lupinum/ginko-content@0.13.0
  - @lupinum/ginko-components@0.13.0
  - @lupinum/ginko-i18n@0.13.0

## 0.12.0

### Minor Changes

- [#86](https://github.com/lupinum-dev/ginko/pull/86) [`8d0c4c0`](https://github.com/lupinum-dev/ginko/commit/8d0c4c01e7ba2eaf715e917b2c031c5ffef7d120) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change docs pages stored on the platform to show no "Edit this page" link to the Studio by default; set `docs.studioEditLink: true` in `app.config.ts` to keep it.

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.12.0
  - @lupinum/ginko-components@0.12.0
  - @lupinum/ginko-content@0.12.0
  - @lupinum/ginko-i18n@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [[`474281a`](https://github.com/lupinum-dev/ginko/commit/474281aba38171c9d8df8f5f1a90e9ed4c667c29), [`cb0c1fc`](https://github.com/lupinum-dev/ginko/commit/cb0c1fcec6235e99ecd71254b46b265ff84286f6)]:
  - @lupinum/ginko@0.11.0
  - @lupinum/ginko-components@0.11.0
  - @lupinum/ginko-content@0.11.0
  - @lupinum/ginko-i18n@0.11.0

## 0.10.1

### Patch Changes

- Updated dependencies [[`6ffd497`](https://github.com/lupinum-dev/ginko/commit/6ffd497242142a17656c8b7d0831c8b15351cd45), [`c5aebca`](https://github.com/lupinum-dev/ginko/commit/c5aebcaa82694154ce3e6d141297bc45feaca130)]:
  - @lupinum/ginko@0.10.1
  - @lupinum/ginko-components@0.10.1
  - @lupinum/ginko-content@0.10.1
  - @lupinum/ginko-i18n@0.10.1

## 0.10.0

### Patch Changes

- Updated dependencies [[`6bd8ca6`](https://github.com/lupinum-dev/ginko/commit/6bd8ca6f2020017a09e66dd41d253ee52a9fd338), [`a824888`](https://github.com/lupinum-dev/ginko/commit/a824888e0bb0c186847d39215da54c7c73766799), [`c9f4d4d`](https://github.com/lupinum-dev/ginko/commit/c9f4d4d6642a0555d2ad8df4dc7a28b582390ffe), [`f71856e`](https://github.com/lupinum-dev/ginko/commit/f71856e00a12f9847982c1c2c12ed64a651d4171), [`7ec1afc`](https://github.com/lupinum-dev/ginko/commit/7ec1afc6685a7a16d86c7ad6c511729e4b07c2d9), [`1b23cbe`](https://github.com/lupinum-dev/ginko/commit/1b23cbe5ad6c20d595ac24d1f8fb3b6e826e0575)]:
  - @lupinum/ginko@0.10.0
  - @lupinum/ginko-components@0.10.0
  - @lupinum/ginko-content@0.10.0
  - @lupinum/ginko-i18n@0.10.0

## 0.9.0

### Minor Changes

- [#59](https://github.com/lupinum-dev/ginko/pull/59) [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.8: heading anchors stay the same, and a code block without a code component now has `data-language` instead of `language`.

- [#64](https://github.com/lupinum-dev/ginko/pull/64) [`409df79`](https://github.com/lupinum-dev/ginko/commit/409df791c869eefcdaa91c209cb2aa9b7e5411e9) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change docs pages (`docsCollection`) and the free pages of the starter templates to use drafts: on the platform, Speichern on a live page keeps the change unpublished until Veröffentlichen; pass `drafts: false` to `docsCollection` to keep one-step saving.

### Patch Changes

- [#63](https://github.com/lupinum-dev/ginko/pull/63) [`1fd5e90`](https://github.com/lupinum-dev/ginko/commit/1fd5e90582543baefb7729f61155156b9c6297d8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the docs side navigation to read its tabs and sections through Ginko's shared navigation rules, which the Studio's new navigation tree uses too; the navigation it shows stays the same.
- Updated dependencies [[`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80), [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80), [`1fd5e90`](https://github.com/lupinum-dev/ginko/commit/1fd5e90582543baefb7729f61155156b9c6297d8), [`b78c0a8`](https://github.com/lupinum-dev/ginko/commit/b78c0a8370390043eb9b83147a6f5feb6eab028d), [`b78c0a8`](https://github.com/lupinum-dev/ginko/commit/b78c0a8370390043eb9b83147a6f5feb6eab028d)]:
  - @lupinum/ginko@0.9.0
  - @lupinum/ginko-content@0.9.0
  - @lupinum/ginko-components@0.9.0
  - @lupinum/ginko-i18n@0.9.0

## 0.8.0

### Patch Changes

- [#57](https://github.com/lupinum-dev/ginko/pull/57) [`99aef44`](https://github.com/lupinum-dev/ginko/commit/99aef444f2788c3e9de98fce5ff4c2f2c248c96c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix lists in docs texts losing their bullets and numbers on sites with Tailwind's reset.
- Updated dependencies [[`5d6522a`](https://github.com/lupinum-dev/ginko/commit/5d6522ae3c6ab9059c8d0d4d8218aa60d2738fe5)]:
  - @lupinum/ginko@0.8.0
  - @lupinum/ginko-components@0.8.0
  - @lupinum/ginko-content@0.8.0
  - @lupinum/ginko-i18n@0.8.0

## 0.7.0

### Minor Changes

- [#48](https://github.com/lupinum-dev/ginko/pull/48) [`b018582`](https://github.com/lupinum-dev/ginko/commit/b018582cb88c4b49f7a770e2f26a857ed9df2703) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `navTitle` (a short title for the navigation, breadcrumbs and previous/next links) and `navExtras: false` (no Tab, Badge, Icon) to docs pages; docs fields get German, English, Spanish and French labels in a "Navigation" group.

### Patch Changes

- [#48](https://github.com/lupinum-dev/ginko/pull/48) [`b018582`](https://github.com/lupinum-dev/ginko/commit/b018582cb88c4b49f7a770e2f26a857ed9df2703) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the docs theme defaults overriding a site's Tailwind 4 `@theme`: they now sit in `@layer theme`, so on a Tailwind site without its own fonts the docs use Tailwind's font stacks instead of Inter.
- Updated dependencies [[`0441339`](https://github.com/lupinum-dev/ginko/commit/0441339dcfe4ac4eb91f25507356f4b0bf0efbe3), [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400), [`2130302`](https://github.com/lupinum-dev/ginko/commit/2130302340e8a2eeef38d133dfa8c6190d96e65e), [`7f7247d`](https://github.com/lupinum-dev/ginko/commit/7f7247d40c0d5efe43c4aacaadf169a27f5516f4), [`7f7247d`](https://github.com/lupinum-dev/ginko/commit/7f7247d40c0d5efe43c4aacaadf169a27f5516f4), [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400), [`b018582`](https://github.com/lupinum-dev/ginko/commit/b018582cb88c4b49f7a770e2f26a857ed9df2703), [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400), [`b35884f`](https://github.com/lupinum-dev/ginko/commit/b35884fbf408f09aeb58b1c31ca5aa1e8b7b7175)]:
  - @lupinum/ginko@0.7.0
  - @lupinum/ginko-components@0.7.0
  - @lupinum/ginko-content@0.7.0
  - @lupinum/ginko-i18n@0.7.0

## 0.6.7

### Patch Changes

- [#43](https://github.com/lupinum-dev/ginko/pull/43) [`ad2fb20`](https://github.com/lupinum-dev/ginko/commit/ad2fb208dd4e27c82944c60f781f3ba2f16a159d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add site search for platform content: on a site with platform bricks, `/__ginko/search/<locale>.json` (the docs search box and `search_docs`) is built from the published content and renewed like a page, so a page published in the Studio is found within a minute. Expired entries are left out.
- Updated dependencies [[`ad2fb20`](https://github.com/lupinum-dev/ginko/commit/ad2fb208dd4e27c82944c60f781f3ba2f16a159d)]:
  - @lupinum/ginko@0.6.7
  - @lupinum/ginko-components@0.6.7
  - @lupinum/ginko-content@0.6.7
  - @lupinum/ginko-i18n@0.6.7

## 0.6.6

### Patch Changes

- [#41](https://github.com/lupinum-dev/ginko/pull/41) [`3b67f9f`](https://github.com/lupinum-dev/ginko/commit/3b67f9fc2477808c4fb74580b0bfd14bd77bc094) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a slow check on request paths: a URL ending in thousands of slashes no longer keeps the site's server busy for seconds.
- Updated dependencies [[`3b67f9f`](https://github.com/lupinum-dev/ginko/commit/3b67f9fc2477808c4fb74580b0bfd14bd77bc094)]:
  - @lupinum/ginko@0.6.6
  - @lupinum/ginko-components@0.6.6
  - @lupinum/ginko-content@0.6.6
  - @lupinum/ginko-i18n@0.6.6

## 0.6.5

### Patch Changes

- Updated dependencies [[`db38050`](https://github.com/lupinum-dev/ginko/commit/db380506aa6375d0408a4881fee4e382b54ee9c4)]:
  - @lupinum/ginko@0.6.5
  - @lupinum/ginko-components@0.6.5
  - @lupinum/ginko-content@0.6.5
  - @lupinum/ginko-i18n@0.6.5

## 0.6.4

### Patch Changes

- Updated dependencies [[`02628b2`](https://github.com/lupinum-dev/ginko/commit/02628b2b2329bc769d9dfd0c358837afdb4d2af6)]:
  - @lupinum/ginko@0.6.4
  - @lupinum/ginko-components@0.6.4
  - @lupinum/ginko-content@0.6.4
  - @lupinum/ginko-i18n@0.6.4

## 0.6.3

### Patch Changes

- [#34](https://github.com/lupinum-dev/ginko/pull/34) [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `idPrefix` to `GinkoMarkdown`: it puts a prefix before every id and `#` link of one body, so a page that shows several bodies has no duplicate ids. The docs changelog uses it with each release's anchor.
- Updated dependencies [[`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6), [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6), [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6)]:
  - @lupinum/ginko@0.6.3
  - @lupinum/ginko-components@0.6.3
  - @lupinum/ginko-content@0.6.3
  - @lupinum/ginko-i18n@0.6.3

## 0.6.2

### Patch Changes

- Updated dependencies [[`d082b85`](https://github.com/lupinum-dev/ginko/commit/d082b856851dabbf1d02d06d2d5796c50a3f825d)]:
  - @lupinum/ginko@0.6.2
  - @lupinum/ginko-components@0.6.2
  - @lupinum/ginko-content@0.6.2
  - @lupinum/ginko-i18n@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [[`f13ccdb`](https://github.com/lupinum-dev/ginko/commit/f13ccdbeeb6bc9eb84162ba25ceeacfe0fb3267e)]:
  - @lupinum/ginko@0.6.1
  - @lupinum/ginko-components@0.6.1
  - @lupinum/ginko-content@0.6.1
  - @lupinum/ginko-i18n@0.6.1

## 0.6.0

### Patch Changes

- [#28](https://github.com/lupinum-dev/ginko/pull/28) [`3246028`](https://github.com/lupinum-dev/ginko/commit/3246028d0b767801950f6f54f49e7edddd204143) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the first release of a template or a docs home on the platform: every required field of a single now has a default (or is optional), so the platform can create its entry.
- Updated dependencies [[`ee8c8a9`](https://github.com/lupinum-dev/ginko/commit/ee8c8a982a64ee15a1cab906b7a3b58fe8c686e6)]:
  - @lupinum/ginko@0.6.0
  - @lupinum/ginko-components@0.6.0
  - @lupinum/ginko-content@0.6.0
  - @lupinum/ginko-i18n@0.6.0

## 0.5.0

### Minor Changes

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add public ways to customize the docs: `<DocsShell>` for a site's own pages in the docs frame, the override points `DocsPageEnd` and `DocsSidebarEnd`, and `docs: { search: false }`.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a docs frame for sites that embed the docs in their own layout: no framed panel, the search above the navigation, a phone bar with the navigation as a sheet, and `--docs-gutter` to line the docs up with the site's container.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `homePages({ locales })` to `@lupinum/ginko-docs/config`: the start page by locale, with the main locale at `/`.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the docs layer to draw icons itself instead of with @nuxt/icon: pages outside the docs no longer download an icon library (about 16 KB gzip less on every page of a site that embeds the docs), and docs pages load only the icons they use. Icon names work as before (any installed Iconify set). The build finds them in your Markdown front matter and component attributes (not in prose or code blocks), in YAML and JSON content, in `app.config.ts` and in your own `app/` components (`<Icon name="lucide:x" />`); it reads all locales and ignores commented-out code. A name built at runtime (a variable) is not found, so write it once as a literal; a name that is not installed logs one build warning with its file. A site's own `@nuxt/icon` still wins over the layer's `Icon`. Remove the `icon` options from your nuxt.config if you set any. The icon hints in the editor now say "needs a global Icon component".

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add route links outside Markdown: the start page's buttons and cards, `nav`, `footer.links` and `banner.href` take `$docs.<page>` and `$page.<key>`, which lead to the page in the reader's language.

- [#24](https://github.com/lupinum-dev/ginko/pull/24) [`c28d1e3`](https://github.com/lupinum-dev/ginko/commit/c28d1e3e4ba1e558f8c71d7b69961f7474a221d1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `source: 'platform'` to docsCollection, docsHome, blogCollections and changelogCollection, so docs content can be edited in Ginko Studio; the default stays `'files'`.

### Patch Changes

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `breadcrumbJsonLd(steps, siteUrl)` to `@lupinum/ginko`: a JSON-LD BreadcrumbList from steps with `title` and `path`, such as the nodes of `useGinkoBreadcrumbs` (templates/_features/site/app/composables/usePageSeo.ts uses it).

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the 404 page's main-language link ignoring the site's i18n strategy, and name the language in the reader's language

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the focus ring of the default theme in light mode: emerald-700 instead of emerald-500, 5.5:1 against the page instead of 2.5:1.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix layout shift on first load of a docs page: the standalone layout preloads Inter, so text no longer re-wraps when the font arrives.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add French texts to the docs layer.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the "not translated" note in the language menu: screen readers read it in the page's language. An empty changelog now says where to add releases.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix English fallback text on translated docs pages being read in the page language, and add a link to the main-language page on a docs 404 under another language

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add CollectionPage JSON-LD and a description to the changelog page, and CollectionPage JSON-LD to the blog list.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix tables with three columns on phones narrower than 360 px: the last column keeps its width and the table scrolls, instead of showing a few letters per line.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix docs tables, the home feature list and the install box on phones.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the phone header and menu of the docs layer: the light/dark button stays in the header, and the menu lists the languages as links at its top, one tap each.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the JSON-LD of a blog post from Article to BlogPosting, built by `postJsonLd` of `@lupinum/ginko/basics`, with the post's tags as keywords.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix route links outside Markdown (nav, footer, banner, start page): they lead to the main-language page when the current language has no such doc, instead of a raw `$docs…` address.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the docs layer adding a second blog, blog feed or changelog at /blog and /changelog to a site that has its own: it now adds them only at the address of your posts and changelog and only when you have no page there.
  
  A changelog page needs `changelog: changelogPages({ locales })` in `pages` (or a `route` on the changelog brick); without an address the build warns once and the layer adds no changelog. The layer now decides after all of your pages are known, so a page that the page-paths module moves to `/blog` also counts as yours, and its links to the blog and changelog follow the addresses you configured.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix short tables in the docs ending before the edge of their frame: the rows and the header now fill it.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a note to the language menu for a language that has no version of the page: "Not translated: opens the start page".

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix wide tables, long titles and the previous and next links making docs pages scroll or squeeze text on phones

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change Markdown refs in page state to carry no table of contents: read `toc` from the loaded text, `(await useGinkoMarkdown(() => entry.value.data.body)).value?.toc`.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `releaseAnchor(version)` to `@lupinum/ginko/basics`: the anchor of a release on a changelog page (`4.6.0` → `v4-6-0`). The changelog page of `@lupinum/ginko-docs` and the changelog feature of the templates (templates/_features/changelog/app/composables/useChangelog.ts, server/middleware/changelog-feed.ts) use it, so both keep the same public addresses.
- Updated dependencies [[`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`c28d1e3`](https://github.com/lupinum-dev/ginko/commit/c28d1e3e4ba1e558f8c71d7b69961f7474a221d1), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991)]:
  - @lupinum/ginko@0.5.0
  - @lupinum/ginko-components@0.5.0
  - @lupinum/ginko-content@0.5.0
  - @lupinum/ginko-i18n@0.5.0

## 0.4.0

### Minor Changes

- [`ea2ea13`](https://github.com/lupinum-dev/ginko/commit/ea2ea133997f2011ad0d43f77a0f1dc75605923e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add Ginko 0.4, the first release: one content system for Nuxt websites, from Markdown files in Git to a hosted platform.
  
  Owners, staff and AI agents edit the same content. All seven packages release together under one version. It starts at 0.4 because `@lupinum/ginko-content` and `@lupinum/ginko-docs` already published an older, unrelated line up to 0.3. Until 1.0, a minor version (0.4 → 0.5) may contain breaking changes; the changelog names each one and how to update.
  
  Requirements: Node 22.18+, 24 or 26, and Nuxt 4.6+ or Nuxt 5 (tested on its nightly until it is released). Start a site with `npm create ginko@latest my-site`; the documentation explains every step.
  
  **Public API**
  
  - `@lupinum/ginko`: `defineSite`, `single`, `collection`, `f`, `defineComponents`, `formatMoney`, `plainText`, `safeHref`, `startOfWeek` and the documented types. Imported, not auto-imported.
  - `@lupinum/ginko/nuxt`: the module, the `useGinko*` composables (everything that needs a Nuxt app starts with `useGinko`), `<GinkoMarkdown>` and `<GinkoImage>`. `@lupinum/ginko/vue`: `<GinkoMarkdown>` for any Vue app. `@lupinum/ginko/search`: `loadIndex` and `search`.
  - `@lupinum/ginko/internal` and `@lupinum/ginko/internal/search` are for Ginko's own packages and have no stability promise.
  - The `ginko` CLI: `check [--offline]`, `release` and `export [folder]`, plus `--version`. Every command run prints one JSON line, `{ "ok": true, … }` or `{ "ok": false, "error": { code, message } }` (`--help` and `--version` print plain text), and ends with exit code 0 (ok), 1 (fix the code), 2 (usage), 3 (platform unreachable, retry) or 4 (key not allowed). CI deploys the site only when `release` prints `"deploy": true` (a superseded run exits 0 with `"deploy": false`). The CLI reads `GINKO_PLATFORM` (or `NUXT_PUBLIC_GINKO_PLATFORM`), `GINKO_KEY`, `GINKO_COMMIT` (or `GITHUB_SHA`), `GINKO_BRANCH` and `GINKO_REMOTE`; it does not read `.env` files. `ginko-i18n --json` uses the same output shape, error codes (`USAGE`, `INVALID`) and exit codes.
  - Config names: `f.ref` (one entry) and `f.refs` (several); `visible: { mode: 'until', field, days?, deleteExpired? }`; prefill tokens `@today`, `@workWeek`, `@nextWorkWeek`; `firstDayOfWeek`, `linkCheck`, `untranslated`, `maxBytes`, `Migration.compute`, `retired` rule `{ drop: true }`. Options and defaults are typed per field, and an unknown top-level key fails the build.
  - Markdown components: `embed`, `frame` (`none`, `card`, `border`, …), `background` (`none`, `muted`, `tint`), `appearance` (`quiet`, `tint`), `quiz-question{mode}`, `code-tree{file}`.
  
  **Content (`@lupinum/ginko`, `@lupinum/ginko-content`)**
  
  - One text format: Markdown (comark 0.7) everywhere, with field profiles that limit what a field may contain. Footnotes, emoji, alerts, Shiki code, task lists, route links (`$blog.my-post`), reusable snippets and heading anchors.
  - Data files: YAML and JSON (one file, one entry) and CSV (one file, many entries), checked against the field schema; every error names the file and field, and the line for CSV rows and unreadable files. Entries with `draft: true` stay out of production builds.
  - Query engine in the site, over the loaded bundle: `where`, `order`, `limit`, pagination with totals, field selection, `include` for references, previous/next and facet counts.
  - References (`f.ref`, `f.refs`), navigation trees and breadcrumbs, and a URL for every entry in every language; two entries on one URL fail the build.
  - Link check before any HTML exists: route links, anchors, snippets and redirected paths, in the build, the dev terminal, `ginko check` and the agent tools. On the platform a save, a new entry or a scheduled publish that adds a broken link is stopped, and History says why. External links are checked on request (`linkCheck.external`), at build and in `ginko check` (never in dev), with a 7-day cache.
  - Images: WebP copies at 480, 960 and 1600 px, made at upload on the platform and at build for files. `<GinkoImage>` and Markdown images get `srcset` and `sizes`.
  - Redirects from `redirectFrom` (301) and site rules in `redirects` (301 by default, `status` 302/307/308 per rule).
  - SEO from the bundle, with no other module: title template, canonical, Open Graph with `og:url`, `<html lang>`, hreflang with `x-default`, sitemap with `lastmod`, images and alternates, robots.txt with `noindex` on preview hosts, JSON-LD. With `nuxt-og-image` (in every starter), every page gets a generated share card in the brand colour `seo.color`, with the site's logo and the page's image.
  - Works with the Nuxt SEO modules (`@nuxtjs/seo` or single ones, in any order): Ginko leaves them sitemap, robots.txt and JSON-LD defaults and hands them its pages with hreflang, the site's address, name and languages, and `noindex` on preview hosts. `nuxt-ai-ready` stays off while Ginko serves `/llms.txt`. Requires `nuxt-og-image` 7.
  - Search index built in plain JS at build time, one record per heading section, loaded lazily per language.
  - Agent output: `/llms.txt`, `/llms-full.txt`, a `.md` twin for every entry page (collections with a `route`), and a Markdown 404 that suggests pages. The normal address always answers with HTML.
  - Render modes: Git-only sites prerender everything; platform sites refresh changed pages after a publish; previews render with `noindex`.
  - In dev, `nuxt dev` restarts when `ginko.config.ts` changes, and a brick that cannot reach the platform names itself and the fix.
  - CLI `ginko`: `check` (schema, links and the share image, for every site; `--offline` without the platform) and `release` for CI, `export` for backups; `pnpm local:dev|import|pull` run only in the Ginko monorepo.
  
  **Languages (`@lupinum/ginko-i18n`)**
  
  - The only locale authority: routes, alternates, hreflang, messages with plurals, and formatters for dates, ranges, relative time, numbers, currency and lists, each in the site's time zone.
  - Works on its own in any Nuxt 4.6+ or Nuxt 5 app, without the rest of Ginko.
  
  **Components and docs (`@lupinum/ginko-components`, `@lupinum/ginko-docs`)**
  
  - Content components with props defined as Ginko fields: callouts, tabs, code groups, steps, cards, accordion, figures, embeds (click to load), timeline, quiz and more. Each one can also be copied into an app with the shadcn-vue CLI, from a registry the docs build generates.
  - Docs layer (`@lupinum/ginko-docs`; `npm create ginko@latest my-docs -- --preset docs` starts a site with it): navigation, section tabs, breadcrumbs, table of contents with scroll spy, previous/next, ⌘K search with heading results, blog with authors and RSS, changelog, copy page as Markdown, dark mode. A guide for switching from Nuxt Content and `@nuxtjs/i18n`. Math (KaTeX) and mermaid diagrams render and load only on pages that use them.
  
  **Platform and Studio (hosted by Lupinum)**
  
  The platform is a hosted service, not an npm package. A site connects to it with one setting; without it, the site reads its content from files.
  
  - Quick tasks for the jobs owners do most ("Heute geschlossen", "Preis ändern"), phone first, with the full form behind "Alles bearbeiten".
  - Files library: All, Recent, Unused, Missing alt text, Duplicates and folders; icon and list views; "used in" with links; replace a file and keep its references; a used file cannot be removed by mistake. Alt text set in the library is the default for every use, per language.
  - Approvals, off by default: a task or agent key can need a yes. Reviewers see the change, approve, approve for a time, or reject with a sentence; the author sees the reason. Releases publish several changes together.
  - History with "show changes", "back to this version" and undo; drafts and scheduled publishing; trash with restore; translation status per language; "why is this not on the website?".
  - Team and invitations with per-task rights, sign-in with an emailed code, AI agent keys with an MCP tool catalog derived from the operations, and weekly reminder mails.
  - Long forms group their fields under headings or in tabs (`group` on a field, `layout: 'tabs'` on a brick); phones always show headings.
  - A rich text editor (TipTap 3) that writes Markdown, where untouched text stays byte for byte. Headings, lists, task lists, quotes, code blocks, tables, images from the library, embeds, registry components with prop forms, slash and bubble menus, Markdown shortcuts and paste, source mode, find and replace (⌘F), a drag handle and Alt+↑/↓ to move blocks, character counter, a link card for pasted URLs, uploads with progress, and a formatting bar above the phone keyboard.
  - Delete a site, with seven days to cancel, and delete your own account. The last owner of a site must hand it over or delete it first.
  - Studio in German, English and Spanish (beta), light and dark.
  
  **Presets (`@lupinum/ginko-preset-gastro`, `create-ginko`)**
  
  - Gastro: opening hours with exceptions, seasons, holidays and new hours from a date; lunch week with planning ahead and an optional PDF; menu with prices from a date; notices that expire; events; JSON-LD for Restaurant, Menu, opening hours and Event; a printable lunch sheet.
  - `create-ginko` starts a new site, plain or with `--preset gastro|docs`. Starters install with npm, pnpm 11 and bun, carry a `typecheck` script, a page description and share cards (`nuxt-og-image` with Takumi, Nuxt 4.6.1 or later; set `NUXT_APP_SECRET` where the site runs, `.env` has one), and create-ginko warns on an unsupported Node.
  
  **Not in 0.4**
  
  Real-time co-editing comes next. Also not included: an agency preset, the editor UI as a shadcn-vue registry, OAuth for agent connectors, and a Google Business sync.

### Patch Changes

- Updated dependencies [[`ea2ea13`](https://github.com/lupinum-dev/ginko/commit/ea2ea133997f2011ad0d43f77a0f1dc75605923e)]:
  - @lupinum/ginko@0.4.0
  - @lupinum/ginko-i18n@0.4.0
  - @lupinum/ginko-content@0.4.0
  - @lupinum/ginko-components@0.4.0
