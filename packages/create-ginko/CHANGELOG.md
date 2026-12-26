# create-ginko

## 0.21.1

No changes in this release.

## 0.21.0

### Patch Changes

- [#198](https://github.com/lupinum-dev/ginko/pull/198) [`a89fe17`](https://github.com/lupinum-dev/ginko/commit/a89fe17595e40ad1923d1debce1b1fe1dacd5852) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change new sites to start with nuxt-og-image 7.4.1.

## 0.20.0

### Minor Changes

- [#187](https://github.com/lupinum-dev/ginko/pull/187) [`583be33`](https://github.com/lupinum-dev/ginko/commit/583be3333f6518a411824e75a2b615d3c89d2055) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove the deprecated option `--preset` and its starters. The command stops and names the template to use: `--template restaurant` for `gastro`, `--template docs` for `docs`.

### Patch Changes

- [#190](https://github.com/lupinum-dev/ginko/pull/190) [`220f87c`](https://github.com/lupinum-dev/ginko/commit/220f87c24cd1bb47d037a1936e86b1ad4f351bb7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the README of the templates: a brick moves to the Studio when you name it in `studio.bricks`, and the blog gets free pages with `npx ginko add pages`. Before, both named keys that `ginko.config.ts` no longer has.

- [#195](https://github.com/lupinum-dev/ginko/pull/195) [`2f5b52c`](https://github.com/lupinum-dev/ginko/commit/2f5b52cbe123429374f1c8a88ecefc547b9430f7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix sample texts in English on German and Italian pages: the lunch dishes of the restaurant template, and the names of the planned closures in the restaurant and local-business templates.

## 0.19.2

### Patch Changes

- [#166](https://github.com/lupinum-dev/ginko/pull/166) [`b7989cd`](https://github.com/lupinum-dev/ginko/commit/b7989cdb8a1f39fbacc74986e61c502a769dcdd1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix two high-severity security advisories in installed dependencies (GHSA-g5c8-w9fp-h5vm, GHSA-37g9-w4hg-h9qr).
  
  Better Convex is now 1.2.0 with `convex-helpers` 0.1.132, and Convex is 1.52.0 with `ws` 8.23.1.

- [#170](https://github.com/lupinum-dev/ginko/pull/170) [`55b2eb5`](https://github.com/lupinum-dev/ginko/commit/55b2eb5a3f75bbaa3f38a4da2d5816d2242d8bf5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the declared Node versions to 22.22.3+, 24.15+ or 26, in every package and template.
  
  These are the versions that Nuxt 4.7 supports. The packages said 22.18 and any 24 before, so `npm create ginko` gave no warning on a Node version that Nuxt then refused.

## 0.19.1

### Patch Changes

- [#162](https://github.com/lupinum-dev/ginko/pull/162) [`dd0562e`](https://github.com/lupinum-dev/ginko/commit/dd0562ee9afd57095074441dc566e391d5588388) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change new sites to require Nuxt 4.7.1 or newer. Nuxt 4.7.0 writes Vue into the server output as an ES module only, so a CommonJS dependency that loads Vue, such as `@lucide/vue`, stops the server on Vercel with `ERR_REQUIRE_ESM`, and every page answers 500.

## 0.19.0

### Minor Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the starter, the gastro presets and the templates to await their reads, read references as entries and mark untranslated texts with `item.lang`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the keys of a content file that are no fields to start with `$`: `$draft: true` and `$redirectFrom` replace `draft` and `redirectFrom` (now free field names), an unknown `$` key is an error, `$publishAt: 2026-12-01T09:00` puts an entry online at a time in the site's time zone while a date field in the future no longer hides it, a collection may name its date field in `publishedOn` (the posts and changelog patterns do, and `ginko check` notes a date that does not fit `$publishAt`), `ginko check` notes each entry whose `$publishAt` is still to come (it needs a build that day), and an entry's `data` no longer carries `draft` or `redirectFrom`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the gastro starters to show a dish's price from `dish.data.price`; `priceOn` is gone.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a site to state what Ginko guessed before: a collection needs `listing: { title }` and, with more than one language, `untranslated: 'hide' | 'fallback'`; a navigation tree is `tree: { parent }`, with `label` and `badge` naming the fields of its short name and badge; a file brick names its text field with `body`; a brick without pages names the page its preview opens with `preview` (patterns through `extend`, which also takes `listing` and `untranslated`); every site states its week in day keys, `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`, in place of `firstDayOfWeek`; task ids are checked, a collection has at most one `f.slug`, `timeZone` and `locales` have no default, a table with fixed rows is `f.rows(label, { rows: 'weekdays' | 'workdays' | [{ key, label }], fields })`, stored as one object per row (`{ mo: { … } }`), a removed row named in `retired` as `'brick.field.row': { drop: true }` (also a workday that leaves `week`) in place of a list with `min = max` and `unique` (`unique` stays on lists, where two rows may not share that column's value), and the stored model carries `format: 2`, so site and platform must run the same Ginko.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `v-ginko` marks to the templates, so the Studio's website view outlines what each element shows and opens its tasks on a click.

### Patch Changes

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add an AGENTS.md to every new site: where the guide is, the commands as the site's package manager runs them, where things are, and the rules for an agent that works on the site.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the date shift of a new site: a brick with `repeats` moves only its start field to the current week.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ginko add`, `ginko remove` and `ginko update`: they put a template feature (events, menu, blog and the others) into a site made from a template, take it out again, and show what a newer release changed in it; a new site from `--template` notes its features in ginko.features.json, and `ginko check` reports a noted feature whose brick is not in the config.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the phone menu of the templates: its code loads on the first tap, focus or hover, so every page loads about 12 kB less script.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a new site so that it ignores `.mcp.json`, which holds a local agent key.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the starters and templates to Nuxt 4.7: Nuxt 4.6.4 no longer builds a new site, because a fresh install takes Vite 8.4.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix messages of `ginko connect`, `create-ginko` and the Nuxt module that still named the old keys `site` and `platform`: they now name `studio.id`, `studio.url` and `studio.bricks`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the stored end of an entry from `visible: { mode: 'until', … }` to `showUntil: { field, plusDays?, thenDelete? }`, the shape the site file writes, and remove `mode: 'always'` and the `Visibility` type.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a "Closed today" line above the gastro starters' week table on a day the owner closed in the Studio, with the reason when one was given.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the gastro starters' page: the week and the menu are read through `valuesOn(item, today)`, so a page built before today shows today's season, closure and dish sold out.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the templates: their RSS feeds are `feeds` lines in `ginko.config.ts`, and `modules/feeds/` and `server/middleware/*-feed.ts` are gone. A changelog feed item's title is the version itself (`4.6.0`, was `Version 4.6.0`), a feed's channel title is `<site name>: <brick label>` (the posts feed reads "Posts" where it read "News") and its description `seo.description`, and a release's anchor on the changelog page is its entry's name (`v4-6-0.md` gives `#v4-6-0`, as before).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the templates: the blog template's tag pages answer at `<news page>/tags/<tag>` in every language, like the other templates; the restaurant's print page is the page `menuPrint` (in `seo.noindex`), so its link works whatever the main language is; `app/routes.ts` is gone.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the templates so that `ginko.config.ts` writes the languages and each page path as plain data, without `localized()`: a string is the same path in every language, a map names the path per language. `--locales` edits only `ginko.config.ts`.

## 0.18.0

### Minor Changes

- [#149](https://github.com/lupinum-dev/ginko/pull/149) [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a `build` script and a `vercel.json` to the platform project, so Vercel builds it with `ginko-platform build`.

- [#149](https://github.com/lupinum-dev/ginko/pull/149) [`d89413d`](https://github.com/lupinum-dev/ginko/commit/d89413d2b7ab21863e349bd91c3704587f44b808) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add "Put it online" to the platform project's README, and a `.vercelignore` that keeps the local backend's data out of a Vercel deploy.

- [#147](https://github.com/lupinum-dev/ginko/pull/147) [`103d424`](https://github.com/lupinum-dev/ginko/commit/103d4243c63e3ad0e9507a9efb0173eb1b3b4573) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `--platform`: `npm create ginko@latest my-cms -- --platform` creates a platform project that runs the Studio and a local backend with `npm run dev`.

### Patch Changes

- [#139](https://github.com/lupinum-dev/ginko/pull/139) [`dbd5628`](https://github.com/lupinum-dev/ginko/commit/dbd5628856cc0d5219bbd0269e8587aaca02f651) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix leftovers in a site from a template: the labels of the bricks keep only the languages of the site, `--locales` also removes the texts in `app/app.config.ts` and the message files in the folders of `i18n/` and names the languages in the README, and the files no longer start with a "Synced from templates/_features" line of the Ginko repository.

## 0.17.1

### Patch Changes

- [#134](https://github.com/lupinum-dev/ginko/pull/134) [`9a7d2d7`](https://github.com/lupinum-dev/ginko/commit/9a7d2d7a99095e7f5d1260ac4e756b05857e9232) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the `starter` and `docs` templates stopping at the first image you add: they now come with `sharp`, like the other templates.

## 0.17.0

### Minor Changes

- [#122](https://github.com/lupinum-dev/ginko/pull/122) [`a34d1a4`](https://github.com/lupinum-dev/ginko/commit/a34d1a42f9401cc1242c0196378fe0fe9758862b) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add hooks to the template features, so a template can bring its own header actions, menu and lunch top, event list and header, page header and lists of posts, people and documents, and restyle header, notice, footer and dishes through stable `data-*` names.

### Patch Changes

- [#124](https://github.com/lupinum-dev/ginko/pull/124) [`5da463d`](https://github.com/lupinum-dev/ginko/commit/5da463db3255a29d49b5c3fc9d83b63d25ec2afe) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a production build that never ends: the templates look up their optional files with a relative `import.meta.glob` pattern. With an aliased pattern (`~/…`), rolldown before 1.3 could block all its worker threads on a build machine with two cores, so the client build stopped at "transforming..." until the host's time limit.

## 0.16.5

No changes in this release.

## 0.16.4

No changes in this release.

## 0.16.3

No changes in this release.

## 0.16.2

No changes in this release.

## 0.16.1

No changes in this release.

## 0.16.0

No changes in this release.

## 0.15.1

### Patch Changes

- [#100](https://github.com/lupinum-dev/ginko/pull/100) [`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change dependencies to their latest non-major versions: new sites start on Nuxt 4.6.3, which fixes a security issue where dot segments in a request path bypass server middleware and route rules (GHSA-9v7c-q64q-vv33), and the packages require `@nuxt/kit` 4.6.3, `shiki` 4.6 and current icon sets. Existing sites should update `nuxt` to 4.6.3 too.

## 0.15.0

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

No changes in this release.

## 0.10.1

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.0

### Minor Changes

- [#64](https://github.com/lupinum-dev/ginko/pull/64) [`409df79`](https://github.com/lupinum-dev/ginko/commit/409df791c869eefcdaa91c209cb2aa9b7e5411e9) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change docs pages (`docsCollection`) and the free pages of the starter templates to use drafts: on the platform, Speichern on a live page keeps the change unpublished until Veröffentlichen; pass `drafts: false` to `docsCollection` to keep one-step saving.

### Patch Changes

- [#59](https://github.com/lupinum-dev/ginko/pull/59) [`f753aa7`](https://github.com/lupinum-dev/ginko/commit/f753aa7a12162b6ce2ff764a8667bc2b4bea3d80) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change new sites to start with Nuxt 4.6.2, Vue 3.5.44, nuxt-og-image 7.0.7 and vue-tsc 3.3.13.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.7

No changes in this release.

## 0.6.6

No changes in this release.

## 0.6.5

No changes in this release.

## 0.6.4

No changes in this release.

## 0.6.3

No changes in this release.

## 0.6.2

No changes in this release.

## 0.6.1

No changes in this release.

## 0.6.0

### Patch Changes

- [#28](https://github.com/lupinum-dev/ginko/pull/28) [`3246028`](https://github.com/lupinum-dev/ginko/commit/3246028d0b767801950f6f54f49e7edddd204143) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the first release of a template or a docs home on the platform: every required field of a single now has a default (or is optional), so the platform can create its entry.

## 0.5.0

### Minor Changes

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the blog template (`--template blog`): posts with tags, authors, reading time, older and newer links, and an RSS feed per language. The company and nonprofit news pages gain the same tag pages, reading time and older/newer links.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `--template <name>` and `--locales <codes>`: a complete starter site from Ginko's templates, with the languages you pick (the first is the main one) and its sample dates moved to the current week; `--preset` and `--locale` still work and print that they are deprecated.

### Patch Changes

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the example command after the list of templates: it names the starter, the template to begin with.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `--template`: a restaurant site now opens with the current lunch week, since the lunch `weekOf` date moves with the other sample dates.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `--template` sites on Nuxt 5: the font preload plugin and the news feed now type-check, because they use `useServerHooks()` and a relative import of `ginko.config.ts`.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `--locales` with a new main language for content whose translation has no frontmatter (only text): the main file's fields, such as a changelog's version and date, now move to the new main file instead of failing the build.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `--locales` with another main language: an image keeps its file when only its alt text is translated.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `--locales` with another main language: a nested content field it cannot read now stops the copy with the file and field named, instead of being swapped whole and failing the site's build later.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `--locales` with another main language: a translated photo text or list (gallery, lunch days, closures) now keeps its photo, prices and dates in the new main file instead of failing the build.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the gastro starter's menu page: it leaves out a dish turned off with "onMenu" and marks a dish sold out today, by the preset's `dishOn` rule.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix --locales with a new main language: fields only the main file has move to the new main file, and the old main page keeps its address.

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
