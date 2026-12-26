# @lupinum/ginko-content

## 0.21.1

### Patch Changes

- [#200](https://github.com/lupinum-dev/ginko/pull/200) [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a list that a content file leaves out: an optional list stays missing, so its default applies and `min` does not refuse it, and a required list takes its default. A required list without a default stays `[]`. `ginko pull` writes `[]` where leaving an empty list out would give another value.

- [#200](https://github.com/lupinum-dev/ginko/pull/200) [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a Markdown field beside `body` in a content file: it is built into a tree like the text of the file, so the Nuxt build no longer stops and `ginko check` checks its links. The same holds for a `body` with `translate: false`, which `ginko` now also writes back into the file.

- [#200](https://github.com/lupinum-dev/ginko/pull/200) [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix money in content files for currencies that do not have two decimals: `1250` in a JPY field is ¥1,250, and `12.345` in a KWD field keeps its three decimals. Currencies with two decimals do not change. If a site in another currency wrote adjusted numbers in its files to work around this, write the real amounts again.
- Updated dependencies [[`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723)]:
  - @lupinum/ginko@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.21.0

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

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix content files that went missing without a clear message:
  
  - `ginko check` and the build warn about a file or folder in `content/` that no brick reads, for example after a brick got a new name.
  - Front matter without its closing `---` is reported as that. Before, the message said that a field is missing.
  - A file that starts with a byte order mark, as some Windows editors save it, is read like any other. Before, its front matter was not seen.

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the examples in the README of `@lupinum/ginko` and `@lupinum/ginko-content`: their collections now have the required `listing`, so the site starts. Before, the first start stopped with an error.
- Updated dependencies [[`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73), [`fc18817`](https://github.com/lupinum-dev/ginko/commit/fc188170866260a09c91dc622cbb9effe5b72efa), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`7eac8ea`](https://github.com/lupinum-dev/ginko/commit/7eac8ea66a0c81b2c86467593013ee3c09f60101), [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73), [`7eac8ea`](https://github.com/lupinum-dev/ginko/commit/7eac8ea66a0c81b2c86467593013ee3c09f60101), [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73), [`2497cfa`](https://github.com/lupinum-dev/ginko/commit/2497cfa7dacbbc79bae7b64d20a537830ac3d7cd), [`482def9`](https://github.com/lupinum-dev/ginko/commit/482def914442cf6e5ff5e36fd4f73df09f6e20a8), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7), [`583be33`](https://github.com/lupinum-dev/ginko/commit/583be3333f6518a411824e75a2b615d3c89d2055), [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7)]:
  - @lupinum/ginko@0.20.0

## 0.19.2

### Patch Changes

- Updated dependencies [[`b060858`](https://github.com/lupinum-dev/ginko/commit/b06085891f6ed681d67f64b5b872a9b8d8b94b66), [`f654c96`](https://github.com/lupinum-dev/ginko/commit/f654c96d83deb611ec80c7ec99b8b262a88a1e9d), [`7ac4ed7`](https://github.com/lupinum-dev/ginko/commit/7ac4ed7022136c141509ec5da7e02e93a070ed72), [`634aab7`](https://github.com/lupinum-dev/ginko/commit/634aab7e2c8259dfd08658b4579cb0e6b5a558c2), [`b3db457`](https://github.com/lupinum-dev/ginko/commit/b3db457c65291931c638808a5c85263ea64a65be), [`55b2eb5`](https://github.com/lupinum-dev/ginko/commit/55b2eb5a3f75bbaa3f38a4da2d5816d2242d8bf5)]:
  - @lupinum/ginko@0.19.2

## 0.19.1

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.19.1

## 0.19.0

### Minor Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change an entry's `id` in a bundle to `<brick>/<name>` in both homes, and a reference carries the same id (bundle format 4; the platform answers only format 4).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the bundle to leave out entries that ended (`showUntil`), on the platform and in files alike; server routes such as `llms.txt`, the Markdown pages and `getGinkoItems` filter by the site's day at the request, and the agent tool `ginko_read` leaves them out too (`ginko_search` finds them).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a name per language for a dated change: a translation file names the changes of its main file in `$changes`, and a page gets the name in its language, or the main name with `lang: { name }`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add icon name checks and icon drawings in the file bundles for a site that has `@iconify-json/lucide` installed; without it a note says that only the form of a name is checked.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a change with an end in a content file: `until` keeps the normal value in the file, the site shows the offer for those days only, and `ginko check` warns about one that ended.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `writeEntryFile` and `newEntryFile`, which write an entry as a content file: an existing file changes only in the keys whose values changed (comments, quoting, key order and the body stay as they are), a new file gets one fixed form; the reader now takes Markdown fields beside `body` as front-matter blocks, and `$outdated` in a translation file for its texts that are older than the main text.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `yearly: true` and `name` to a change with an end in a content file: the change holds every year on its days, and `ginko check` never warns that it ended.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add dated changes: `$changes` in a content file sets fields from a day on, and `timeline: { public: [...] }` on a brick lets a page read those coming values as `upcoming`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the keys of a content file that are no fields to start with `$`: `$draft: true` and `$redirectFrom` replace `draft` and `redirectFrom` (now free field names), an unknown `$` key is an error, `$publishAt: 2026-12-01T09:00` puts an entry online at a time in the site's time zone while a date field in the future no longer hides it, a collection may name its date field in `publishedOn` (the posts and changelog patterns do, and `ginko check` notes a date that does not fit `$publishAt`), `ginko check` notes each entry whose `$publishAt` is still to come (it needs a build that day), and an entry's `data` no longer carries `draft` or `redirectFrom`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add one name for every collection entry in both homes: a content file's name must be 1 to 100 lower-case letters, digits and single hyphens (a CSV `slug` cell too), a platform entry stores its name (unique in its brick, the trash included) and makes it from its title until it is first planned or online, an empty title gives the brick key instead of “eintrag”, and the platform's export and import carry the name.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko migrate`: it renames and removes keys in the files under `content/` as the files of `migrations/` say, and removes the files of a removed brick.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the opening hours to dated changes: a closure sets `closed` for some days and a season sets `week`, both as tasks of `hours()`, and `hoursOn`, `todayState`, `upcomingClosures` and the new `upcomingWeeks` read the bundle entry (`{ hours: { data, upcoming, holding } }`; the context has no `today`, any day reads what the bundle knows of it). Remove `hourPlans()`, `hours({ plans })`, `status.plans`, `closedOn`, `closed` on an item of other hours, `planOn`, `upcomingPlans`, `weekFor` and `closedOnClosure`; a schema with `status.plans` is refused and says what to write instead.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the focus point to images in files: `focus: { x: 0.5, y: 0.4 }` in an image value is kept and shown by `<GinkoImage>`, and two different points for one file are reported.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko diff` and `ginko push <brick…>`: they list and send what the files of Studio bricks changed since the last pull (values, new entries, removals with `--remove`, order, images, focus points, and translations marked still right by removing `$outdated`), refuse an entry someone changed in the Studio meanwhile, and with `--propose` open proposals that wait for a yes instead of writing.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the checks of `repeats` for file collections: `ginko check` refuses two entries in one week and warns when the running week has no entry.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a site to state what Ginko guessed before: a collection needs `listing: { title }` and, with more than one language, `untranslated: 'hide' | 'fallback'`; a navigation tree is `tree: { parent }`, with `label` and `badge` naming the fields of its short name and badge; a file brick names its text field with `body`; a brick without pages names the page its preview opens with `preview` (patterns through `extend`, which also takes `listing` and `untranslated`); every site states its week in day keys, `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`, in place of `firstDayOfWeek`; task ids are checked, a collection has at most one `f.slug`, `timeZone` and `locales` have no default, a table with fixed rows is `f.rows(label, { rows: 'weekdays' | 'workdays' | [{ key, label }], fields })`, stored as one object per row (`{ mo: { … } }`), a removed row named in `retired` as `'brick.field.row': { drop: true }` (also a workday that leaves `week`) in place of a list with `min = max` and `unique` (`unique` stays on lists, where two rows may not share that column's value), and the stored model carries `format: 2`, so site and platform must run the same Ginko.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the slug of a translation file without its own `slug`: it now takes the main file's slug, as a platform entry does (before: the entry name).

### Patch Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `problems` to the JSON line of `ginko check`: one record per message with its code (`model.<kind>`, a message key, or `content.`, `candidate.` and `check.` codes), severity, file, line, field path and fix; a choice fault names the allowed values, an unknown fact names the site's facts, and a missing `/…` image in Markdown is an error.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a list field with a Markdown text in a change of a content file: it is now refused like a Markdown field, since the text would not be built or exported with its images.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a Markdown text in a change of a content file being taken as plain text: such a change is now refused with a sentence that says a Markdown text cannot be in a change in a file.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the warning for a change in a file whose day has come: it no longer shows for an entry that is held back or refused, and a change that clears a field now asks to remove the field instead of writing null into it.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix slow writing of a content file that holds a very long line of spaces, or very many `![` or `-` in a row: it took seconds, now it does not grow with the length.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko pull` refusing a brick whose entry has an empty image with a translated alt from before, or a field stored as null.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko pull` stopping with "expected a document, but the input is empty" on an entry with an empty text, and refusing an entry whose translation was emptied in the Studio.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the stored end of an entry from `visible: { mode: 'until', … }` to `showUntil: { field, plusDays?, thenDelete? }`, the shape the site file writes, and remove `mode: 'always'` and the `Visibility` type.
- Updated dependencies [[`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82)]:
  - @lupinum/ginko@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [[`05c6945`](https://github.com/lupinum-dev/ginko/commit/05c69459b076ca87e9fee376098c10f3b15f66f7), [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c), [`ed2eb8e`](https://github.com/lupinum-dev/ginko/commit/ed2eb8ebc757f20bbfee8077fc6a3ecc690c38e5), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808), [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c), [`103d424`](https://github.com/lupinum-dev/ginko/commit/103d4243c63e3ad0e9507a9efb0173eb1b3b4573), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808), [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808), [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808)]:
  - @lupinum/ginko@0.18.0

## 0.17.1

### Patch Changes

- Updated dependencies [[`fabcaa6`](https://github.com/lupinum-dev/ginko/commit/fabcaa6095a9364995aab0e8f9d42f82c9e6cdaf)]:
  - @lupinum/ginko@0.17.1

## 0.17.0

### Patch Changes

- [#125](https://github.com/lupinum-dev/ginko/pull/125) [`96bf45b`](https://github.com/lupinum-dev/ginko/commit/96bf45b0f9de6647449b6624bbd684ddd7f1ef09) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.9 and math to KaTeX 0.19 (a site that installs `katex` itself needs `^0.19.1`); bare URLs and domains in text still become links.
- Updated dependencies [[`96bf45b`](https://github.com/lupinum-dev/ginko/commit/96bf45b0f9de6647449b6624bbd684ddd7f1ef09), [`c309803`](https://github.com/lupinum-dev/ginko/commit/c3098032b6ee20d9fd9132f7a97e95d0194ece0d)]:
  - @lupinum/ginko@0.17.0

## 0.16.5

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.16.5

## 0.16.4

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.16.4

## 0.16.3

### Patch Changes

- Updated dependencies [[`e4c1939`](https://github.com/lupinum-dev/ginko/commit/e4c193936874683ab2010174e43028d9d3d65175)]:
  - @lupinum/ginko@0.16.3

## 0.16.2

### Patch Changes

- [#108](https://github.com/lupinum-dev/ginko/pull/108) [`715100e`](https://github.com/lupinum-dev/ginko/commit/715100e769879fdf98e65cd84f157ca03cc27dcf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the docs and shadcn registry links in the package READMEs: they pointed at `ginko-docs.vercel.app`, a site Ginko does not own; they now point at `https://ginko.lupinum.com`.
- Updated dependencies []:
  - @lupinum/ginko@0.16.2

## 0.16.1

### Patch Changes

- Updated dependencies [[`f725055`](https://github.com/lupinum-dev/ginko/commit/f7250554f1c5d1830ab760dbeb29a1e43cb4e211)]:
  - @lupinum/ginko@0.16.1

## 0.16.0

### Patch Changes

- Updated dependencies [[`d207ad7`](https://github.com/lupinum-dev/ginko/commit/d207ad799be1eb09b70734673578feb5ca5b75c8)]:
  - @lupinum/ginko@0.16.0

## 0.15.1

### Patch Changes

- [#100](https://github.com/lupinum-dev/ginko/pull/100) [`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change dependencies to their latest non-major versions: new sites start on Nuxt 4.6.3, which fixes a security issue where dot segments in a request path bypass server middleware and route rules (GHSA-9v7c-q64q-vv33), and the packages require `@nuxt/kit` 4.6.3, `shiki` 4.6 and current icon sets. Existing sites should update `nuxt` to 4.6.3 too.
- Updated dependencies [[`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7), [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b), [`f237499`](https://github.com/lupinum-dev/ginko/commit/f237499e22f93bd33f34436bc835eb09ad447e13), [`498fe18`](https://github.com/lupinum-dev/ginko/commit/498fe1854ee30c99cae12e370aef82df0040f8d4), [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b)]:
  - @lupinum/ginko@0.15.1

## 0.15.0

### Patch Changes

- [#92](https://github.com/lupinum-dev/ginko/pull/92) [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix pages moving while images load: the card image (`::card{image}`) now gets the image's width and height (`imageWidth`, `imageHeight`), and so does the enlarged image of a figure.
- Updated dependencies [[`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22), [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22)]:
  - @lupinum/ginko@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`1140222`](https://github.com/lupinum-dev/ginko/commit/11402224fcc89dc2488cfb081eb41fd9376091c3)]:
  - @lupinum/ginko@0.14.0

## 0.13.0

### Minor Changes

- [#88](https://github.com/lupinum-dev/ginko/pull/88) [`1fd53a1`](https://github.com/lupinum-dev/ginko/commit/1fd53a1524d9b5301ebf444982ccb5654b714b37) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Studio to one way of saving on every site: Speichern never puts anything online, and Veröffentlichen does.
  
  For editors: a new entry starts as a draft, and Speichern on an entry or a single page that is online (Startseite, Preise, Öffnungszeiten) keeps the change as unpublished changes. "Veröffentlichen …" puts it online now or at a time, "Verwerfen" goes back to the version on the website, and an entry of a collection can still go back to a draft. Today lists what waits, with a Veröffentlichen button. A task on Today (for example "Heute geschlossen") has Veröffentlichen as its main button, so it still goes online with one press; its Speichern keeps the change unpublished. Moves in the navigation tree still go online at once. An AI assistant connected to the site also saves without publishing, unless you ask it to publish.
  
  For site developers: remove `drafts` from `collection()` and `docsCollection()`; it is no longer an option. Schemas released with `drafts: true` or `drafts: false` still load and release. A file collection that lists its entries newest first by a date now always leaves out entries dated after the build day (before, only with `drafts: true`).

### Patch Changes

- Updated dependencies [[`1fd53a1`](https://github.com/lupinum-dev/ginko/commit/1fd53a1524d9b5301ebf444982ccb5654b714b37)]:
  - @lupinum/ginko@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [[`474281a`](https://github.com/lupinum-dev/ginko/commit/474281aba38171c9d8df8f5f1a90e9ed4c667c29), [`cb0c1fc`](https://github.com/lupinum-dev/ginko/commit/cb0c1fcec6235e99ecd71254b46b265ff84286f6)]:
  - @lupinum/ginko@0.11.0

## 0.10.1

### Patch Changes

- Updated dependencies [[`6ffd497`](https://github.com/lupinum-dev/ginko/commit/6ffd497242142a17656c8b7d0831c8b15351cd45), [`c5aebca`](https://github.com/lupinum-dev/ginko/commit/c5aebcaa82694154ce3e6d141297bc45feaca130)]:
  - @lupinum/ginko@0.10.1

## 0.10.0

### Patch Changes

- Updated dependencies [[`6bd8ca6`](https://github.com/lupinum-dev/ginko/commit/6bd8ca6f2020017a09e66dd41d253ee52a9fd338), [`a824888`](https://github.com/lupinum-dev/ginko/commit/a824888e0bb0c186847d39215da54c7c73766799), [`c9f4d4d`](https://github.com/lupinum-dev/ginko/commit/c9f4d4d6642a0555d2ad8df4dc7a28b582390ffe), [`f71856e`](https://github.com/lupinum-dev/ginko/commit/f71856e00a12f9847982c1c2c12ed64a651d4171), [`7ec1afc`](https://github.com/lupinum-dev/ginko/commit/7ec1afc6685a7a16d86c7ad6c511729e4b07c2d9), [`1b23cbe`](https://github.com/lupinum-dev/ginko/commit/1b23cbe5ad6c20d595ac24d1f8fb3b6e826e0575)]:
  - @lupinum/ginko@0.10.0

## 0.9.0

### Minor Changes

- [#59](https://github.com/lupinum-dev/ginko/pull/59) [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.8: heading anchors stay the same, and a code block without a code component now has `data-language` instead of `language`.

### Patch Changes

- Updated dependencies [[`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80), [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80), [`1fd5e90`](https://github.com/lupinum-dev/ginko/commit/1fd5e90582543baefb7729f61155156b9c6297d8), [`b78c0a8`](https://github.com/lupinum-dev/ginko/commit/b78c0a8370390043eb9b83147a6f5feb6eab028d)]:
  - @lupinum/ginko@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [[`5d6522a`](https://github.com/lupinum-dev/ginko/commit/5d6522ae3c6ab9059c8d0d4d8218aa60d2738fe5)]:
  - @lupinum/ginko@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`0441339`](https://github.com/lupinum-dev/ginko/commit/0441339dcfe4ac4eb91f25507356f4b0bf0efbe3), [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400), [`2130302`](https://github.com/lupinum-dev/ginko/commit/2130302340e8a2eeef38d133dfa8c6190d96e65e), [`7f7247d`](https://github.com/lupinum-dev/ginko/commit/7f7247d40c0d5efe43c4aacaadf169a27f5516f4), [`7f7247d`](https://github.com/lupinum-dev/ginko/commit/7f7247d40c0d5efe43c4aacaadf169a27f5516f4), [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400), [`b018582`](https://github.com/lupinum-dev/ginko/commit/b018582cb88c4b49f7a770e2f26a857ed9df2703), [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400), [`b35884f`](https://github.com/lupinum-dev/ginko/commit/b35884fbf408f09aeb58b1c31ca5aa1e8b7b7175)]:
  - @lupinum/ginko@0.7.0

## 0.6.7

### Patch Changes

- Updated dependencies [[`ad2fb20`](https://github.com/lupinum-dev/ginko/commit/ad2fb208dd4e27c82944c60f781f3ba2f16a159d)]:
  - @lupinum/ginko@0.6.7

## 0.6.6

### Patch Changes

- Updated dependencies [[`3b67f9f`](https://github.com/lupinum-dev/ginko/commit/3b67f9fc2477808c4fb74580b0bfd14bd77bc094)]:
  - @lupinum/ginko@0.6.6

## 0.6.5

### Patch Changes

- Updated dependencies [[`db38050`](https://github.com/lupinum-dev/ginko/commit/db380506aa6375d0408a4881fee4e382b54ee9c4)]:
  - @lupinum/ginko@0.6.5

## 0.6.4

### Patch Changes

- Updated dependencies [[`02628b2`](https://github.com/lupinum-dev/ginko/commit/02628b2b2329bc769d9dfd0c358837afdb4d2af6)]:
  - @lupinum/ginko@0.6.4

## 0.6.3

### Patch Changes

- Updated dependencies [[`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6), [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6), [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6)]:
  - @lupinum/ginko@0.6.3

## 0.6.2

### Patch Changes

- Updated dependencies [[`d082b85`](https://github.com/lupinum-dev/ginko/commit/d082b856851dabbf1d02d06d2d5796c50a3f825d)]:
  - @lupinum/ginko@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [[`f13ccdb`](https://github.com/lupinum-dev/ginko/commit/f13ccdbeeb6bc9eb84162ba25ceeacfe0fb3267e)]:
  - @lupinum/ginko@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies [[`ee8c8a9`](https://github.com/lupinum-dev/ginko/commit/ee8c8a982a64ee15a1cab906b7a3b58fe8c686e6)]:
  - @lupinum/ginko@0.6.0

## 0.5.0

### Minor Changes

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change multi-choice values in content files: `none` says there are none, and an empty list on a required field is an error, so deleting the values no longer publishes "none".

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add scheduled entries for file content: in a collection with drafts that lists its entries newest first by a date (such as `posts()` with `drafts: true`), an entry dated after the build day is left out of the build like a draft, and the first build on or after its date publishes it. The `blog` template feature relies on it (`templates/_features/blog`).

### Patch Changes

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the `ginko check` messages for content files: they name the key you typed, a list row by its place (`row 3`), and the format to write (euros, `YYYY-MM-DD`, `HH:MM`, a period, an entry id). A YAML error in Markdown frontmatter now names the file and the line.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko check` and the build hiding broken entries: a scheduling date that is not a valid `YYYY-MM-DD` date is now reported instead of leaving the entry out, a scheduled entry is checked like a published one, and a translation must have the same number of list rows as the main file

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the message for an entry that exists twice: it names both files, so the owner sees the one they just added.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the build keeping an entry whose required reference names a draft, such as the sessions of a draft event: it is now left out with the draft.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change platform Markdown fields to `{ ref }` in page state, as file bricks already are, so a page's payload carries only the texts it shows.
  
  Site code that reads a text's tree from an entry (`entry.data.body.nodes`) gets nothing now: load it with `useGinkoMarkdown(() => entry.value.data.body)` or, for several texts in one `useAsyncData`, `fetchGinkoMarkdown(value)`. `<GinkoMarkdown>` needs no change. A client navigation loads a text it has not shown yet from `/__ginko/platform/<locale>/<rev>/md/…`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the silent loss of text after a block component without its closing `::` line: it is now refused with the line it starts on (Studio, agent tools, releases, `ginko check` and the build). Close every block component with a `::` line, also one at the very end of a text; for content files, `ginko check` and the build now fail and name the file and line.
- Updated dependencies [[`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`c28d1e3`](https://github.com/lupinum-dev/ginko/commit/c28d1e3e4ba1e558f8c71d7b69961f7474a221d1), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991)]:
  - @lupinum/ginko@0.5.0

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
