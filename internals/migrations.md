# Migrations

Temporary compatibility code that is still active. Each entry says why it exists, since when, what depends on it,
the exact condition for removing it and the tracking issue when there is one. Remove the code and its entry together.

## Data migrations run by themselves after a deploy

The platform's one-time data migrations are list entries in `packages/ginko-server/convex/lib/migrations.ts`
(`MIGRATIONS`). Nobody runs them by hand:

- A production build (`ginko-platform build`, also the build of `apps/platform`) calls
  `npx convex run --prod migrations:runPending` right after `convex deploy`. It starts the next migration that has not finished and prints one line, for example
  `Migrations: all 5 done.` or `Migrations: started <name> (2 pending)`. The migrations run in the background, one
  after the other, in list order; the build does not wait for them. If the call fails, the build only warns: the new
  backend is live already. A platform deployed without this command runs the same two commands.
- `pnpm local:dev`, `scripts/setup-local.ts`, the platform e2e run and the platform template test call it on the local
  backend (`prepareLocalBackend`), so local backends that keep their data are migrated too.
- A fresh deployment (no site, no run recorded) records every migration as done without running any.
- `npx convex run ops:status` shows `migrations`: how many are done, which are pending, the running one, and a stopped
  one with its error (a page that threw, or a job canceled in the dashboard). A stopped migration starts again from
  where it stopped with the next deploy (or the next `runPending` call); it is not retried in a loop.
- Each run is a row in the `serverMigrations` table. `migrationsApplied` is something else: the content migrations
  that a site's own config sends with a release.

Hosted production, with Matthias's OK, in this order:

1. Back up production before the release that brings a new migration reaches the production branch: in the Convex
   dashboard (the production deployment's backups), or with the plain Convex CLI
   `npx convex export --path <file>.zip` in the production checkout's `packages/ginko-server` (the `better-convex`
   wrapper has no `export`; the key in that `.env.local` must be allowed to export). A merge deploys Convex and starts
   the migrations by itself, so a backup after the merge is too late.
2. Merge to the production branch. The Vercel build deploys Convex, starts the migrations, then builds the Studio.
3. Read the `Migrations:` line in the build log, then `ops:status` until nothing is running or stopped.

Rules for a new migration:

1. Safe to run again, page by page. A restart repeats at most the page of an action step.
2. Expand/contract: the release with the migration reads the old and the new shape (an old Studio tab and the new
   backend keep working while it runs); removing the old shape is a later release.
3. A step takes `{ run, cursor }` (`stepArgs`), does one page that fits one mutation and ends with `advance(ctx, run,
   next)` (`next = null` after the last page); a mutation step calls it in the same transaction, an action step through
   `internal.migrations.advance`. Steps never schedule themselves.
4. Rewritten editable content raises `rev` and `fieldRevs`, so a Studio draft of the old text gets a conflict; changed
   published output raises `contentRev`, so bundle caches refresh.
5. A new date-prefixed name, appended to the list; never renamed or reused. A changed step (other table, index or
   meaning of the cursor) is a new list entry. Rerunning `entries.migrateStorage` after a parser change is a new
   entry that points at it.
6. It stays in the list, with its step, until the next major version: self-hosted platforms can skip versions, so
   "it ran on every deployment" can never be known. The major's release notes say "update to the last version before
   it first and wait until `ops:status` shows no pending migration and `migrations.skipped` is empty"; contract steps
   ship with that major, and their gate is the same: no pending migration and no skipped site.
7. An entry in this file, and a test that runs it through `migrations:runPending`.
8. A step that changes sites reads the stored model as it is (raw shapes, never through the new `checkSchema`), leaves
   a site without the old things as it is, and converts each site in its own transaction (`eachSite`, a nested
   mutation that throws `notConverted`): a site it cannot convert is logged and listed by slug in `ops:status`
   (`migrations.skipped`, with the site's id and the error's class or code), and the other sites go on. The site step
   is an internal mutation that takes `{ site }`, so a fixed site can be run again by hand; when it succeeds, the site
   leaves `migrations.skipped` (`clearSkipped`). A test for each of the three, and one for the rerun.

## Entry storage: trees in `entryTrees`, text-only budget, separate trash (`2026-10-14-entry-storage`)

- **Why:** Markdown trees moved from the entry row (`entries.trees`) to the `entryTrees` table, the budget counts only
  an entry's text (`bytes` = core `entryBytes`), removed entries count in `sites.trashBytes` instead of `sites.bytes`,
  and the bundle's `updatedAt` comes from `entries.contentAt` instead of change rows. Rows written before this have
  trees on the row, budget bytes with trees, and none of the new fields.
