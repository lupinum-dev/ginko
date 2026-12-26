# @lupinum/ginko

## 0.21.1

### Patch Changes

- [#200](https://github.com/lupinum-dev/ginko/pull/200) [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the schema check so that a changed `profile`, `showWhen`, `askAgainWhen` or `body` gets a line in `ginko check`. A stricter Markdown `profile`, and a changed or removed `showWhen` on a field that stays required, are now refused like other stricter rules.

- [#200](https://github.com/lupinum-dev/ginko/pull/200) [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a Markdown field beside `body` in a content file: it is built into a tree like the text of the file, so the Nuxt build no longer stops and `ginko check` checks its links. The same holds for a `body` with `translate: false`, which `ginko` now also writes back into the file.

- [#200](https://github.com/lupinum-dev/ginko/pull/200) [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix money in content files for currencies that do not have two decimals: `1250` in a JPY field is ¥1,250, and `12.345` in a KWD field keeps its three decimals. Currencies with two decimals do not change. If a site in another currency wrote adjusted numbers in its files to work around this, write the real amounts again.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.21.0

## 0.20.0

### Minor Changes

- [#180](https://github.com/lupinum-dev/ginko/pull/180) [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a warning to `ginko check` when the Ginko packages of a site have different versions. It names each version and prints the one install command that fixes it.

- [#189](https://github.com/lupinum-dev/ginko/pull/189) [`fc18817`](https://github.com/lupinum-dev/ginko/commit/fc188170866260a09c91dc622cbb9effe5b72efa) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.11. A site that also uses `@lupinum/nuxt-pdf` needs a nuxt-pdf version for comark 0.11: update both together, because two comark versions in one site stop its build.
  
  - Pages look the same as before. A changed paragraph, list or table can be written in a slightly different form, for example `[Text](/page "Title")` for a link with a title. Unchanged blocks keep their text.
  - Fix footnotes that stand side by side, such as `[^1][^2]`. Before, the first one stayed as plain text and its note was lost.
  - Fix code blocks that show a footnote, such as `[^1]: Note`. Before, that line was missing on the page.
  - Fix text after an opening `{` without a closing `}`. Before, it was missing on the page.
  - Fix mermaid diagrams in a list, a quote or a component. Before, they were missing on the page.
  - Fix component properties that are not valid YAML. The Studio and `ginko check` now name the line. Before, the Studio could not open the text.
  - Remove YAML aliases (`*name`) from front matter and from the properties of a component. A small file could expand to a very large one. A site build stops with an error that names the line; the Studio shows a problem at the component. Write the value again in place of the alias. Data files (`.yml`) still read aliases.

- [#180](https://github.com/lupinum-dev/ginko/pull/180) [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the security headers of a site: Ginko keeps your `Content-Security-Policy`, `Referrer-Policy` and `Permissions-Policy` from `routeRules`, and only sets `frame-ancestors` itself.
  
  Before, Ginko replaced the whole policy, so a policy that never counted counts now. Check that it allows the platform in `connect-src`, then look for blocked requests in the browser console. On Nuxt 5, a site's own `frame-ancestors` no longer decides who may show the preview. You can delete a server plugin that put your policy back.

- [#180](https://github.com/lupinum-dev/ginko/pull/180) [`cff9600`](https://github.com/lupinum-dev/ginko/commit/cff9600e1bfa4d6c7e84f079037a926639bc0f73) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `@nuxt/image` alias for photos from the platform: where IPX resizes images (dev, a Node server), Ginko tells it to load `/__ginko/file` from the platform and allows the host of the platform.
  
  You can delete your own alias. Keep the host of the platform's file storage in `image.domains`.

- [#187](https://github.com/lupinum-dev/ginko/pull/187) [`583be33`](https://github.com/lupinum-dev/ginko/commit/583be3333f6518a411824e75a2b615d3c89d2055) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the restaurant bricks and rules of `@lupinum/ginko-preset-gastro` to `@lupinum/ginko/patterns`: `menu()`, `lunch()`, `restaurantJsonLd` and the option `for: 'restaurant'` of `hours()`, `notices()` and `events()`, which gives the same stored model as the old package. The hours rules now say once in the server's log when they get neither `calendar` nor `country` and so count no public holidays.

### Patch Changes

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the line of `ginko check` for a broken link: it names the file and the field, such as `content/news/1.opening.md (body)`. Before, it named the entry.

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix content files that went missing without a clear message:
  
  - `ginko check` and the build warn about a file or folder in `content/` that no brick reads, for example after a brick got a new name.
  - Front matter without its closing `---` is reported as that. Before, the message said that a field is missing.
  - A file that starts with a byte order mark, as some Windows editors save it, is read like any other. Before, its front matter was not seen.

- [#193](https://github.com/lupinum-dev/ginko/pull/193) [`7eac8ea`](https://github.com/lupinum-dev/ginko/commit/7eac8ea66a0c81b2c86467593013ee3c09f60101) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the import of an export: it now takes only the file types that an export writes (JPEG, PNG, WebP, AVIF and PDF). The command names another file before it changes anything.

- [#193](https://github.com/lupinum-dev/ginko/pull/193) [`7eac8ea`](https://github.com/lupinum-dev/ginko/commit/7eac8ea66a0c81b2c86467593013ee3c09f60101) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the check of link fields: the import of an export and the save of a draft now refuse a value that is no address. The import names the entry before it changes anything.

- [#186](https://github.com/lupinum-dev/ginko/pull/186) [`2497cfa`](https://github.com/lupinum-dev/ginko/commit/2497cfa7dacbbc79bae7b64d20a537830ac3d7cd) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the answer of a platform to a website that is too old for it: it says which versions fit together, and the website's server log keeps that reason.

- [#183](https://github.com/lupinum-dev/ginko/pull/183) [`482def9`](https://github.com/lupinum-dev/ginko/commit/482def914442cf6e5ff5e36fd4f73df09f6e20a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change how a page reads its content: all readers of a page (`useGinko`, facts, navigation) now share one pass over the content instead of one each. The server renders pages with many readers and much content with less work: 17.9 ms became 7.9 ms on a contact page with 17 readers.

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the examples in the README of `@lupinum/ginko` and `@lupinum/ginko-content`: their collections now have the required `listing`, so the site starts. Before, the first start stopped with an error.

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the message for an unknown key in `ginko.config.ts`: it lists the keys that the file takes, with `entries` and `studio`. Before, it named `site` and `platform`, which the file no longer takes.
- Updated dependencies [[`e7917a3`](https://github.com/lupinum-dev/ginko/commit/e7917a3a4416400fc8ba278396aabee4ee99a784)]:
  - @lupinum/ginko-i18n@0.20.0

## 0.19.2

### Patch Changes

- [#167](https://github.com/lupinum-dev/ginko/pull/167) [`b060858`](https://github.com/lupinum-dev/ginko/commit/b06085891f6ed681d67f64b5b872a9b8d8b94b66) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix two ways to lose or half-write content: a refused approval leaves the entry as it was, and a backup holds the unpublished changes of online entries and says how many open requests stay out.

- [#176](https://github.com/lupinum-dev/ginko/pull/176) [`f654c96`](https://github.com/lupinum-dev/ginko/commit/f654c96d83deb611ec80c7ec99b8b262a88a1e9d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a backup that lost the old addresses of entries. An export now carries them, and after a restore the site still redirects its old links. A backup from before this version has none.

- [#171](https://github.com/lupinum-dev/ginko/pull/171) [`7ac4ed7`](https://github.com/lupinum-dev/ginko/commit/7ac4ed7022136c141509ec5da7e02e93a070ed72) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `description` field of an entry to its line in `llms.txt`, so an agent can choose the page to read without opening each one.

- [#173](https://github.com/lupinum-dev/ginko/pull/173) [`634aab7`](https://github.com/lupinum-dev/ginko/commit/634aab7e2c8259dfd08658b4579cb0e6b5a558c2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Markdown address of a moved page: `/old.md` now redirects to `/new.md` when the page has `$redirectFrom: /old`. It answered 404 before.

- [#169](https://github.com/lupinum-dev/ginko/pull/169) [`b3db457`](https://github.com/lupinum-dev/ginko/commit/b3db457c65291931c638808a5c85263ea64a65be) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix redirects on Nuxt 5: a rule in `redirects` now answers with 301, or with the status that you set. Nuxt 5 ignored the status and answered with a temporary redirect.

- [#170](https://github.com/lupinum-dev/ginko/pull/170) [`55b2eb5`](https://github.com/lupinum-dev/ginko/commit/55b2eb5a3f75bbaa3f38a4da2d5816d2242d8bf5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the declared Node versions to 22.22.3+, 24.15+ or 26, in every package and template.
  
  These are the versions that Nuxt 4.7 supports. The packages said 22.18 and any 24 before, so `npm create ginko` gave no warning on a Node version that Nuxt then refused.
- Updated dependencies [[`7dc1cb0`](https://github.com/lupinum-dev/ginko/commit/7dc1cb0eedba6da9f61ab8b8a40bfd1f980e6269), [`003901a`](https://github.com/lupinum-dev/ginko/commit/003901aa7af83b4e4e646fa4edbbfd61e1826f2b)]:
  - @lupinum/ginko-i18n@0.19.2

## 0.19.1

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.19.1

## 0.19.0

### Minor Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the assistant's review switch: each key has its own, a new key waits for a yes, and `agents.review` in the site file stops `ginko check`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `authors()` pattern to `@lupinum/ginko/patterns`: the people who write posts, without a page of their own, for `posts({ authors: 'authors' })`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `@lupinum/ginko/basics`: its rules and JSON-LD builders (`hoursOn`, `todayState`, `eventJsonLd`, `faqJsonLd`, `offerJsonLd`, `legalTypes` and the others) keep their names and are exported from `@lupinum/ginko/patterns`, and its brick functions are the patterns of the same name there, with three differences: `posts()` needs `authors` (the key of the brick of the authors; it was optional, default `'authors'`); `events()` and `jobs()` add a status line on the Today page (`{ next: 'when' }` and `{ count: true }`), so a site that moves to them gets that key in its stored model; `people({ route })` is `people({ pages: true })` plus a `people` line in `entries`. The option types (`BasicsOptions`, `PostsOptions` and the others) and `withoutFiles` are gone.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `holding` to a bundle entry: the offers that hold today with the normal values they cover, and `until` on `upcoming`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change an entry's `id` in a bundle to `<brick>/<name>` in both homes, and a reference carries the same id (bundle format 4; the platform answers only format 4).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the bundle to leave out entries that ended (`showUntil`), on the platform and in files alike; server routes such as `llms.txt`, the Markdown pages and `getGinkoItems` filter by the site's day at the request, and the agent tool `ginko_read` leaves them out too (`ginko_search` finds them).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a name per language for a dated change: a translation file names the changes of its main file in `$changes`, and a page gets the name in its language, or the main name with `lang: { name }`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a change with an end: `until` on a `$changes` item lays its values over the normal values for those days only, and `ginko check` checks its days.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a change that comes back every year and a name for a change with an end: `yearly: true` and `name` on a `$changes` item, the task keys `yearly: 'ask'` and `name: 'ask'`, and `name`, `yearly` and this year's days in `upcoming` and `holding`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a note to `ginko check` when a site has Studio bricks and no `.vue` file under `app/` marks its content with `v-ginko`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a way to move a collection to another address: change its line in `entries` and add a rule to `redirects` from the old addresses to the new ones; `ginko check` and `ginko release` no longer refuse the change, and they print the rule when it is missing.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add dated changes on the platform: a save or a publish with a day (`from`) changes an online entry from that day on, the change can be moved or cancelled until then and stops with a mail when it cannot be written, and an edit task asks for the day with `when: { from: 'ask' }`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add dated changes: `$changes` in a content file sets fields from a day on, and `timeline: { public: [...] }` on a brick lets a page read those coming values as `upcoming`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the keys of a content file that are no fields to start with `$`: `$draft: true` and `$redirectFrom` replace `draft` and `redirectFrom` (now free field names), an unknown `$` key is an error, `$publishAt: 2026-12-01T09:00` puts an entry online at a time in the site's time zone while a date field in the future no longer hides it, a collection may name its date field in `publishedOn` (the posts and changelog patterns do, and `ginko check` notes a date that does not fit `$publishAt`), `ginko check` notes each entry whose `$publishAt` is still to come (it needs a build that day), and an entry's `data` no longer carries `draft` or `redirectFrom`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add one name for every collection entry in both homes: a content file's name must be 1 to 100 lower-case letters, digits and single hyphens (a CSV `slug` cell too), a platform entry stores its name (unique in its brick, the trash included) and makes it from its title until it is first planned or online, an empty title gives the brick key instead of “eintrag”, and the platform's export and import carry the name.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `statusOf`, one status for an entry (what visitors see now and what waits), for Ginko's own packages.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add waiting dated changes to exports and imports: `ginko export` and the Studio backup carry them, and an import writes a change whose day has passed into the entry.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `useGinkoFeedPath()`: the address of a collection's RSS feed from `feeds` in the current or another language, typed to the keys of `feeds`, like `useGinkoPath` for pages.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `defineSite` to allow a file brick with Markdown fields beside `body`; they are read from the front matter, and a Markdown field inside a list stays refused.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko migrate`: it renames and removes keys in the files under `content/` as the files of `migrations/` say, and removes the files of a removed brick.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the opening hours to dated changes: a closure sets `closed` for some days and a season sets `week`, both as tasks of `hours()`, and `hoursOn`, `todayState`, `upcomingClosures` and the new `upcomingWeeks` read the bundle entry (`{ hours: { data, upcoming, holding } }`; the context has no `today`, any day reads what the bundle knows of it). Remove `hourPlans()`, `hours({ plans })`, `status.plans`, `closedOn`, `closed` on an item of other hours, `planOn`, `upcomingPlans`, `weekFor` and `closedOnClosure`; a schema with `status.plans` is refused and says what to write instead.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `reason` to the options of `hoursLine`: a line closed by `closed` names the closure that holds today (`valuesOn(item, today).by.closed?.name`).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `hide="small"` for an image in a text (`![…](…){hide="small"}`, in the Studio's image menu "Hide on small screens"): it is left out on small screens, and in columns for as long as they are stacked.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `useGinkoLang` and the `fallback` list of items: every item and single has `lang`, the main language's tag per text shown in that language, for `:lang="item.lang.title"`. An optional text that nobody filled in is now `undefined`, not `''`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the old name of a renamed field to the bundle for `keepOld` days after the release that renamed it, so a website built before the rename keeps working; a release refuses a new field with that name until the day it is free.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a status and a first action to every list row: what visitors see, what waits (changes, a plan, a request, a stop, an end), and the one button that fits; rows that need a person come first. The editor shows the same status, including waiting requests.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change how a site changes its model: rename, remove and fill fields in files under `migrations/` with `defineMigration`; `retired` and `migrations` in the site file stop `ginko check`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `needsApproval` from tasks and the option `lunch({ needsApproval })`: list the task under `withYes` of a role in `studio.roles`; a site file that still says it stops with that sentence.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change how a site is written: `defineSite`, `single`, `collection` and `f` of `@lupinum/ginko` take a new form. Breaking: a config of 0.18 stops with a message that names the keys to change, and the upgrade guide moves it.
  
  Each fact of a site is said once, in one place:
  
  - The site file says where a brick lives and where its pages are: `studio: { id, url, bricks }` replaces `site`, `platform` and `source: 'files'` on each brick; `entries: { blog: '/blog/[slug]' }` replaces `route` on a brick; paths in `pages` and `entries` are written without the language prefix. A collection with an address field (`f.slug`) needs its line in `entries`, or `null` for no page.
  - Tasks have short names: `tasks: ['add', 'edit', 'remove']`. Their labels are made from `item`, the words for one entry as they stand in the sentence (`item: { de: 'Leistung', en: 'a service' }` gives "Leistung hinzufügen" and "Add a service"). An own task that makes an entry is `kind: 'add'`.
  - `max` (500) and `order` (`'manual'`) of a collection, the limits of `f.number` and `f.file`, and `itemLabel` and `max` of `f.list` have defaults. `visible: { mode: 'until' }` is `showUntil`, and `status: { next: 'when' }` is `status: { show: 'next', field: 'when' }`.
  - A label can be one text in the main language; the other editor languages come from `i18n/studio/<locale>.json`, passed as `texts`.
  - `@lupinum/ginko/patterns` has the ready-made bricks as functions with options: `site()`, `legal()`, `notices()`, `people({ pages: true })`, `posts({ authors: 'people' })`, `jobs()`, `events()`, `sessions({ events: 'events', people: 'people' })`, `hours({ plans: 'hourPlans' })` and more. A brick that points to another brick takes that brick's key as an option. `extend` adds fields to one, replaces its tasks or changes its line on Today.
  
  `@lupinum/ginko-preset-gastro`: `events()` no longer needs `route` (in the new form the address is a line in `entries`).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the check of dated changes: an entry may have one change per day (two changes of one day are refused with "write them as one change"), and an import refuses more than 20 waiting changes or an entry that is too large once its changes apply.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `planned` from `single()` and `collection()`, and `valueOn`: a value for a later day is a dated change now, so write `timeline: { public: ['price'] }` on the brick and `when: { from: 'ask' }` on the task that changes the field, drop the two plan fields, and read today's value from `data` and the coming ones from `upcoming`; `defineSite` and `ginko check` say so for a brick that still has `planned`, and a fact's `next` comes from the first waiting change; on the platform, planned values already stored become dated changes when the platform updates, and a site releases its config without `planned` after that update.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko pull <brick…>`: it writes the Studio's entries of those bricks as files under `content/`, their images under `public/media/<brick>/`, and a note of the pull that `ginko diff` and `ginko push` compare with.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko diff` and `ginko push <brick…>`: they list and send what the files of Studio bricks changed since the last pull (values, new entries, removals with `--remove`, order, images, focus points, and translations marked still right by removing `$outdated`), refuse an entry someone changed in the Studio meanwhile, and with `--propose` open proposals that wait for a yes instead of writing.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `include` from `useGinkoQuery`: references are entries already. A condition on a reference field compares ids.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `useGinko`, `useGinkoEntry`, `useGinkoQuery` and `useGinkoNeighbors` to return a promise: write `await` before every call, and in a composable take the Nuxt context (`useRoute`, `useI18n`, another reader) before the first `await` and read several bricks with `Promise.all`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change how a page reads references: an `f.ref` field is the entry it points to (`undefined` when that entry is not shown) and an `f.refs` field a list of entries, one level deep, also in list rows; `getGinkoItems` gives the same entries. Content files and the Studio still store ids.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `releaseAnchor` from `@lupinum/ginko/patterns`: a changelog page anchors a release by its entry's name, the part of `entry.id` after the slash, as the feed links it. A file named `v4-6-0.md` stays `#v4-6-0`; a release made in the Studio is now anchored `[#4](https://github.com/lupinum-dev/ginko/issues/4)-6-0`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a release to apply the renames and removals of new migration files to entries, unpublished and dated changes, open requests and saved views, and to delete the entries of a removed brick; `ginko check` names the entries this touches first.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a line to `ginko check` and `ginko release` that names the entries linking into a brick the release removes.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `ginko prepare-import`, `ginko files-export` and `ginko-platform import`: a website moves its content into the Studio with `ginko push`, and `ginko pull` writes it back as files.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `repeats` on a collection: at most one entry per week (such as a lunch menu), period tasks (`period: 'current' | 'next'`), and `current` and `next` on `useGinko` for that brick. An entry shows until its week is over.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add roles: the site file names them under `studio.roles` (`alone` and `withYes` list bricks or tasks), and an invited person holds one role instead of a list of tasks.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the stored end of an entry from `visible: { mode: 'until', … }` to `showUntil: { field, plusDays?, thenDelete? }`, the shape the site file writes, and remove `mode: 'always'` and the `Visibility` type.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `feeds` to `defineSite`: an RSS feed per collection at the address you write (one path or one per language), served by `@lupinum/ginko` and written by a static build. A collection says what an item reads with `feed: { title, date, description?, authors? }`; `posts()` and `changelog()` bring their own. The channel description is `seo.description` in the main language and the channel title in the others.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a site to state what Ginko guessed before: a collection needs `listing: { title }` and, with more than one language, `untranslated: 'hide' | 'fallback'`; a navigation tree is `tree: { parent }`, with `label` and `badge` naming the fields of its short name and badge; a file brick names its text field with `body`; a brick without pages names the page its preview opens with `preview` (patterns through `extend`, which also takes `listing` and `untranslated`); every site states its week in day keys, `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`, in place of `firstDayOfWeek`; task ids are checked, a collection has at most one `f.slug`, `timeZone` and `locales` have no default, a table with fixed rows is `f.rows(label, { rows: 'weekdays' | 'workdays' | [{ key, label }], fields })`, stored as one object per row (`{ mo: { … } }`), a removed row named in `retired` as `'brick.field.row': { drop: true }` (also a workday that leaves `week`) in place of a list with `min = max` and `unique` (`unique` stays on lists, where two rows may not share that column's value), and the stored model carries `format: 2`, so site and platform must run the same Ginko.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the status of a single to a status rule by name: write `status: { rule: 'opening-hours', plans: 'hourPlans' }` in place of `{ show: 'opening-hours', plans }`, and `hours()` of the patterns and of the gastro preset stores `{ rule: 'opening-hours' }` in place of `{ hours: true }`; a schema with the old shape is refused until the site releases again, and the hour plans are read only from the collection `plans` names.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `defineSite` to refuse a brick of the stored form, with a sentence that names the pattern to take from `@lupinum/ginko/patterns` or the preset, and a value that is no brick at all (`undefined` from a conditional spread, a string) with "bricks.faq is not a brick" and what to write.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the task keys `when: { from: 'ask', until: 'ask' }`, `when: { from: '@today', until: '@today' }` and `set` (fixed values of an edit task).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `format: 'icon'` for a text field (`f.text(label, { format: 'icon' })`): the name of a Lucide icon such as `book-open` (`lucide:book-open` names the same one), checked for its form and, where the set is known, against the set; a name with another prefix such as `docs:github` is an icon the site draws itself and is accepted as written; the bundle carries the drawing of each icon its entries use under `icons`, and the agent's input schema says how an icon name and a link target are written.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `format: 'link'` for a text field (`f.text(label, { format: 'link' })`): a page of the site, an anchor, a web address or a mail or phone link; a relative address such as `about/team` is refused with a sentence that says how to write it, a picked page reaches the site as its path in the bundle's language, and a picked page that leads nowhere is refused at save, while `ginko check` also reports a typed address of the site that leads nowhere.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change pages and server routes to give a price, closure or opening hours of a brick with a timeline the values of today, also from a bundle made before today, so a page no longer needs `valuesOn(item, today)`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `valuesOn(item, day)`: the values of a bundle entry on any day, as far as the bundle knows them, read from its `upcoming` and `holding`; a yearly change that names 29 February carries `leapDay`, so its leap years read right.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the mark `v-ginko`: a site marks the element that shows an entry, and the Studio's website view outlines it and opens its tasks on a click; the public website stays unchanged.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `plans` on a collection and the prefill tokens `@workWeek` and `@nextWorkWeek`: write a collection with `repeats` and period tasks instead. `ginko check` names what to write for each.

### Patch Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the check of dated changes: a day's changes are checked like a save of their fields on that day, so an end time before its start, a week that does not start on the site's first day and a second too long value of an already too long field are refused.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the check of a change for a later day letting a required field stay empty when the change makes it show: the whole entry is now checked before and after each day's changes.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the messages for a change that is not possible yet: they now say the key or field "is not available for a change yet" instead of "not built yet".

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the name of a dated change: control characters and right-to-left marks are refused in files, on the platform and in the Studio, so a name cannot turn the text around it.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `problems` to the JSON line of `ginko check`: one record per message with its code (`model.<kind>`, a message key, or `content.`, `candidate.` and `check.` codes), severity, file, line, field path and fix; a choice fault names the allowed values, an unknown fact names the site's facts, and a missing `/…` image in Markdown is an error.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the CLI's texts: a diff and a push without `--yes` say a change "would not be sent", `pull --dry-run` says "would write", and a push with a key that belongs to no person says which key to make.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the "otherwise" value of a dated change when the entry stores no value: it now reads the field's default, as the page does, and the sheet of a task with only fixed values says when they already hold for the entry.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Studio showing an old address such as "2026-11-01" as a weekday in the history: only the day of a dated change is shown as a date.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the draft check to refuse every problem it does not list as a warning, so a check added later cannot let a badly formed value into a draft.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a draft with only one day of a period: the missing day is a warning while it stays a draft and an error when it goes online, and the Studio no longer sends an empty day.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a warning to `ginko export` and `ginko import` that says how many stopped dated changes stay behind; the export records the count as `stoppedChanges`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useGinkoFact` and `:fact` to show the value that holds today, like `useGinko`, also from a bundle built before today.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the template features (pages, components and texts of events, menu, blog and the others) to the package, for the coming `ginko add`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a preload link for the Latin file of each web font to every page, so text no longer re-wraps when the font arrives; a site no longer needs its own server/plugins/font-preload.ts.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix footnotes: a note now shows its bold, italic, code and links, and an address in it becomes a link (before, the page showed the raw Markdown); the heading above the notes is in the reader's language (Fußnoten, Footnotes, Notas, Notes).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `lunch()` to one collection with one entry per week (`repeats`): the page reads `useGinko('lunch').value.current` and `.next`, and the tasks are "Mittagsmenü dieser Woche" and "Nächste Woche eintragen". `lunchPlans()`, `lunchWeekOn` and the `weekOf` option are removed.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko add`, `ginko remove` and `ginko update`: they put a template feature (events, menu, blog and the others) into a site made from a template, take it out again, and show what a newer release changed in it; a new site from `--template` notes its features in ginko.features.json, and `ginko check` reports a noted feature whose brick is not in the config.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Nuxt module so that it checks the site address before each build: a Vercel build with an example.com address stops, other builds warn. Remove the `build:before` hook from `nuxt.config.ts`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko model`: shows each brick with its home, address, fields, time rules, tasks and the files that read it, and each page with its address; the JSON line holds it all as data.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add page addresses from `ginko.config.ts`: a Vue page whose path is a path of `pages` or of a brick `route` answers at that line's path in every language, without `definePageMeta`. A site made from a template can delete its `modules/page-paths/`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `siteUrl` and `telHref` to `@lupinum/ginko`: a site no longer keeps its own `site-url.ts` and `app/utils/telHref.ts`, and `telHref` is auto-imported.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the guide in the package to the site file of this version (`studio`, `entries`, `showUntil`, roles), the recipes to `ginko add`, and the upgrade page to the steps that move a platform site from 0.18.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the guide to the package (`node_modules/@lupinum/ginko/guide/`): the docs pages for working on a site, as Markdown files for the installed version, with the new page "Work on a site with an agent".

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a draft without a time to save with empty required fields or too long texts: creating, saving, copying, undoing and releasing it refuse only values that are not well formed (a date that is no date, a time like 25:99, two list rows with one id) and return what is missing as warnings, while going online or getting a time still checks everything.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a yearly change on 29 February alone: it is refused with a clear sentence, because that day does not exist every year; 29 February as the first or last of longer days still works.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix slow writing of a content file that holds a very long line of spaces, or very many `![` or `-` in a row: it took seconds, now it does not grow with the length.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a link `$<brick>.<name>` so that it goes to the entry with that name, also when another entry of the brick has the word as its address.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a link by name from content files (`$authors.anna`) that pointed nowhere after an import, also in a brick without a slug field.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `ginko migrate` to name, on each file it rewrites or removes, the migration files that changed it, and to name a fill it does not run by its file name with `.ts`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove groups of requests and a yes for a later time: a request is decided alone and now, and a group member planned for a time is open again after the update.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix messages of `ginko connect`, `create-ginko` and the Nuxt module that still named the old keys `site` and `platform`: they now name `studio.id`, `studio.url` and `studio.bricks`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the refusal of a new field under a name that websites built before a rename still read, so it says what the name was.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `ginko push`: an old path in `$redirectFrom` that the site's `redirects` forward to an address of the collection is sent as that address, so the paths of a collection's former address keep working in files. A path that leads to no address of the collection holds back its entry, and the push names the path.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the allowed changes that `ginko check` and `ginko release` print: a line that does not name its place has the path in front (`promo.tasks: Tasks changed.`).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko pull` refusing a brick whose entry has an empty image with a translated alt from before, or a field stored as null.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko pull` stopping with "expected a document, but the input is empty" on an entry with an empty text, and refusing an entry whose translation was emptied in the Studio.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko pull` refusing an entry that has no value for a list field ("reads back with other values").

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko pull` stopping on every photo the Studio processed ("arrived with other bytes"): a photo comes as the Studio's copy without the hash of its original, and an original already in `public/` keeps its file.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko push --yes` that fails: the files it did not send keep their old note, so the next diff lists the change again and a pull refuses to overwrite them.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change useGinko, useGinkoEntry, useGinkoQuery and useGinkoNeighbors to say "write `await` before the call" when a page reads `.value` of the promise, instead of returning undefined.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the message for an `f.ref` whose `to` names a single: it now says the brick is a single instead of saying it does not exist.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the schema check of a release to refuse removing a stored `planned`: the platform's update converts it, so a release before that update no longer leaves the planned prices unconverted.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a release that refused a planned draft whose required publication date was empty: the release now fills it with the day of the plan's time, as the plan does.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko remove`, which deleted a feature's files while another file of the site still used them: it now refuses, writes nothing and names each use (a component tag, an import, an auto-imported composable or util, or a content link to an entry of a brick it takes out).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a planned draft or dated change whose run hits an unexpected error: it now stops with the reason "failed" and says so, instead of failing silently and staying planned.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a planned change that a full site budget stops on its day: it names that refusal as its cause instead of "fields missing or not valid".

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the share card: the photo and its fade were taller than the card, so their lower edge was cut off.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the order of entries sorted by a period when one side is missing: the missing side counts as empty.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the "Änderungen online ab" status of an entry with a dated change: a yearly change names the day it comes next, with its own weekday, and a change that already holds is no longer listed as coming.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a `timeline` of the wrong shape in ginko.config crashing or losing keys: it is now kept as written, and the site check names what is wrong.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a page announcing a change for a day after the entry stops showing: `upcoming` now leaves out changes after the entry's last shown day.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `upcoming` announcing a change for good on its own day while a change for certain days still covers that field: each field is now announced for the first day it really shows, and left out when a later change takes it over first.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the first release of a site with a docs collection being refused ("docs.icon: format cannot be changed"): the upgrade of a stored model takes `format: 'icon'` of a text field from the site file.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the refusal of the upgrade release when a list is still held: it now names planned changes too, and says to take them back and enter them again after the release.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the upgrade of a site released with 0.18 or older: its first release names every entry, turns lists into rows where the site file has rows and gives each person the role with exactly their tasks, or refuses and says why; `ginko check` shows the plan first.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a limit of 1 MiB per site for changes that wait (planned and unpublished changes); a change past it is refused until some are published or discarded, and an entry keeps at most five stopped changes.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the end of a week entry with `early: 'afterWorkdays'`: last week's entry now leaves `items` after the last workday, when the page already shows the coming week, and the Studio calls it over (a site that lists `items` sees that).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the texts of dated changes: a change of one day names that day once ("Jedes Jahr am 24. Dez."), a yearly change's first day carries its year when it starts in another year, cancelling a yearly change says in the history that it no longer comes back, and the file check names "yearly" and "name" as keys of a change.
- Updated dependencies [[`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82), [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82)]:
  - @lupinum/ginko-i18n@0.19.0

## 0.18.0

### Minor Changes

- [#150](https://github.com/lupinum-dev/ginko/pull/150) [`05c6945`](https://github.com/lupinum-dev/ginko/commit/05c69459b076ca87e9fee376098c10f3b15f66f7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko connect <address>`: after you confirm its code in the Studio, the website folder gets a publishing key, stored as the GitHub secret `GINKO_KEY` or shown once.

- [#152](https://github.com/lupinum-dev/ginko/pull/152) [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `ginko files-export` command: it saves the schema and the content/ files of a site, with their images, as an export folder that a platform can import.

- [#149](https://github.com/lupinum-dev/ginko/pull/149) [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `ginko-platform build` command: it builds the Studio of a platform project and, in production, first deploys the backend and starts its data migrations.

- [#152](https://github.com/lupinum-dev/ginko/pull/152) [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a demo site to `ginko-platform dev`: the first start of a local backend without sites loads the site "Demo", so the Studio has content to edit at once. `--no-demo` leaves it out.

- [#147](https://github.com/lupinum-dev/ginko/pull/147) [`103d424`](https://github.com/lupinum-dev/ginko/commit/103d4243c63e3ad0e9507a9efb0173eb1b3b4573) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `ginko-platform dev` command: in a platform project made by `create-ginko --platform`, it starts a local backend without a Convex account and the Studio on http://localhost:3100, and prints the sign-in codes in the terminal.

- [#149](https://github.com/lupinum-dev/ginko/pull/149) [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `GINKO_PLATFORM` to accept the Studio's address: `ginko release`, `check` and `export` read the Studio's discovery document and send their calls to the backend it names. The backend's own address keeps working.

- [#152](https://github.com/lupinum-dev/ginko/pull/152) [`ab3b70e`](https://github.com/lupinum-dev/ginko/commit/ab3b70e6ceb230f2de490c818553a4cde78d626c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `ginko-platform import` command: in a platform project, it loads an export folder into a site without content, on the local backend or with `--prod` on the production deployment of `ginko-platform setup`.

- [#149](https://github.com/lupinum-dev/ginko/pull/149) [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `ginko-platform setup` command: it puts a platform project online on Convex and Vercel, with sign-in mail through Resend, after four questions. `--dry-run` prints the steps first.

- [#149](https://github.com/lupinum-dev/ginko/pull/149) [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a version note to `ginko release` and `ginko check`: when the platform runs an older Ginko minor than the site, they say so on stderr and in `warnings`, and continue.

### Patch Changes

- [#154](https://github.com/lupinum-dev/ginko/pull/154) [`ed2eb8e`](https://github.com/lupinum-dev/ginko/commit/ed2eb8ebc757f20bbfee8077fc6a3ecc690c38e5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change ginko-platform build to say which rights the deploy key lacks when it cannot start the data migrations.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.18.0

## 0.17.1

### Patch Changes

- [#129](https://github.com/lupinum-dev/ginko/pull/129) [`fabcaa6`](https://github.com/lupinum-dev/ginko/commit/fabcaa6095a9364995aab0e8f9d42f82c9e6cdaf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the dev server not reading saved, new or removed files in `content/` again until a restart.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.17.1

## 0.17.0

### Patch Changes

- [#125](https://github.com/lupinum-dev/ginko/pull/125) [`96bf45b`](https://github.com/lupinum-dev/ginko/commit/96bf45b0f9de6647449b6624bbd684ddd7f1ef09) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.9 and math to KaTeX 0.19 (a site that installs `katex` itself needs `^0.19.1`); bare URLs and domains in text still become links.

- [#126](https://github.com/lupinum-dev/ginko/pull/126) [`c309803`](https://github.com/lupinum-dev/ginko/commit/c3098032b6ee20d9fd9132f7a97e95d0194ece0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change platform images to be files of the deployment: a build writes every image the published content names, and an image added later is fetched once and then cached for all regions.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.17.0

## 0.16.5

### Patch Changes

- Updated dependencies [[`9f3b9d7`](https://github.com/lupinum-dev/ginko/commit/9f3b9d73943446611c32a89086d26e93f6e77913)]:
  - @lupinum/ginko-i18n@0.16.5

## 0.16.4

### Patch Changes

- Updated dependencies [[`423e001`](https://github.com/lupinum-dev/ginko/commit/423e001a84473f31dc70478370adcc230b835581)]:
  - @lupinum/ginko-i18n@0.16.4

## 0.16.3

### Patch Changes

- [#112](https://github.com/lupinum-dev/ginko/pull/112) [`e4c1939`](https://github.com/lupinum-dev/ginko/commit/e4c193936874683ab2010174e43028d9d3d65175) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Studio freezing when you open a site you cannot use from another page: for a site being deleted, a site you no longer have access to, or after the session ended, the address changed but the old page stayed until a reload. Leaving such a site with ⌘K or Back no longer keeps its notice on the next page either.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.16.3

## 0.16.2

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.16.2

## 0.16.1

### Patch Changes

- [#106](https://github.com/lupinum-dev/ginko/pull/106) [`f725055`](https://github.com/lupinum-dev/ginko/commit/f7250554f1c5d1830ab760dbeb29a1e43cb4e211) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix sites downloading Ginko's message catalogs on every page: the texts of the Studio and the preview in six languages (about 20 KB gzip) were part of a site's main script whenever its pages used Ginko's composables, though only the preview page shows them. They now load with the preview page only.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.16.1

## 0.16.0

### Minor Changes

- [#104](https://github.com/lupinum-dev/ginko/pull/104) [`d207ad7`](https://github.com/lupinum-dev/ginko/commit/d207ad799be1eb09b70734673578feb5ca5b75c8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add frames for images: `f.image(…, { aspect: '3:4' })` or named frames (`{ card: '3:2', header: '21:9' }`). `<GinkoImage>` crops to the field's frame around the photo's focus point (`frame="card"` picks a named one), the Studio shows the photo in every frame and sets the focus point there (also from a gallery tile, a picture in a text and Files), and a picture in a text takes a frame too (`{aspect="4:3" fit="contain"}`, Format and Zuschnitt in the image menu).

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.16.0

## 0.15.1

### Patch Changes

- [#100](https://github.com/lupinum-dev/ginko/pull/100) [`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change dependencies to their latest non-major versions: new sites start on Nuxt 4.6.3, which fixes a security issue where dot segments in a request path bypass server middleware and route rules (GHSA-9v7c-q64q-vv33), and the packages require `@nuxt/kit` 4.6.3, `shiki` 4.6 and current icon sets. Existing sites should update `nuxt` to 4.6.3 too.

- [#99](https://github.com/lupinum-dev/ginko/pull/99) [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix missing pages showing raw JSON on Vercel: when curl, a monitor or a bot requested a missing address first, the page cache kept Nuxt's JSON error and served it to every browser. A cached address now always answers an error with the site's error page as HTML; `/api/`, `.json` addresses and `/__ginko/` keep Nuxt's choice.

- [#94](https://github.com/lupinum-dev/ginko/pull/94) [`f237499`](https://github.com/lupinum-dev/ginko/commit/f237499e22f93bd33f34436bc835eb09ad447e13) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Make `NUXT_PUBLIC_GINKO_NOINDEX=true` work on sites with the Nuxt SEO modules. `@nuxtjs/robots` writes robots.txt and the robots header there, and Ginko told it only about preview hosts, so a demo on its own address stayed indexable. Ginko now marks every host of such a deployment as not indexable in nuxt-site-config.

- [#101](https://github.com/lupinum-dev/ginko/pull/101) [`498fe18`](https://github.com/lupinum-dev/ginko/commit/498fe1854ee30c99cae12e370aef82df0040f8d4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the hosted platform's sign-in to Better Auth 1.7.12 (through `@lupinum/better-convex-nuxt` 1.0.0-rc.8): stricter checks of the sign-in token keys, current cookie rules and safer account flows. Sign-in with an email code works as before.

- [#99](https://github.com/lupinum-dev/ginko/pull/99) [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix cramped task sheets in the Studio on large screens: the sheet now grows with the screen (up to 60rem), and a field shows the main-language text beside its input only when the field itself is wide enough ([#96](https://github.com/lupinum-dev/ginko/issues/96)).
- Updated dependencies [[`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7)]:
  - @lupinum/ginko-i18n@0.15.1

## 0.15.0

### Patch Changes

- [#92](https://github.com/lupinum-dev/ginko/pull/92) [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix pages moving while images load: the card image (`::card{image}`) now gets the image's width and height (`imageWidth`, `imageHeight`), and so does the enlarged image of a figure.

- [#92](https://github.com/lupinum-dev/ginko/pull/92) [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix links to a draft or unpublished entry: the page now shows the link text without a link, instead of an address such as `$docs.kosten` that opens a 404.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.15.0

## 0.14.0

### Minor Changes

- [#90](https://github.com/lupinum-dev/ginko/pull/90) [`1140222`](https://github.com/lupinum-dev/ginko/commit/11402224fcc89dc2488cfb081eb41fd9376091c3) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change where a new or restored entry goes in a manually ordered collection (`order: 'manual'`): it is now first in the Studio list and on the website, not last, so editors no longer move it up one place at a time. Entries brought in by import, seed or a release keep the order they bring; auto-sorted collections and navigation trees do not change.

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.14.0

## 0.13.0

### Minor Changes

- [#88](https://github.com/lupinum-dev/ginko/pull/88) [`1fd53a1`](https://github.com/lupinum-dev/ginko/commit/1fd53a1524d9b5301ebf444982ccb5654b714b37) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Studio to one way of saving on every site: Speichern never puts anything online, and Veröffentlichen does.
  
  For editors: a new entry starts as a draft, and Speichern on an entry or a single page that is online (Startseite, Preise, Öffnungszeiten) keeps the change as unpublished changes. "Veröffentlichen …" puts it online now or at a time, "Verwerfen" goes back to the version on the website, and an entry of a collection can still go back to a draft. Today lists what waits, with a Veröffentlichen button. A task on Today (for example "Heute geschlossen") has Veröffentlichen as its main button, so it still goes online with one press; its Speichern keeps the change unpublished. Moves in the navigation tree still go online at once. An AI assistant connected to the site also saves without publishing, unless you ask it to publish.
  
  For site developers: remove `drafts` from `collection()` and `docsCollection()`; it is no longer an option. Schemas released with `drafts: true` or `drafts: false` still load and release. A file collection that lists its entries newest first by a date now always leaves out entries dated after the build day (before, only with `drafts: true`).

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.12.0

## 0.11.0

### Minor Changes

- [#84](https://github.com/lupinum-dev/ginko/pull/84) [`474281a`](https://github.com/lupinum-dev/ginko/commit/474281aba38171c9d8df8f5f1a90e9ed4c667c29) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `platform` to `defineSite`: the hosted platform's address can live in `ginko.config.ts`, so `pnpm dev` reads the hosted content without an `.env` file, in every clone and worktree. `NUXT_PUBLIC_GINKO_PLATFORM` still overrides it, and `pnpm local:dev` sets it to the local platform.

### Patch Changes

- [#81](https://github.com/lupinum-dev/ginko/pull/81) [`cb0c1fc`](https://github.com/lupinum-dev/ginko/commit/cb0c1fcec6235e99ecd71254b46b265ff84286f6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Studio's long-form text editor (rich and page texts) opening as a small box: it now starts at about half the screen.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.11.0

## 0.10.1

### Patch Changes

- [#79](https://github.com/lupinum-dev/ginko/pull/79) [`6ffd497`](https://github.com/lupinum-dev/ginko/commit/6ffd497242142a17656c8b7d0831c8b15351cd45) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the file route serving a platform's HTML page as a file with a one-year cache.

- [#78](https://github.com/lupinum-dev/ginko/pull/78) [`c5aebca`](https://github.com/lupinum-dev/ginko/commit/c5aebcaa82694154ce3e6d141297bc45feaca130) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `nuxt dev` answering 500 on every page with a Markdown text.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.10.1

## 0.10.0

### Minor Changes

- [#71](https://github.com/lupinum-dev/ginko/pull/71) [`6bd8ca6`](https://github.com/lupinum-dev/ginko/commit/6bd8ca6f2020017a09e66dd41d253ee52a9fd338) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a report for images and file links whose file is missing or not processed yet: the link check (build and `ginko check`) lists them like broken links, and dev prints one warning per file.

- [#76](https://github.com/lupinum-dev/ginko/pull/76) [`c9f4d4d`](https://github.com/lupinum-dev/ginko/commit/c9f4d4d6642a0555d2ad8df4dc7a28b582390ffe) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add forwarding for platform pages whose address an owner changed in the Studio: the old address answers with a 301 to the new one.

- [#69](https://github.com/lupinum-dev/ginko/pull/69) [`f71856e`](https://github.com/lupinum-dev/ginko/commit/f71856e00a12f9847982c1c2c12ed64a651d4171) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `import` to wait until the imported images are processed and to fail with the list of images that failed or timed out; `--no-wait` keeps the old behaviour and `--wait-timeout <seconds>` sets the limit.

- [#75](https://github.com/lupinum-dev/ginko/pull/75) [`7ec1afc`](https://github.com/lupinum-dev/ginko/commit/7ec1afc6685a7a16d86c7ad6c511729e4b07c2d9) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko prepare-import <folder> --map <map.json>`: turns a folder in the export format, filled from an old site, into one that Lupinum can import (downloads images, renames Markdown components, writes redirects).

- [#73](https://github.com/lupinum-dev/ginko/pull/73) [`1b23cbe`](https://github.com/lupinum-dev/ginko/commit/1b23cbe5ad6c20d595ac24d1f8fb3b6e826e0575) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change images from the platform to load from the site's own address (`/__ginko/file/…`) instead of the storage host, so a backend move cannot break images in caches and search results; JSON-LD image addresses are now absolute.

### Patch Changes

- [#70](https://github.com/lupinum-dev/ginko/pull/70) [`a824888`](https://github.com/lupinum-dev/ginko/commit/a824888e0bb0c186847d39215da54c7c73766799) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a Vercel production build without `NUXT_PUBLIC_GINKO_PLATFORM` passing and shipping a site that answers 503: it now stops with a clear error (other builds only warn).
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.10.0

## 0.9.0

### Minor Changes

- [#59](https://github.com/lupinum-dev/ginko/pull/59) [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Markdown parser to comark 0.8: heading anchors stay the same, and a code block without a code component now has `data-language` instead of `language`.

- [#59](https://github.com/lupinum-dev/ginko/pull/59) [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change component definitions to refuse prop names that end in `Html`, which a component would write as markup.

- [#63](https://github.com/lupinum-dev/ginko/pull/63) [`1fd5e90`](https://github.com/lupinum-dev/ginko/commit/1fd5e90582543baefb7729f61155156b9c6297d8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the docs side navigation to read its tabs and sections through Ginko's shared navigation rules, which the Studio's new navigation tree uses too; the navigation it shows stays the same.

- [#61](https://github.com/lupinum-dev/ginko/pull/61) [`b78c0a8`](https://github.com/lupinum-dev/ginko/commit/b78c0a8370390043eb9b83147a6f5feb6eab028d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the smaller copies and the focus point of a library picture to `::figure`, and a 4:3 `landscape` aspect ratio

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.9.0

## 0.8.0

### Minor Changes

- [#56](https://github.com/lupinum-dev/ginko/pull/56) [`5d6522a`](https://github.com/lupinum-dev/ginko/commit/5d6522ae3c6ab9059c8d0d4d8218aa60d2738fe5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `titleTemplate: false` to `useGinkoSeo` for a title that already names the site, such as a home page titled "<name> in Vienna".

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.8.0

## 0.7.0

### Minor Changes

- [#46](https://github.com/lupinum-dev/ginko/pull/46) [`7f7247d`](https://github.com/lupinum-dev/ginko/commit/7f7247d40c0d5efe43c4aacaadf169a27f5516f4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `facts` in ginko.config: texts quote fields of single bricks with `:fact{name="practice.price"}`, and pages, site search, Markdown twins and llms-full.txt show the value in effect today (a planned change from its date). The Studio shows such a component as a chip with the value the page shows, and any inline component without text of its own as a chip instead of an empty box. Also `useGinkoFact()` and `valueOn()`.

- [#46](https://github.com/lupinum-dev/ginko/pull/46) [`7f7247d`](https://github.com/lupinum-dev/ginko/commit/7f7247d40c0d5efe43c4aacaadf169a27f5516f4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a release check for facts: a release that removes a fact that texts still quote is refused and names those texts (`pnpm local:dev` shows a warning instead), and the pushed schema now includes `languages`, so the platform formats fact values the same way the site does.

### Patch Changes

- [#47](https://github.com/lupinum-dev/ginko/pull/47) [`0441339`](https://github.com/lupinum-dev/ginko/commit/0441339dcfe4ac4eb91f25507356f4b0bf0efbe3) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `.mcp.json` from `pnpm local:dev`: an agent in the site folder works in the local CMS once you have signed in.

- [#49](https://github.com/lupinum-dev/ginko/pull/49) [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add LocalBusiness subtypes (HealthAndBeautyBusiness, ProfessionalService, Store, Restaurant, TravelAgency and more) and Corporation, EducationalOrganization to `siteJsonLd` and `organizationLd`.

- [#51](https://github.com/lupinum-dev/ginko/pull/51) [`2130302`](https://github.com/lupinum-dev/ginko/commit/2130302340e8a2eeef38d133dfa8c6190d96e65e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a release that changes components: it now checks every stored text that can use them, so a removed prop or option cannot break a page, and the plan lists the change.

- [#49](https://github.com/lupinum-dev/ginko/pull/49) [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the text of `legal()` to the `page` Markdown profile, so an imprint can quote the address and contact as facts.

- [#48](https://github.com/lupinum-dev/ginko/pull/48) [`b018582`](https://github.com/lupinum-dev/ginko/commit/b018582cb88c4b49f7a770e2f26a857ed9df2703) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Markdown twin printing icon names (`lucide:book-open`) from untranslated text fields as text.

- [#49](https://github.com/lupinum-dev/ginko/pull/49) [`2c71cb5`](https://github.com/lupinum-dev/ginko/commit/2c71cb50361dda16d540107bb42885e8e72dc400) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `checkSite` accepting a reference from a platform brick to a file brick; it now names the field and how to fix it.

- [#53](https://github.com/lupinum-dev/ginko/pull/53) [`b35884f`](https://github.com/lupinum-dev/ginko/commit/b35884fbf408f09aeb58b1c31ca5aa1e8b7b7175) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the config lines of the allowed way to each rejected schema change in `ginko check` and `ginko release`, with the site's brick and field names filled in.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.7.0

## 0.6.7

### Patch Changes

- [#43](https://github.com/lupinum-dev/ginko/pull/43) [`ad2fb20`](https://github.com/lupinum-dev/ginko/commit/ad2fb208dd4e27c82944c60f781f3ba2f16a159d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add site search for platform content: on a site with platform bricks, `/__ginko/search/<locale>.json` (the docs search box and `search_docs`) is built from the published content and renewed like a page, so a page published in the Studio is found within a minute. Expired entries are left out.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.7

## 0.6.6

### Patch Changes

- [#41](https://github.com/lupinum-dev/ginko/pull/41) [`3b67f9f`](https://github.com/lupinum-dev/ginko/commit/3b67f9fc2477808c4fb74580b0bfd14bd77bc094) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a slow check on request paths: a URL ending in thousands of slashes no longer keeps the site's server busy for seconds.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.6

## 0.6.5

### Patch Changes

- [#39](https://github.com/lupinum-dev/ginko/pull/39) [`db38050`](https://github.com/lupinum-dev/ginko/commit/db380506aa6375d0408a4881fee4e382b54ee9c4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add an outline in the Studio preview: the page marks the text of the field you are editing and scrolls to it.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.5

## 0.6.4

### Patch Changes

- [#36](https://github.com/lupinum-dev/ginko/pull/36) [`02628b2`](https://github.com/lupinum-dev/ginko/commit/02628b2b2329bc769d9dfd0c358837afdb4d2af6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `seo.noindex` to the site config: the pages it names leave the sitemap and answer with `X-Robots-Tag: noindex`.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.4

## 0.6.3

### Patch Changes

- [#34](https://github.com/lupinum-dev/ginko/pull/34) [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `idPrefix` to `GinkoMarkdown`: it puts a prefix before every id and `#` link of one body, so a page that shows several bodies has no duplicate ids. The docs changelog uses it with each release's anchor.

- [#34](https://github.com/lupinum-dev/ginko/pull/34) [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `NUXT_PUBLIC_GINKO_NOINDEX=true`, which keeps a whole deployment out of search, its own address included. Use it for demos and for a site that runs on a preview address before its domain switch: robots.txt then disallows everything and every response sends `X-Robots-Tag: noindex`. Site responses now also send `Permissions-Policy: camera=(), geolocation=(), microphone=()`.

- [#34](https://github.com/lupinum-dev/ginko/pull/34) [`d451a07`](https://github.com/lupinum-dev/ginko/commit/d451a0764427989ad4abfb346c390a28d2955dd6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the generated share card of a page with an image to JPEG. As PNG such a card weighed 400-700 KB, and WhatsApp drops preview images over about 300 KB. Cards without an image stay PNG.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.3

## 0.6.2

### Patch Changes

- [#32](https://github.com/lupinum-dev/ginko/pull/32) [`d082b85`](https://github.com/lupinum-dev/ginko/commit/d082b856851dabbf1d02d06d2d5796c50a3f825d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the first `ops:import` into a new site on the hosted platform once more: the history entry of its first release no longer counts as an edit.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.2

## 0.6.1

### Patch Changes

- [#30](https://github.com/lupinum-dev/ginko/pull/30) [`f13ccdb`](https://github.com/lupinum-dev/ginko/commit/f13ccdbeeb6bc9eb84162ba25ceeacfe0fb3267e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the first `ops:import` into a new site on the hosted platform: the singles that its first release created from their defaults no longer block the import, and a single the export lacks keeps its defaults.
- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.1

## 0.6.0

### Minor Changes

- [#26](https://github.com/lupinum-dev/ginko/pull/26) [`ee8c8a9`](https://github.com/lupinum-dev/ginko/commit/ee8c8a982a64ee15a1cab906b7a3b58fe8c686e6) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `GINKO_CONTENT=platform`: a site whose bricks read files takes its content from the platform instead, in the build and in `ginko release`, without a code change.

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko-i18n@0.6.0

## 0.5.0

### Minor Changes

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add @lupinum/ginko/basics: site, legal, people, posts, authors, changelog, jobs, faq and downloads bricks.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add country and sessions to @lupinum/ginko/basics; move hours, notices, events and gallery into basics (preset-gastro re-exports them unchanged).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `breadcrumbJsonLd(steps, siteUrl)` to `@lupinum/ginko`: a JSON-LD BreadcrumbList from steps with `title` and `path`, such as the nodes of `useGinkoBreadcrumbs` (templates/_features/site/app/composables/usePageSeo.ts uses it).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `status` to bricks: a declared status line for the Studio's Today page.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the changelog basic to support drafts and scheduled entries: an entry dated after the build day stays out until the first build on or after its date, and `draft: true` holds an entry back.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `askAgainWhen` to `choices` fields: the Studio asks whether the choice is still right when the text it answers for changes.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `fields` to create tasks: the task asks and writes only those fields.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add an optional `language` field to the `downloads` brick of `@lupinum/ginko/basics`, so a list can say that a document is in another language (template files: `templates/_features/downloads/app/components/downloads/List.vue`).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `bookingUntil` (the last day the booking link shows) to `events()` and an optional `summary` to `sessions()` from `@lupinum/ginko/basics` (template files: `templates/_features/events/app/composables/useEvents.ts`, `templates/_features/events/app/pages/events/[slug].vue`, `templates/_features/sessions/app/composables/useSessions.ts`, `templates/_features/sessions/app/components/session/Row.vue`, `templates/_features/sessions/app/pages/programme.vue`).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `hours({ plans: 'hourPlans' })`: the hours name their hour plans in the stored schema (`status: { hours: { plans } }`), the release check refuses a key that is not a collection of hour plans, and the Studio's line for today reads only those plans.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add today's opening hours to the Studio's Today page: `hours()` declares `status: { hours: true }`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the site's `country` to page JSON-LD: `useGinkoSeo` fills `addressCountry` (and remote job applicants) where `siteJsonLd` or `jobJsonLd` got none.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change Markdown refs in page state to carry no table of contents: read `toc` from the loaded text, `(await useGinkoMarkdown(() => entry.value.data.body)).value?.toc`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `formatMoney(money, language, { wholeWithoutMinor: true })` for "€390" instead of "€390.00", and `offerJsonLd` in `@lupinum/ginko/basics` for a schema.org Offer with an optional VAT note (templates/_features/services/app/composables/useServices.ts).

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `unitCode` to `offerJsonLd(money, currency, { unitCode })` for a recurring price: `MON` per month, `ANN` per year give the Offer a UnitPriceSpecification for one such unit, with `valueAddedTaxIncluded` when given. The pricing feature of the templates (templates/_features/pricing/app/composables/usePricing.ts) uses it for the plans' Offers.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change an outdated translation to stay on the site until someone updates or confirms it, instead of being replaced by the main-language text; `fallback` now lists only missing translations.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `planned` to `single()` and `collection()`: a field whose value changes on a date (`{ field: 'price', next: 'nextPrice', from: 'priceFrom' }`). The platform stores the planned value only with its date, opens a task on the new value from that date on, leaves the plan out of create tasks (Studio and agent tools), and `ginko check` reports a task that changes the field without showing its plan.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change platform Markdown fields to `{ ref }` in page state, as file bricks already are, so a page's payload carries only the texts it shows.
  
  Site code that reads a text's tree from an entry (`entry.data.body.nodes`) gets nothing now: load it with `useGinkoMarkdown(() => entry.value.data.body)` or, for several texts in one `useAsyncData`, `fetchGinkoMarkdown(value)`. `<GinkoMarkdown>` needs no change. A client navigation loads a text it has not shown yet from `/__ginko/platform/<locale>/<rev>/md/…`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `authors` option to `posts()`: name the brick the post's authors come from, for example `people`.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `releaseAnchor(version)` to `@lupinum/ginko/basics`: the anchor of a release on a changelog page (`4.6.0` → `v4-6-0`). The changelog page of `@lupinum/ginko-docs` and the changelog feature of the templates (templates/_features/changelog/app/composables/useChangelog.ts, server/middleware/changelog-feed.ts) use it, so both keep the same public addresses.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `getGinkoItems(event, brick, locale)` for a site's own server routes (a feed, a calendar): the visible entries of a collection with their address, for file and platform bricks; `rssXml` in `@lupinum/ginko/basics` writes an RSS 2.0 feed (template files: `templates/_features/blog/server/middleware/news-feed.ts`).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a required field with `showWhen` to be required only while it shows: `price: f.money('Amount', { showWhen: { field: 'pricing', is: 'price' } })` now refuses a fixed price without an amount in the build, the Studio and agent tools, and accepts an entry on request without one (templates/_features/services/app/bricks/services.ts).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `after` to time fields (an end time must be later than its start) and `timeZone` to the gastro `eventJsonLd`, which then writes the start with the site's offset.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the default of `untranslated` for collections with a `route`: an entry is left out of a language until its required fields are translated there (no page, a 404 under its address, not in lists, the sitemap, hreflang or llms.txt); set `untranslated: 'fallback'` to list it there with a link to its main-language page.
  
  An outdated translation no longer hides anything, also with `'hide'`; only a missing one does. Collections without a `route` (authors, FAQ, dishes) keep `'fallback'` as their default. A missing slug or image description never counts as a missing translation. A link to an entry (`$blog.<name>`) in a translated text goes to its main-language page while the entry has no page in that language.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `wordsOf(value)`: the number of words of a Markdown value, also in lists where page state holds only `{ ref }`, for example for a reading time.

### Patch Changes

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Markdown twin and llms.txt slowing down on a title with a long run of spaces

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the message for text in square brackets that is no link or image (`![Bild(datei)` or `[sic]`): it now names the missing "]" or address and how to write brackets as text, instead of reporting an unknown component "span".

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a site refusing its own content as "bundle too large" when its texts are heavily formatted: the size limit now covers everything the platform allows (4 MiB of text plus 8 MiB of Markdown trees).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `nuxt dev` ignoring changes to `ginko.config.ts`: a saved change now restarts the dev server, and a save with an error is reported in the terminal while the site keeps running with the last good version.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a missing entry from useGinkoEntry showing the last entry instead of the 404 when other code, such as useGinkoMarkdown, read it first; it now throws on every read and is a `Readonly<Ref>`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a `ginko check` warning when a brick's field maxima can add up past the entry limit, so a schema does not allow entries the platform refuses at Save.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix llms.txt, the Markdown twin of a page, its 404 suggestions and the site search naming an entry without a `title` field by its id (`people/lena-hofer`): they now use the field its slug is made from, such as a person's `name` with `people({ route })`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `events()` from `@lupinum/ginko/basics` so `route` is optional: without it the events have no pages, and a site can still list them.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `pathOf` and `defaultDir` to `@lupinum/ginko/internal`: the file layout of `ginko export`, which the Studio's backup download uses too.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `$file.<id>` references inside fenced or inline code counting as picture uses: they are text now, for the file checks and for the `local:files-export` rewrite. An escaped backtick (`` \` ``) opens no code.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a warning to `local:files-export` that counts the entries it leaves out (drafts, entries scheduled for later and entries that belong to a draft) and names the first three, so they can be added in the Studio.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `local:files-export`: a content file marked `draft: true` stays out of the export, as it stays out of the build, instead of making the import refuse every entry.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add French, Italian and Arabic messages.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix llms.txt, link checks and Markdown block splitting slowing down on a long run of slashes, spaces or tabs, or on many unclosed `::snippet{`

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `grantGroups` to `@lupinum/ginko/internal`: a person's rights grouped by area, in the order of the site's schema.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `upcomingClosures` and `upcomingHolidayClosures` to leave out a public holiday that falls on a day the week already closes.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix upcomingPlans to end a plan's shown range on the last day planOn still gives to that plan.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix image descriptions accepting invisible control characters and bidi overrides: an image field's description now refuses them with the same message as a text field.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `local:import` for big and inconsistent exports: it refuses a collection over its maximum, an entry ID twice or two entries at one address before it clears anything, imports thousands of entries and references in smaller calls, prints no schema warning when there is none, and suggests running it again only when that can finish.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix links to entries in Markdown texts (`[Anna]($authors.<id>)`) after an import: they now point at the entry's new ID instead of showing as broken on the site.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix local imports on a busy machine: Convex's "Function execution timed out" is now read from `convex run` and the import tries again (up to three times, with growing waits).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the reason of a failed local command: it now shows the end of its error output, where the error is, instead of the first line.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `$file.<id>` references in platform Markdown texts: a picture, component image or link from the Files library is served with its current address, pixel size, smaller copies and library description, and a file that is gone is marked broken instead of loading nothing.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix HTML comments in Markdown (`<!-- TODO -->`) showing on the site as text: the parsed tree now leaves them out, also a comment around formatting or around whole paragraphs, and the stored text keeps them.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix Markdown reference links and images (`[Text][g]` with `[g]: https://…`): they now become normal links and images instead of an error about a component named "component".

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the robots tag of `useGinkoSeo({ noindex: true })` to `noindex, follow`, so a page kept out of search results (the menu's print page in templates/_features/menu/app/pages/menu/print.vue, a draft) no longer tells search engines to ignore its links.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the type of `unitCode` in `offerJsonLd` so editors suggest `MON` and `ANN`; other codes stay valid.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the home page getting a second Organization JSON-LD node from `seo.organization` when the page writes its own (`siteJsonLd`).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a PDF of the Files library used as a picture (`![x]($file.<pdf id>)`): the text is now refused with a hint to link the PDF instead.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a `route` option to `people()` from `@lupinum/ginko/basics`: with it, each person gets a web address (a slug made from the name) and a page, for example speakers. Without it the stored fields stay as they are. Template files that read a person's `url` and need the route: `templates/_features/sessions/app/pages/speakers/[slug].vue`, `templates/_features/sessions/app/pages/speakers/index.vue`, `templates/_features/sessions/app/components/session/Speakers.vue` and `templates/_features/sessions/app/composables/useSessions.ts`.

- [#24](https://github.com/lupinum-dev/ginko/pull/24) [`c28d1e3`](https://github.com/lupinum-dev/ginko/commit/c28d1e3e4ba1e558f8c71d7b69961f7474a221d1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a docs site whose bricks all live on the platform failing on every page: `#ginko/search` is now defined (empty) without file bricks.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Spanish label of `posts()`: "Artículos" instead of "Entradas", which the Studio uses for entries.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `ginko check` and `ginko release` refusing a release because of an entry the release does not change or one in the trash: only live entries the release writes, and only when they grow, must fit the entry limit (480 KiB, counted without Markdown trees), and the message names the entry.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the schema check to refuse a brick named `page` or `file`: `$page.…` and `$file.…` in Markdown texts always mean a page and a library file.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix every page downloading the Markdown component registry: only a page that shows Markdown loads it now.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the build of a site with two headings in Arabic script on one page: the search index no longer stops with "duplicate ID".

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the types of server auto-imports in a site that installs `@lupinum/ginko` from npm: `getGinkoItems` was `any` there.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `slugBases` to `@lupinum/ginko/internal`: the slug of a new entry per language before it is made unique, one rule for the platform and the Studio's preview of an entry not saved yet.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the script every page loads to about 20 kB (gzip) less: the core's message catalogs, the editors' texts of the schema and the preview's listener no longer reach the browser.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the order of a collection sorted by a translatable field (`jobs()` by title): each language's list now follows its own titles, not the German ones (templates/_features/jobs).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix French, Italian, Spanish and Arabic message texts: Arabic counts use all plural forms and Arabic punctuation, French uses narrow no-break spaces and the typographic apostrophe, and a few wordings read more naturally.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the silent loss of text after a block component without its closing `::` line: it is now refused with the line it starts on (Studio, agent tools, releases, `ginko check` and the build). Close every block component with a `::` line, also one at the very end of a text; for content files, `ginko check` and the build now fail and name the file and line.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove HEIC from the accepted upload types (`UPLOAD_TYPES`): the Files library cannot read HEIC photos. `local:files-export` now names a HEIC photo and says how to save it as JPEG.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a week saved as a mid-week day (a lunch week from Thursday) being accepted although the site never shows it: the field that holds a week start (`plans.field`, or the date a task presets to `@workWeek` or `@nextWorkWeek`) now needs the first day of a week, also in content files.
- Updated dependencies [[`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991), [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991)]:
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
  - @lupinum/ginko-i18n@0.4.0
