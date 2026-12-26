# @lupinum/ginko-preset-gastro

## 0.21.1

### Patch Changes

- Updated dependencies [[`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723), [`77f4128`](https://github.com/lupinum-dev/ginko/commit/77f4128407dff78b0e2b1bac6beab0814883a723)]:
  - @lupinum/ginko@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @lupinum/ginko@0.21.0

## 0.20.0

### Minor Changes

- [#187](https://github.com/lupinum-dev/ginko/pull/187) [`583be33`](https://github.com/lupinum-dev/ginko/commit/583be3333f6518a411824e75a2b615d3c89d2055) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `@lupinum/ginko-preset-gastro` to a deprecated re-export of `@lupinum/ginko/patterns`, which the next minor version removes. A site that updates keeps its stored model. To move, change the import and write the options that the upgrade guide lists.

### Patch Changes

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

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `lunch()` to one collection with one entry per week (`repeats`): the page reads `useGinko('lunch').value.current` and `.next`, and the tasks are "Mittagsmenü dieser Woche" and "Nächste Woche eintragen". `lunchPlans()`, `lunchWeekOn` and the `weekOf` option are removed.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the gastro bricks to patterns: `extend(menu(), { preview: 'menu' })` changes one, and the `source` option of every brick and the `route` option of `events()` are gone (`studio.bricks` and `entries` in the site file say where a brick lives and where an event's page is); the stored model of each brick stays the same.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the menu's price plan to a dated change: `nextPrice`, `priceFrom`, `priceOn` and `upcomingPrice` are gone, "Change a price" asks "Starts on" (`when: { from: 'ask' }`), and the menu has `timeline: { public: ['price'] }`, so `item.data.price` is today's price and `item.upcoming` holds the coming ones; a site on the preset drops `planned` and the two plan fields with this update, and the platform turns its stored planned prices into dated changes when it updates.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the opening hours to dated changes: a closure sets `closed` for some days and a season sets `week`, both as tasks of `hours()`, and `hoursOn`, `todayState`, `upcomingClosures` and the new `upcomingWeeks` read the bundle entry (`{ hours: { data, upcoming, holding } }`; the context has no `today`, any day reads what the bundle knows of it). Remove `hourPlans()`, `hours({ plans })`, `status.plans`, `closedOn`, `closed` on an item of other hours, `planOn`, `upcomingPlans`, `weekFor` and `closedOnClosure`; a schema with `status.plans` is refused and says what to write instead.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change "sold out" on the menu to a switch `soldOut` with the task "Gericht heute aus" for today (`menu()` has `timeline: { public: ['price', 'soldOut'] }`), and add the task "Saisongericht" for a dish on the menu the same days every year; remove `soldOutOn` and `dishOn`.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `needsApproval` from tasks and the option `lunch({ needsApproval })`: list the task under `withYes` of a role in `studio.roles`; a site file that still says it stops with that sentence.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change how a site is written: `defineSite`, `single`, `collection` and `f` of `@lupinum/ginko` take a new form. Breaking: a config of 0.18 stops with a message that names the keys to change, and the upgrade guide moves it.
  
  Each fact of a site is said once, in one place:
  
  - The site file says where a brick lives and where its pages are: `studio: { id, url, bricks }` replaces `site`, `platform` and `source: 'files'` on each brick; `entries: { blog: '/blog/[slug]' }` replaces `route` on a brick; paths in `pages` and `entries` are written without the language prefix. A collection with an address field (`f.slug`) needs its line in `entries`, or `null` for no page.
  - Tasks have short names: `tasks: ['add', 'edit', 'remove']`. Their labels are made from `item`, the words for one entry as they stand in the sentence (`item: { de: 'Leistung', en: 'a service' }` gives "Leistung hinzufügen" and "Add a service"). An own task that makes an entry is `kind: 'add'`.
  - `max` (500) and `order` (`'manual'`) of a collection, the limits of `f.number` and `f.file`, and `itemLabel` and `max` of `f.list` have defaults. `visible: { mode: 'until' }` is `showUntil`, and `status: { next: 'when' }` is `status: { show: 'next', field: 'when' }`.
  - A label can be one text in the main language; the other editor languages come from `i18n/studio/<locale>.json`, passed as `texts`.
  - `@lupinum/ginko/patterns` has the ready-made bricks as functions with options: `site()`, `legal()`, `notices()`, `people({ pages: true })`, `posts({ authors: 'people' })`, `jobs()`, `events()`, `sessions({ events: 'events', people: 'people' })`, `hours({ plans: 'hourPlans' })` and more. A brick that points to another brick takes that brick's key as an option. `extend` adds fields to one, replaces its tasks or changes its line on Today.
  
  `@lupinum/ginko-preset-gastro`: `events()` no longer needs `route` (in the new form the address is a line in `entries`).

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the stored end of an entry from `visible: { mode: 'until', … }` to `showUntil: { field, plusDays?, thenDelete? }`, the shape the site file writes, and remove `mode: 'always'` and the `Visibility` type.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change a site to state what Ginko guessed before: a collection needs `listing: { title }` and, with more than one language, `untranslated: 'hide' | 'fallback'`; a navigation tree is `tree: { parent }`, with `label` and `badge` naming the fields of its short name and badge; a file brick names its text field with `body`; a brick without pages names the page its preview opens with `preview` (patterns through `extend`, which also takes `listing` and `untranslated`); every site states its week in day keys, `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`, in place of `firstDayOfWeek`; task ids are checked, a collection has at most one `f.slug`, `timeZone` and `locales` have no default, a table with fixed rows is `f.rows(label, { rows: 'weekdays' | 'workdays' | [{ key, label }], fields })`, stored as one object per row (`{ mo: { … } }`), a removed row named in `retired` as `'brick.field.row': { drop: true }` (also a workday that leaves `week`) in place of a list with `min = max` and `unique` (`unique` stays on lists, where two rows may not share that column's value), and the stored model carries `format: 2`, so site and platform must run the same Ginko.

- [#157](https://github.com/lupinum-dev/ginko/pull/157) [`1716170`](https://github.com/lupinum-dev/ginko/commit/171617066e705f79813d5d887b013be6d9d15b82) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the status of a single to a status rule by name: write `status: { rule: 'opening-hours', plans: 'hourPlans' }` in place of `{ show: 'opening-hours', plans }`, and `hours()` of the patterns and of the gastro preset stores `{ rule: 'opening-hours' }` in place of `{ hours: true }`; a schema with the old shape is refused until the site releases again, and the hour plans are read only from the collection `plans` names.

### Patch Changes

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

- Updated dependencies [[`a27c119`](https://github.com/lupinum-dev/ginko/commit/a27c1191824ca9caaa2e84c4a1a81e78b19e99c7), [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b), [`f237499`](https://github.com/lupinum-dev/ginko/commit/f237499e22f93bd33f34436bc835eb09ad447e13), [`498fe18`](https://github.com/lupinum-dev/ginko/commit/498fe1854ee30c99cae12e370aef82df0040f8d4), [`f49df2f`](https://github.com/lupinum-dev/ginko/commit/f49df2f31154a621a7ec7c0ce82d0c037689633b)]:
  - @lupinum/ginko@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies [[`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22), [`586e83a`](https://github.com/lupinum-dev/ginko/commit/586e83a0d3f04a5f61e002d7e6950855b61b2b22)]:
  - @lupinum/ginko@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`1140222`](https://github.com/lupinum-dev/ginko/commit/11402224fcc89dc2488cfb081eb41fd9376091c3)]:
  - @lupinum/ginko@0.14.0

## 0.13.0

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

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add country and sessions to @lupinum/ginko/basics; move hours, notices, events and gallery into basics (preset-gastro re-exports them unchanged).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `fields` to create tasks: the task asks and writes only those fields.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change lunch and menu allergens to be asked again when the dish changes.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add availability to the menu and events: a dish can be taken off the menu ("Auf der Karte") or marked sold out for one day (quick task "Gericht heute aus"), an event can be marked fully booked (quick task "Veranstaltung ausgebucht"). `dishOn(dish, date)` gives the rule for the site, and `eventJsonLd` takes `soldOut`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change "Heute geschlossen" to work for any single day: the field is now labelled "Geschlossen am" with hints, and `upcomingClosures` lists a `closedOn` day after today, so the site announces tomorrow's closure. Each owner closure it returns has `field`, the bundle path of its reason. `closedOnClosure(hours, today)` gives that day alone, for a list without the days limit.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `menuCategories` and the `MenuCategory` type: the categories of `menu()` in menu order, so a site groups its dishes by the brick's own list (templates/_features/menu/app/composables/useMenu.ts).

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `noticesOn(notices, ctx, today)`: on a day the owner closed, it leaves out a notice that ends today, so "Fully booked today" no longer shows under "Closed today".

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `ends` to what `upcomingPlans` returns: the last day of a coming plan when it has one (a yearly season over New Year ends in the next year), so a site can show "1. November – 31. März: Winterzeiten" instead of the start only. The README now shows `hourPlans` and `lunchPlans` right after the bricks they plan.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `menu()`: "Preis ändern" now shows the planned price and its date, and the task "Preis ab …" (`menu.priceFrom`) is gone. Staff who only had "Preis ab …" need "Preis ändern" granted again; "Gericht hinzufügen" no longer asks for a planned price.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `hours({ plans: 'hourPlans' })`: the hours name their hour plans in the stored schema (`status: { hours: { plans } }`), the release check refuses a key that is not a collection of hour plans, and the Studio's line for today reads only those plans.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add today's opening hours to the Studio's Today page: `hours()` declares `status: { hours: true }`.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `after` to time fields (an end time must be later than its start) and `timeZone` to the gastro `eventJsonLd`, which then writes the start with the site's offset.

### Patch Changes

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the "Betriebsurlaub und Ausnahmen" task to also show how many days ahead the website announces a closure ("Schließungen ankündigen (Tage vorher)", with a hint), so the owner learns when guests first see it.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a hint to the reason of a closure or exception: keep it short, because the website shows it as written.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the public holiday setting to explain itself: a hint says it covers every public holiday, that "wie am Sonntag" takes the Sunday hours of that day, and that a single holiday gets other hours as an exception. The option "normal" now reads "normale Zeiten des Wochentags".

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `isLunchPlaceholder`, which tells a lunch day that still holds the placeholder dish of a fresh site, so a site can leave out its allergen line.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the labels of the two opening times of a day from "Mittag/Abend von/bis" to "Öffnet um", "Schließt um", "Öffnet wieder um" and "Schließt wieder um", so winter hours in the first period no longer read as lunch. The stored field names stay.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a hint to a notice's "Gilt bis": leave it empty to keep the notice until you remove it.

- [#21](https://github.com/lupinum-dev/ginko/pull/21) [`80f93a4`](https://github.com/lupinum-dev/ginko/commit/80f93a4f6bd171e1146b929913254039becdd991) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change three Studio labels of the gastro preset: the menu category “Desserts” is “Nachspeisen” in German, the hour plans are “Öffnungszeiten ab Datum” (“Opening hours from a date”), and the English holiday task reads “Holiday closures and exceptions” like its field.

- [#23](https://github.com/lupinum-dev/ginko/pull/23) [`7b165c2`](https://github.com/lupinum-dev/ginko/commit/7b165c25e17ed2f4fb50e8054febf618a6af10d7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `upcomingClosures` and `upcomingHolidayClosures` to leave out a public holiday that falls on a day the week already closes.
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