- **Introduced:** 14 October 2026.
- **Compatibility code:**
  - `convex/schema.ts`: `entries.trees`, `entries.treeBytes`, `entries.contentAt`, `sites.trashBytes` and
    `sites.treeBytes` are optional.
  - `convex/bundle.ts` `storedTrees`: falls back to the legacy `entries.trees`; `updatedAt` falls back to
    `_creationTime` for a row without `contentAt`.
  - `?? 0` on `treeBytes` and `trashBytes` in `lib/lifecycle.ts` `countersOf`, `lib/write.ts` `commitEntry`,
    `release.ts` and `seed.ts`.
- **Dependents:** every deployment with entries written before the introduction date (local backends, hosted
  production). Until the migration ran there, its counters are approximate: `bytes` still holds trees and trash,
  so the budget checks are stricter, never looser; the trees guard sees only trees written since.
- **Steps:**
  1. Deploy this code (expand step). Writers already put trees into `entryTrees` and clear `entries.trees`.
  2. The list runs `entries:migrateStorage` (10 entries per page), and later `2026-10-15-recount-storage`
     (`entries:recountStorage`, one site per page), which sets each site's `bytes`, `trashBytes` and `treeBytes` to
     the sums over its entries.
  3. Optional check: `entries:storageStatus '{}'` (one site per call; pass the returned `cursor` until `isDone`):
     every site `legacyRows: 0`, `countersMatch: true`, `overLimit: []`.
  4. Contract step (next major, rule 6): remove `entries.trees` from the schema, make `entries.treeBytes`,
     `entries.contentAt`, `sites.trashBytes` and `sites.treeBytes` required, delete the fallbacks and the `?? 0`
     above, and give the rows that tests insert directly (`packages/ginko-server/test/setup.ts` and others) the new
     fields. Convex refuses this deploy while any row still has `trees`, which is a safety net.
- **Rollback after step 2:** the code before this change parses rows without `trees` per request (slower, correct);
  run its `entries:rebuildTrees` to restore its trees and counters.
- **Removal condition:** the next major version, with step 4.

## Unused `sites.orderRevs` (`2026-10-15-drop-order-revs`)

- **Why:** the old `entries.reorder` sent the whole order of a brick with an `orderRev`, and `orderRevs` (one count
  per brick on the site row) caught a concurrent reorder. `entries.move` writes one order value per move, so nothing
  reads or writes `orderRevs` any more. Sites stored before the change still hold it.
- **Introduced:** 15 October 2026.
- **Compatibility code:** `convex/schema.ts`: `sites.orderRevs` is optional; the step `sites:dropOrderRevs` unsets it.
- **Dependents:** every deployment with sites created before the introduction date (local backends, hosted production).
- **Steps:**
  1. Deploy this code. Nothing writes `orderRevs` from now on; the list runs `sites:dropOrderRevs` (one page).
  2. Contract step (next major): remove `orderRevs` from `convex/schema.ts`, delete `dropOrderRevs` and its list
     entry. Convex refuses this deploy while any site still has the field, which is a safety net.
- **Removal condition:** the next major version, with step 2.
- **Tracking issue:** none yet.

## Storage addresses in Markdown texts become `$file` references (`2026-10-15-markdown-storage-urls`)

- **Why:** before `$file.<uploadId>` existed, the Studio wrote a picture pasted into a Markdown text as its storage
  address (`http://127.0.0.1:3210/api/storage/…` locally). Such a file has no file reference: the daily sweep purges it
  after 7 days (the text then shows a hole), Trash does not warn and backups leave it out, and an export carries the
  host it was written on. The migration rewrites every address that matches a current storage address of one of the
  site's uploads (original, processed file or variant) to `$file.<uploadId>`, then rebuilds the entry's trees and
  file references; addresses that match nothing stay. The recount after it sets the site counters.
- **Introduced:** 15 October 2026.
- **Compatibility code:** the step `migrations:markdownStorageUrls` in `packages/ginko-server/convex/migrations.ts`.
  Nothing else reads old addresses.
- **Dependents:** every deployment whose texts hold storage addresses: local backends with pictures pasted into texts,
  and possibly hosted production.
- **Steps:** deploy; the list runs it (10 entries per page).
- **Removal condition:** the next major version. Then delete the step, its list entry, its tests in
  `packages/ginko-server/test/files.test.ts` and this entry.
- **Tracking issue:** none yet.

## WebP copies for images uploaded before they existed (`2026-10-12-image-variants`)

- **Why:** new image uploads get WebP copies at 480, 960 and 1600 px for srcset; images processed before that have
  none (`uploads.variants` missing).
- **Introduced:** 12 October 2026 at the latest.
- **Compatibility code:** the step `images:variantsMigration`; `uploads.variants` is optional (missing = not made yet).
  `images:backfillVariants` stays as the follow-up of an import (`seed.ts`), not as a migration.
- **Dependents:** deployments with images uploaded before the variants (hosted production, older local backends).
- **Steps:** deploy; the list runs it (20 uploads per page, a Node action).
- **Removal condition:** the next major version. Then delete the step and its list entry; `variants` can stay optional
  because an import still fills it later.
- **Tracking issue:** none yet.

## The figure's edge choice `focus` (retired prop and its CSS)

- **Why:** a figure now keeps the focus point of its library picture in view (D57), so the editor no longer offers
  the figure's own `focus` (`top`, `bottom`, `left`, `right`). Texts written before still have it; refusing it would
  make them fail the check when they are saved again.
- **Introduced:** 26 October 2026.
- **Compatibility code:** the `focus` prop with `retired: true` in `packages/ginko-components/src/registry-media.ts`,
  the `focus` prop of `Figure.vue` (`data-focus`) and the four `data-focus` rules in `src/runtime/media.css`.
- **Dependents:** stored Markdown texts with `::figure{… focus="…"}` on any platform, and files sites that use it.
- **Removal condition:** a query over hosted production and the demo platform finds no entry text with a figure
  that has `focus=`, and the next major version of the published packages (removing a prop is breaking for files
  sites). Then delete the prop, the attribute, the four rules and this entry.
- **Tracking issue:** none yet.

## Docs site: redirects from the German and the `/en` addresses (`sites/docs/ginko.config.ts` `redirects`)

- **Why:** ginko.lupinum.com is in English only since 23 November 2026. Before that it had two layouts: until
  21 November German was the main language (German pages without a prefix, English under `/en`); from 21 to
  23 November English was the main language and German lived under `/de`. Links and search results still point at
  those addresses.
- **Introduced:** 21 November 2026 (`/en` and the German-first addresses), 23 November 2026 (`/de`).
- **Compatibility code:** the `redirects` list in `sites/docs/ginko.config.ts` with `germanDocs` (the 81 German slugs
  and their English pages), `germanFirst` (the 13 German slugs that had no prefix) and `germanPosts`: `/en`,
  `/en/docs/*`, `/en/blog/*` and `/en/changelog` lose the prefix; `/de`, `/de/docs/<German slug>`, `/de/blog/…` and
  `/de/changelog` go to the English page; the German-first `/docs/<German slug>` and the two German posts too. Every
  rule leads straight to an English page. German `/docs/presets` is covered by `movedDocs` below.
- **Dependents:** external links, search engines and the READMEs of the packages published before the switch.
- **Remove when:** Search Console shows no clicks on the old addresses for 3 months, at the earliest in June 2027.

## Docs site: redirects from the pages that the rewrite split (`sites/docs/ginko.config.ts` `movedDocs`)

- **Why:** the rewrite of the docs in November 2026 split seven long pages into guides and reference pages:
  Languages, Presets, SEO and agents, Deploy, Platform and CLI, Docs sites and Docs layer exports. On 23 November the
  tutorial in five chapters absorbed Build a site by hand. Their addresses no longer have a page.
- **Introduced:** 22 November 2026 (seven pages), 23 November 2026 (`build-a-site-by-hand` → `tutorial`).
- **Compatibility code:** `movedDocs` in `sites/docs/ginko.config.ts` and the rules made from it: `/docs/<old>` and
  `/en/docs/<old>` go to the page that now holds most of the content, and so does `/de/docs/<old German slug>`
  (through `german` in the same file).
- **Dependents:** external links, search engines, and the READMEs of the packages on npm up to 0.17.0, which link to
  `/docs/languages` and `/docs/platform-and-cli`.
- **Remove when:** together with the German redirects above, and a release after 0.17.0 has the new README
  links on npm.

## Older plans become dated changes (`2026-11-25-dated-changes`)

- **Why:** D129 and D130 remove `planned`, a time on unpublished changes and a yes for a time on a single request. Rows
  written before hold them: `pendingChanges.publishAt` with a `publishJob`, proposals with status `scheduled` (no
  release) and a `job`, and stored schemas with `planned` and its two fields in the entries.
- **Introduced:** 25 November 2026.
- **Compatibility code:**
  - `convex/schema.ts`: `pendingChanges.publishAt`, `pendingChanges.publishJob` and `proposals.job` stay optional; no
    code writes them.
  - `convex/entries.ts` `publishDue`: returns at once for an online entry, so an old run that fires before the
    migration changes nothing.
  - `convex/datedChanges.ts` `migrateOlderWays` reads `planned` from a stored schema (the core no longer knows the key;
    `checkSchema` refuses it with the way to move).
  - `convex/proposals.ts` `timeGone`: an open request from before D130 to take a planned time off (`op: 'unpublish'`,
    `after.state === 'live'`) is stale (`history.staleTimeGone`) in `applyNow` and `staleReason`; a yes would take the
    entry offline. Such requests are open until someone decides them, so the rule stays until the contract step.
- **Dependents:** every deployment with a time on unpublished changes, a request approved for a time, or a site whose
  stored schema has `planned` (the restaurant demo and sites made from the gastro preset).
- **Steps:**
  1. Deploy this code. The step runs one site per page: see `migrateOlderWays` for the exact rules.
  2. Check: `ops:status` shows it done. A site's next `ginko release` with the new gastro preset finds the stored
     schema as the config writes it (no `planned`, `timeline: { public: ['price'] }`); a config that still has
     `planned` is refused with the way to move.
  3. If `ops:status` lists a site under `migrations.skipped`, read its `kind` (the error's class or code) and the log
     line of that site, fix its stored rows by hand or with a follow-up migration, and run that site again with its
     `id` from `ops:status`:
     `npx convex run datedChanges:migrateOneSite '{"site":"<id>"}'` (add `--prod` for production). When it succeeds,
     the site leaves `migrations.skipped`; when it fails again, it stays, and the error names the kind.
  4. Contract step (next major, rule 6): remove `pendingChanges.publishAt`, `pendingChanges.publishJob` and
     `proposals.job` from the schema, the online branch of `publishDue`, `migrateOlderWays` with its list entry, and
     `timeGone` with its key `history.staleTimeGone` (first mark every open request it finds as stale, in the same
     major's migration).
- **One site, one transaction (R4 review), and its bound.** Convex's limits per mutation
  (docs.convex.dev/production/state/limits, read 26 November 2026; nested `runMutation` is not on that page, so the
  nested site and row mutations count as part of the step): 32,000 documents scanned, 16 MiB read, 16,000 documents
  written, 16 MiB written, 4,096 index ranges (`db.get` and `db.query` calls), 1,000 scheduled functions, 1 s of user
  code. A site has at most 2,000 entries and 4 MiB of text plus 4 MiB in the trash (core `SITE_BUDGET`), so reading
  all of it stays far below the document and byte limits. The tight limits are per planned value or timed change. A
  planned value takes a few index ranges and, for a later day, one scheduled run. A timed change costs far more than
  that: it goes through the full write path (the dated plan, the links and file references, the address), so it
  takes many index ranges, and its number is not measured. So the bound per site is not known; the rehearsal on a
  restored copy of production at checkpoint 6 measures it. A brick holds at most 500 entries; the gastro menu has at
  most 150 dishes. A site above the limits fails as a whole, is left as it was and listed in `migrations.skipped`; it
  then needs a paged follow-up migration, not a rerun.
- **A passed time whose old job failed (accepted).** A time that passed long ago, whose old job failed then, is
  published now through the normal checks, as any passed time is.
- **Conditions (R3 review), each with a test in `test/migrations.test.ts`:** it works on a stored model in the older
  format, which the new `checkSchema` refuses; a site without these things is left as it is (same schema, `schemaRev`,
  `contentRev`, no history row); a site it cannot convert is reported by its slug, nothing of it is half written, and
  the other sites are converted.

## A stored model without a format number (the upgrade release, checkpoint 6, D189)

- **Why:** a site last released with 0.18 or older has a stored model without a format number, entries without a
  name, lists where the site file now has rows, and members and invitations with a rights list. Its first release with
  this version converts all of it in the release's transaction (D189).
- **Introduced:** 3 December 2026 (checkpoint 6 part 1).
- **Compatibility code (one branch, delete together):**
  - `packages/ginko/src/core/upgrade.ts` and its export line in `core/index.ts`; the keys `diff.upgrade*`,
    `diff.fix.addRole`, `diff.fix.oneRole`, `diff.fix.publishHeld` in `packages/ginko/i18n/*.json`.
  - `packages/ginko-server/convex/lib/upgrade.ts`, its two calls in `release.ts` (`release`: the `upgrade` lines;
    `state`: `people`) and `errors.upgradeTooLarge` in `packages/ginko-server/i18n/*.json`.
  - `packages/ginko/src/cli/plan.ts` (`upgradedState`, `upgradeLines`, `Plan.upgrade`), `ReleaseState.people` in
    `cli/model.ts`, and the one line each in `cli/check.ts` and `cli/release.ts` that prints `result.upgrade`.
  - The tests `packages/ginko/test/core/upgrade.test.ts`, `packages/ginko-server/test/upgrade-release.test.ts` and its
    fixture `test/fixtures/upgrade-main-schema.json`, and the three `upgrade` exceptions (with `OLD_FORM` and the
    `upgrade` kind) in `packages/ginko/test/core/trade-words.test.ts`.
- **Dependents:** the 8 client sites and 3 demos on hosted production, until each has released once with this
  version.
- **Steps:**
  1. Deploy this version of the platform.
  2. For each site: update its packages, run `ginko check` (it prints the upgrade first and what it refuses), fix the
     site file, then `ginko release`.
  3. Check that every production site has a format number (`sites.schema.format`), then remove the code above. The
     entries below that wait for the upgrade can then go too.
- **Removal condition:** every production site has released on the current schema format (2).
- **Tracking issue:** none yet.

## One site from a 0.18 platform to another 0.19 platform (`scripts/move-site.ts`)

- **Why:** a 0.19 platform refuses the websites of 0.18, so the client sites move one at a time from the 0.18 platform to
  a second platform on 0.19. A 0.18 export has no history, people, unpublished changes, old addresses or open requests,
  and `ops:import` takes no old model. A full restore would replace the sites that moved before. So one site's rows and
  files are cut out of a full Convex backup and appended to the other platform.
- **Introduced:** 24 December 2026.
- **Compatibility code:** `scripts/move-site.ts`, `scripts/test/move-site.test.ts` and the script `ops:move-site` in
  `package.json`. No published package changes.
- **Condition:** the 0.19 platform started as a restore of the 0.18 one, so both have the same table numbers and the same
  accounts (`_tables/documents.jsonl` of both backups: every line of the old one is in the new one).
- **Steps for one site** (nobody edits the site meanwhile; the old platform keeps serving it and is never written to):
  1. The new platform must not hold the site: delete the older copy in its Studio (7 days). An import beside it leaves two
     sites with one id, and the platform answers for neither.
  2. `npx convex export --include-file-storage --path old.zip` on the old platform, the same as `new-before.zip` on the
     new one. Then `pnpm ops:move-site cut old.zip <site> one-site.zip new-before.zip`. It stops when the new platform
     holds the site, when a table number differs, when a row names a row of another site, or when a file is missing; it
     lists the members who have no fitting account there.
  3. `npx convex import --append one-site.zip` on the new platform. An append is **not** all or nothing: a large one is
     written in parts, and what was written before an error stays. The site's row goes first, so such a rest is a site
     that can be deleted (step 1) before a new `cut`. The same ZIP twice is refused, and a 0.18 platform refuses it
     whole (it does not know `waitingBytes`).
  4. The platform's own migrations are done there, so run their part for this site by hand, before the release:
     `datedChanges:migrateOneSite '{"site":"<new id>"}'`, then `agent:migrateKeyReview` and `proposals:migrateNoGroups`
     with `'{"run":"<id of a done row in serverMigrations>","cursor":null}'` (a done run schedules nothing; repeat the
     last one while the table `releases` still has rows). `waitingBytes` is set by `cut`.
  5. The site's first 0.19 release (`ginko check`, `ginko release`) against the new platform; its push key came along.
  6. Export the new platform again. `pnpm ops:move-site compare one-site.zip new-after.zip <site>` compares every row and
     file; the same command with `new-before.zip` and `new-after.zip` shows that another site did not change.
- **Left out:** tables without a site (`admins`, `serverMigrations`, `connectTries`, `userSettings`, `outbox`), short-lived
  rows (`rateWindows`, `uploadTickets`, `connectRequests`, `ops`), scheduled runs, and all of Better Auth: no account,
  session, code or signing key is copied.
- **What changes:** every id (Convex never takes an id again that the deployment had before), so also the addresses of
  pictures; a planned draft becomes a stopped plan, because a backup holds no scheduled runs. Accounts, language and mail
  settings of people do not travel; `compare` names a member without an account on the new platform.
- **Remove when:** no site is left on a 0.18 platform.
- **Tracking issue:** none yet.

## Rights lists of members and invitations before roles (`grants`, D145)

- **Why:** a member and an invitation now store one role key (`owner` or a key of `studio.roles`); what the person may
  do is computed from the role and the current model. Stored rows still hold the old `grants` list, and the old `role`
  value `staff`. Nothing reads `grants`, and a member with the stored role `staff` holds no task (fail closed).
- **Introduced:** 29 November 2026 (checkpoint 4, slice 2).
- **Compatibility code:** `convex/schema.ts`: `memberships.grants` and `invites.grants` are optional (`oldGrants`).
- **Dependents:** every deployment with members or invitations stored before the introduction date (local backends,
  hosted production).
- **Steps:**
  1. Deploy this code. Nothing writes `grants` from now on.
  2. Convert the stored rows: a site's upgrade release (D189) gives each `staff` row the one role with exactly its
     tasks and unsets the field on every member and invitation of the site.
  3. Remove `oldGrants` from `convex/schema.ts`. Convex refuses this deploy while any row still has the field.
- **Removal condition:** every site of every deployment has had its upgrade release (the entry "A stored model
  without a format number").
- **Tracking issue:** none yet.

## The assistant's review switch moves to each key (`2026-11-29-key-review`, D145)

- **Why:** whether an assistant key's writes wait for a yes was decided by the key, then the site (`sites.agentReview`),
  then `agents.review` of the site file. Now the key's own switch decides alone, and a new key has it on. Keys stored
  before have no value, and site rows and stored models may still hold the old settings.
- **Introduced:** 29 November 2026 (checkpoint 4, slice 2).
- **Compatibility code:**
  - `convex/lib/policy.ts` `oldReview`: a key without a value reads what held before, until the migration gives it
    that value (`agent:migrateKeyReview`, which also unsets `sites.agentReview`).
  - `convex/schema.ts`: `agentKeys.review` and `sites.agentReview` are optional.
  - core `SCHEMA_KEYS` keeps `agents`: a stored model may still hold `agents.review`, so the site's next release drops
    it without a refused diff; `checkSchema` refuses it in a new model.
- **Dependents:** every deployment with assistant keys or a site setting from before the introduction date.
- **Window (accepted):** a release between the deploy and the migration drops `agents.review` from the stored model,
  so an old key without a value would then read "off"; accepted because 0 of the 11 real stored models hold `agents`
  and no screen ever set the site switch.
- **Steps:**
  1. Deploy this code; the list runs `2026-11-29-key-review` (one page).
  2. Contract step (next major): make `agentKeys.review` required, remove `sites.agentReview` and `oldReview`, and
     remove `agents` from `SCHEMA_KEYS` once every stored model has had a release since.
- **Removal condition:** the next major version, with step 2.
- **Tracking issue:** none yet.

## Groups of requests go (`2026-11-29-no-groups`, D155)

- **Why:** a group of requests (`releases`) and a yes for a later time (request status `scheduled`, `at`) no longer
  exist. Stored rows may still hold a member with a yes for its group's time, `release` on a request, and group rows.
- **Introduced:** 29 November 2026 (checkpoint 4, slice 4).
- **Compatibility code:**
  - `convex/proposals.ts` `migrateNoGroups`: opens a `scheduled` member again with a history line, clears `release`,
    cancels the group's waiting job and deletes the group row (ten groups per page).
  - `convex/schema.ts`: the `releases` table with its indexes, the request fields `release` and `at`, the index
    `by_release` and the status literal `scheduled` stay, optional, so stored rows still pass the schema on deploy.
  - `convex/siteDeletion.ts` still sweeps `releases`, for a site deleted before the migration ran.
- **Dependents:** every deployment with a group row from before the introduction date (no screen made one; tests did).
- **Window (accepted):** a group run due between the deploy and the migration fails, because its function is gone; the
  migration then opens its members as described.
- **Steps:**
  1. Deploy this code; the list runs `2026-11-29-no-groups`.
  2. Contract step (next major): remove the `releases` table and its sweep in `siteDeletion.ts`, `release`, `at`,
     `by_release` and the status `scheduled` from `proposals`, and the migration's step.
- **Removal condition:** the next major version, with step 2.
- **Tracking issue:** none yet.

## What waits gets its own counter (`2026-12-01-recount-waiting`, D179)

- **Why:** `sites.waitingBytes` counts the bytes of every dated change (waiting and stopped) and every unpublished
  change of a site, capped by `SITE_BUDGET.waitingBytes`. Sites written before have no counter.
- **Introduced:** 1 December 2026 (checkpoint 5, S3 f).
- **Compatibility code:**
  - `convex/schema.ts`: `sites.waitingBytes` is optional.
  - `?? 0` on `waitingBytes` in `convex/lib/waiting.ts` (`countWaiting`, `checkWaiting`).
  - `convex/sites.ts` `recountWaiting` (handler `recountWaitingHandler` in `lib/waiting.ts`): sets each site's counter
    to the sum over its rows, one site per page; it sets, never adds, so a second run is safe.
- **Dependents:** every deployment with dated or unpublished changes from before the introduction date (hosted
  production: 2 unpublished, 0 dated on 1 December 2026). Until the migration ran there, the counter starts at 0 and
  counts only the writes since, so the cap is looser, never stricter.
- **Steps:**
  1. Deploy this code; the list runs `2026-12-01-recount-waiting`.
  2. Contract step (next major): make `sites.waitingBytes` required, delete the `?? 0`, give the site rows that tests
     insert directly (`packages/ginko-server/test/setup.ts` and others) `waitingBytes: 0`, and remove the step.
- **Removal condition:** the next major version, with step 2.
- **Tracking issue:** none yet.

## Files of open requests (`2026-12-26-proposal-file-refs`)

- **Why:** `fileRefs` got the holder `proposal`, so the daily sweep keeps the files of a request that waits for a yes.
  Requests opened before have no references until this step writes them. A file the sweep already removed stays gone;
  such a request goes stale at its yes.
- **Since:** 2026-12-26.
- **Depends on it:** every platform with open requests.
- **Remove:** `proposals.migrateFileRefs` and its list entry with the next major version (rule 6 above).

## Open add requests from before A2b (request kind `create`, D157)

- **Why:** an add that waits for a yes is now a draft plus a publish request. Requests of the kind `create` (no entry;
  the call's arguments in `args`, also those of a period press in state E) may still be open on a deployment.
- **Introduced:** 29 November 2026 (checkpoint 4, slice 4).
- **Compatibility code:** `convex/proposals.ts` `applyNow` (`case 'create'` replays `createAs`, with `copy`),
  `staleReason` (a request without an entry has nothing to compare), `convex/lib/list.ts` (`create` reads as `add`),
  and the kind `create` in the `proposals.op` validator. A yes to such a request creates the entry as before.
- **Dependents:** deployments with an open add request from before the introduction date.
- **Steps:**
  1. Deploy this code. No migration: an open request keeps working until somebody decides it.
  2. Contract step (next major): when no open `create` request is left (`ops:status` or a query), remove the `create`
     branch of `applyNow` and the kind from the validator; decided rows keep rendering through their stored sentence.
- **Removal condition:** the next major version, with no open `create` request on any deployment.
- **Tracking issue:** none yet.

## Old Studio addresses `/review` and `/history` lead to Changes (slice 4, B3)

- **Why:** Changes (`/s/<site>/changes`) replaces "Prüfen" and "Verlauf". Mails sent before this version and people's
  bookmarks still name the old addresses, some with `?entry=<id>`. No mail ever linked a request by a hash: the digest
  sent plain `/review` (`git log --all -S'/review#'` finds only an old spec text).
- **Introduced:** 29 November 2026 (checkpoint 4, slice 4, B3).
- **Compatibility code:** `packages/ginko-studio/app/pages/s/[site]/review/index.vue` and `.../history/index.vue`
  (only a `definePageMeta` redirect that keeps the query).
- **Dependents:** digest mails (`/review`), the no-mail of an assistant's request and the not-live mail (`/history`)
  sent before the mails link to Changes (B4), and bookmarks.
- **Steps:** none; the redirects work as soon as this version is deployed.
- **Removal condition:** the next major version, and at least 90 days after the release whose mails link to Changes.
  Remove the two page files and this entry together.
- **Tracking issue:** none yet.

## An entry without a name keeps its Convex id in the bundle and at the door (checkpoint 5, D1)

- **Why:** a bundle and the assistant's door name an entry `<brick>/<name>` (D1). `entries.name` is optional until the
  upgrade of checkpoint 6 writes one for every stored entry, so an entry without one is named by its Convex id.
- **Introduced:** 30 November 2026 (checkpoint 5, D1).
- **Compatibility code:** `convex/lib/content.ts` `bundleIdOf` (the Convex id when `name` is absent) and
  `convex/lib/access.ts` `entryByBundleId` (takes a Convex id only for a collection entry without a name).
- **Removal condition:** every site has had its upgrade release (D189, which names every collection entry) and
  `entries.name` is required. Remove both fallbacks and this entry together.
- **Tracking issue:** none yet.

## Stored `retired` rules and the old ledger rows (checkpoint 5, D4)

- **Why:** D4 moved model changes from the site file (`retired`, `migrations`) to files in `migrations/`. A site file
  with `retired` is refused, and serializeSchema no longer writes it. Schemas stored before that can still hold
  `retired` rules and field or brick markers, and `migrationsApplied` rows written before it hold one fill
  (`brick`, `fills`, `fingerprint`) instead of the stored descriptor (`rename`, `remove`, `fill`, `keepOld`).
- **Introduced:** 1 December 2026 (checkpoint 5, D4).
- **Compatibility code:**
  - `packages/ginko/src/core/types.ts`: `Schema.retired` and the field and brick `retired` markers are optional and
    only read.
  - `packages/ginko/src/core/resolve.ts`: a stored `retired` rule still decides what an old value resolves to.
  - The Studio still hides a field or brick that a stored schema marks as retired.
  - `packages/ginko-server/convex/schema.ts`: `migrationsApplied.brick`, `.fills` and `.fingerprint` are optional;
    `convex/lib/ledger.ts` reads such a row as one fill (`ledgerDescriptor`, `ledgerBricks`).
- **Dependents:** every deployment whose stored schema or ledger was written before the introduction date.
- **Remove when:** every site has had its upgrade release (D189): it stores the site file's model, which has no
  `retired`. The upgrade does not rewrite ledger rows (`ledgerDescriptor` reads them), so the legacy branch of
  `lib/ledger.ts` and the optional `migrationsApplied` fields need a one-time rewrite of the old rows first. Then remove
  the optional fields, the stored-rule branch in resolve.ts, the Studio's hiding, the legacy branch and this entry.
- **Tracking issue:** none yet.

## Nuxt 5: extra packages in the pack check (`scripts/check-pack.ts` `useTarballs`)

- **Why:** `pnpm check:pack --nuxt5` (CI job `nuxt5`) proves that the released packages build on Nuxt 5. The alpha of
  15 December 2026 (`5.0.0-alpha.0`) differs from Nuxt 4 in two ways that a Ginko site meets:
  1. Nuxt no longer brings `nitro` and `vue-router`; a site without them stops at `nuxt prepare`.
  2. Nuxt loads a `nuxt.config.ts` from node_modules only when the site has `jiti` (error `NUXT_B5017`). The docs
     layer ships `@lupinum/ginko-docs/nuxt.config.ts`.
- **Introduced:** 29 November 2026. Since 24 December 2026 the pin is a released alpha instead of a nightly.
- **Compatibility code:** in `--nuxt5` mode `useTarballs` adds `nitro`, `vue-router` and `jiti` to every site of the
  check. `ginkoRedirectRule` (`packages/ginko/src/nuxt/route-rules.ts`) writes the redirect status in the form of the
  Nuxt version; that goes when Ginko drops Nuxt 4.
- **Dependents:** the CI job `nuxt5`. No site runs Nuxt 5.
- **Remove when:** Nuxt 5 is stable. Then the starters and templates name what Nuxt 5 needs, the layer ships a config
  that Nuxt loads without `jiti`, and the lines in `useTarballs` go.
- **Tracking issue:** none yet.

## `@lupinum/ginko-preset-gastro` as a re-export

- **Why:** the restaurant bricks moved into `@lupinum/ginko/patterns`. A site on the old import keeps its stored model,
  the Austrian public holidays as the default of the rules and the event start without an offset until it is changed.
- **Introduced:** 24 December 2026, for 0.20.0.
- **Compatibility code:** `packages/ginko-preset-gastro` (one source file that states the options) and its
  places in `package.json` (`build`), `pnpm-workspace.yaml`, `.changeset/config.json`,
  `.github/workflows/preview.yml` and `sites/docs/scripts/changelog.ts`.
- **Dependents:** sites that import `@lupinum/ginko-preset-gastro`. None in this repository.
- **Remove when:** 0.20.0 is on npm. Run `npm deprecate` for the package on that day, so that an install names
  `@lupinum/ginko/patterns`, and delete the folder and the places above in the release of 0.21.0.
  Ten packages become nine: also change AGENTS.md, README.md, RELEASING.md, SECURITY.md and the docs pages "The packages"
  and "Versions and changelog".
- **Tracking issue:** none yet.
